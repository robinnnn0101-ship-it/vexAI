from __future__ import annotations

import ast
import http.client
import json
import operator
import os
import re
import socket
from urllib.parse import urlparse

_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
}
_GREET = re.compile(r"^(hi|hello|hey|yo)\b", re.IGNORECASE)
_MATH = re.compile(r"[0-9.\s+\-*/()]+")


class ProviderError(Exception):
    pass


class Provider:
    name = "base"

    def stream(self, messages, spec, max_tokens, options):
        raise ProviderError(f"{self.name} is not implemented")
        yield ""  # pragma: no cover


def apply_stop(text: str, stops: list[str] | None) -> str:
    if not stops:
        return text
    cut = len(text)
    for stop in stops:
        if stop and stop in text:
            cut = min(cut, text.index(stop))
    return text[:cut]


def tokenize(text: str) -> list[str]:
    if text == "":
        return []
    parts = text.split(" ")
    out = [parts[0]]
    for part in parts[1:]:
        out.append(" " + part)
    return out


def _eval_arith(expr: str):
    if len(expr) > 200:
        raise ValueError("expression too long")
    tree = ast.parse(expr, mode="eval")

    def ev(node, depth: int):
        if depth > 32:
            raise ValueError("expression too deep")
        if isinstance(node, ast.Expression):
            return ev(node.body, depth + 1)
        if isinstance(node, ast.Constant):
            if isinstance(node.value, bool) or not isinstance(node.value, (int, float)):
                raise ValueError("not a number")
            return node.value
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
            value = ev(node.operand, depth + 1)
            return value if isinstance(node.op, ast.UAdd) else -value
        if isinstance(node, ast.BinOp) and type(node.op) in _OPS:
            return _OPS[type(node.op)](ev(node.left, depth + 1), ev(node.right, depth + 1))
        raise ValueError("unsupported expression")

    return ev(tree, 0)


def _format_number(value) -> str:
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def reference_answer(messages, stops: list[str] | None) -> str:
    user = ""
    for message in reversed(messages):
        if message.get("role") == "user":
            user = (message.get("content") or "").strip()
            break
    low = user.lower()
    if low in {"ping", "ping."}:
        text = "pong"
    elif user and _MATH.fullmatch(user):
        try:
            text = _format_number(_eval_arith(user))
        except Exception:
            text = "math error"
    elif low in {
        "who are you",
        "who are you?",
        "what are you",
        "what are you?",
        "what is vexai",
        "what is vexai?",
    }:
        text = (
            "vexAI reference engine. I ship inside the repo so the protocol, "
            "stream, and failover can be tested with no weights downloaded. "
            "Point vex-1 at Ollama or an OpenAI-compatible server for a real model."
        )
    elif _GREET.match(low) and len(low) < 40:
        text = "vexAI online. Reference engine ready."
    elif not user:
        text = "Send a user message."
    else:
        text = "vex-instant has no neural weights. Attach a model to answer this: " + user[:240]
    return apply_stop(text, stops)


class EchoProvider(Provider):
    name = "echo"

    def stream(self, messages, spec, max_tokens, options):
        del spec, max_tokens
        text = reference_answer(messages, (options or {}).get("stop"))
        for piece in tokenize(text):
            yield piece


def bearer(spec: dict) -> str | None:
    env = spec.get("api_key_env") or "VEXAI_API_KEY"
    if not isinstance(env, str) or not env:
        return None
    return os.environ.get(env) or None


def open_post(url: str, payload: dict, headers: dict, timeout: float):
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        raise ProviderError(f"unsupported URL scheme: {parsed.scheme or 'none'}")
    if not parsed.hostname:
        raise ProviderError("URL is missing a host")
    conn_cls = http.client.HTTPSConnection if parsed.scheme == "https" else http.client.HTTPConnection
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    path = parsed.path or "/"
    if parsed.query:
        path = f"{path}?{parsed.query}"
    body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    hdrs = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Content-Length": str(len(body)),
        "Connection": "keep-alive",
    }
    hdrs.update(headers)
    conn = conn_cls(parsed.hostname, port, timeout=timeout)
    try:
        conn.connect()
        sock = getattr(conn, "sock", None)
        if sock is not None:
            sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        conn.request("POST", path, body=body, headers=hdrs)
        resp = conn.getresponse()
    except ProviderError:
        conn.close()
        raise
    except Exception as exc:
        conn.close()
        raise ProviderError(f"connection failed: {exc}") from exc
    return conn, resp


def iter_sse_data(resp):
    while True:
        line = resp.readline()
        if not line:
            break
        if not line.startswith(b"data:"):
            continue
        data = line[5:].strip()
        if data == b"[DONE]":
            break
        yield data


class OllamaProvider(Provider):
    name = "ollama"

    def stream(self, messages, spec, max_tokens, options):
        upstream = spec.get("upstream")
        if not upstream or not isinstance(upstream, str):
            raise ProviderError("ollama model is missing upstream")
        base = spec.get("base_url") or "http://127.0.0.1:11434"
        payload = {"model": upstream, "messages": messages, "stream": True}
        ollama_opts = {}
        if max_tokens is not None:
            ollama_opts["num_predict"] = max_tokens
        if options and options.get("temperature") is not None:
            ollama_opts["temperature"] = options["temperature"]
        if options and options.get("stop"):
            ollama_opts["stop"] = options["stop"]
        if ollama_opts:
            payload["options"] = ollama_opts
        timeout = float(spec.get("timeout") or 120)
        conn, resp = open_post(
            str(base).rstrip("/") + "/api/chat",
            payload,
            {},
            timeout,
        )
        try:
            if resp.status >= 400:
                err = resp.read(4096).decode("utf-8", "replace")
                raise ProviderError(f"ollama HTTP {resp.status}: {err[:500]}")
            while True:
                line = resp.readline()
                if not line:
                    break
                line = line.strip()
                if not line:
                    continue
                try:
                    obj = json.loads(line)
                except json.JSONDecodeError as exc:
                    raise ProviderError("ollama returned invalid JSON") from exc
                if obj.get("error"):
                    raise ProviderError(str(obj["error"]))
                piece = ((obj.get("message") or {}).get("content")) or ""
                if piece:
                    yield piece
                if obj.get("done"):
                    break
        finally:
            conn.close()


class OpenAIProvider(Provider):
    name = "openai"

    def stream(self, messages, spec, max_tokens, options):
        upstream = spec.get("upstream")
        if not upstream or not isinstance(upstream, str):
            raise ProviderError("openai model is missing upstream")
        base = str(spec.get("base_url") or "http://127.0.0.1:8000/v1").rstrip("/")
        payload = {
            "model": upstream,
            "messages": messages,
            "stream": True,
        }
        if max_tokens is not None:
            payload["max_tokens"] = max_tokens
        if options and options.get("temperature") is not None:
            payload["temperature"] = options["temperature"]
        if options and options.get("stop"):
            payload["stop"] = options["stop"]
        headers = {}
        token = bearer(spec)
        if token:
            headers["Authorization"] = "Bearer " + token
        timeout = float(spec.get("timeout") or 120)
        conn, resp = open_post(base + "/chat/completions", payload, headers, timeout)
        try:
            if resp.status >= 400:
                err = resp.read(4096).decode("utf-8", "replace")
                raise ProviderError(f"upstream HTTP {resp.status}: {err[:500]}")
            for blob in iter_sse_data(resp):
                try:
                    obj = json.loads(blob)
                except json.JSONDecodeError as exc:
                    raise ProviderError("upstream returned invalid SSE") from exc
                if obj.get("error"):
                    message = obj["error"].get("message") if isinstance(obj["error"], dict) else obj["error"]
                    raise ProviderError(str(message))
                choices = obj.get("choices") or []
                if not choices:
                    continue
                delta = choices[0].get("delta") or {}
                piece = delta.get("content")
                if piece:
                    yield piece
        finally:
            conn.close()


class TinyProvider(Provider):
    name = "tiny"

    def stream(self, messages, spec, max_tokens, options):
        del spec, max_tokens, options
        user = ""
        for message in reversed(messages):
            if message.get("role") == "user":
                user = message.get("content") or ""
                break
        from vexai.tiny import default_model

        for piece in default_model().pieces(user):
            yield piece


def default_providers() -> dict:
    return {
        "echo": EchoProvider(),
        "ollama": OllamaProvider(),
        "openai": OpenAIProvider(),
        "tiny": TinyProvider(),
    }
