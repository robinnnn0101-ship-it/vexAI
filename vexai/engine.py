from __future__ import annotations

import threading

from vexai.protocol import approx_tokens, chunk, completion, new_id
from vexai.providers import ProviderError, default_providers


class EngineError(Exception):
    def __init__(self, message: str, status: int, code: str):
        super().__init__(message)
        self.status = status
        self.code = code


class Engine:
    def __init__(self, config: dict, providers: dict | None = None):
        self.config = config
        self.providers = providers if providers is not None else default_providers()
        slots = int(config.get("max_concurrent") or 64)
        self._slots = threading.BoundedSemaphore(slots)
        self._lock = threading.Lock()
        self.inflight = 0
        self.completed = 0
        self.errors = 0
        self.tokens_out = 0
        self.rejected_busy = 0

    def stats(self) -> dict:
        with self._lock:
            return {
                "object": "vexai.stats",
                "inflight": self.inflight,
                "completed": self.completed,
                "errors": self.errors,
                "tokens_out": self.tokens_out,
                "rejected_busy": self.rejected_busy,
            }

    def models(self) -> dict:
        data = []
        for name, spec in self.config["models"].items():
            data.append(
                {
                    "id": name,
                    "object": "model",
                    "owned_by": "vexlore",
                    "provider": spec.get("provider"),
                }
            )
        return {"object": "list", "data": data}

    def complete(self, body: dict) -> dict:
        model, messages, max_tokens, options = self._parse(body)
        parts = list(self._iter_pieces(model, messages, max_tokens, options))
        text = "".join(parts)
        prompt = sum(approx_tokens(m["content"]) for m in messages)
        return completion(new_id(), model, text, prompt, approx_tokens(text))

    def stream_chunks(self, body: dict):
        model, messages, max_tokens, options = self._parse(body)
        iterator = self._iter_pieces(model, messages, max_tokens, options)
        try:
            first = next(iterator)
        except StopIteration:
            first = None
        cid = new_id()
        yield chunk(cid, model, role="assistant")
        count_text = []
        if first is not None:
            count_text.append(first)
            yield chunk(cid, model, content=first)
            for piece in iterator:
                count_text.append(piece)
                yield chunk(cid, model, content=piece)
        text = "".join(count_text)
        prompt = sum(approx_tokens(m["content"]) for m in messages)
        usage = {
            "prompt_tokens": prompt,
            "completion_tokens": approx_tokens(text),
            "total_tokens": prompt + approx_tokens(text),
        }
        yield chunk(cid, model, finish="stop", usage=usage)

    def _parse(self, body: dict):
        if not isinstance(body, dict):
            raise EngineError("body must be a JSON object", 400, "invalid_request_error")
        if "n" in body and body["n"] not in (None, 1):
            raise EngineError("only n=1 is supported", 400, "invalid_request_error")
        model = body.get("model") or self.config["default_model"]
        if not isinstance(model, str) or model not in self.config["models"]:
            raise EngineError(f"model not found: {model}", 404, "model_not_found")
        messages = body.get("messages")
        if not isinstance(messages, list) or not messages:
            raise EngineError("messages is required", 400, "invalid_request_error")
        if len(messages) > 128:
            raise EngineError("too many messages", 400, "invalid_request_error")
        clean = []
        for message in messages:
            if not isinstance(message, dict):
                raise EngineError("each message must be an object", 400, "invalid_request_error")
            role = message.get("role")
            if role not in {"system", "user", "assistant", "tool"}:
                raise EngineError(f"invalid role: {role}", 400, "invalid_request_error")
            content = self._content(message.get("content"))
            if len(content) > 100_000:
                raise EngineError("message content is too large", 400, "invalid_request_error")
            clean.append({"role": role, "content": content})
        max_tokens = self._max_tokens(body, self.config["models"][model])
        options: dict = {}
        if "temperature" in body and body["temperature"] is not None:
            temp = body["temperature"]
            if isinstance(temp, bool) or not isinstance(temp, (int, float)):
                raise EngineError("temperature must be a number", 400, "invalid_request_error")
            options["temperature"] = float(temp)
        if body.get("stop") is not None:
            stop = body["stop"]
            if isinstance(stop, str):
                options["stop"] = [stop]
            elif isinstance(stop, list) and all(isinstance(item, str) and item for item in stop):
                options["stop"] = list(stop)
            else:
                raise EngineError("stop must be a string or a list of strings", 400, "invalid_request_error")
        return model, clean, max_tokens, options

    def _content(self, content) -> str:
        if isinstance(content, str):
            return content
        if isinstance(content, list):
            bits = []
            for part in content:
                if isinstance(part, str):
                    bits.append(part)
                    continue
                if not isinstance(part, dict):
                    raise EngineError("unsupported content part", 400, "invalid_request_error")
                kind = part.get("type", "text")
                if kind == "text":
                    bits.append(str(part.get("text") or ""))
                    continue
                if kind == "image_url":
                    raise EngineError("image inputs are not supported in 0.1.0", 400, "invalid_request_error")
                raise EngineError("unsupported content part", 400, "invalid_request_error")
            return "".join(bits)
        raise EngineError("content must be a string", 400, "invalid_request_error")

    def _max_tokens(self, body: dict, spec: dict) -> int:
        if "max_tokens" in body and body["max_tokens"] is not None:
            value = body["max_tokens"]
        elif spec.get("max_tokens") is not None:
            value = spec["max_tokens"]
        else:
            value = 512
        if isinstance(value, bool) or not isinstance(value, int):
            raise EngineError("max_tokens must be an integer", 400, "invalid_request_error")
        if value < 0 or value > 8192:
            raise EngineError("max_tokens is out of range", 400, "invalid_request_error")
        return value

    def _iter_pieces(self, model: str, messages: list, max_tokens: int, options: dict):
        if not self._slots.acquire(timeout=0.01):
            with self._lock:
                self.rejected_busy += 1
            raise EngineError("runtime is saturated", 429, "rate_limit_error")
        count = 0
        success = False
        try:
            with self._lock:
                self.inflight += 1
            try:
                for piece in self._route(model, messages, max_tokens, options, set()):
                    if count >= max_tokens:
                        break
                    count += 1
                    yield piece
                success = True
            except ProviderError as exc:
                raise EngineError(str(exc), 503, "upstream_error") from exc
        finally:
            with self._lock:
                self.inflight -= 1
                self.tokens_out += count
                if success:
                    self.completed += 1
                else:
                    self.errors += 1
            self._slots.release()

    def _route(self, model, messages, max_tokens, options, seen: set):
        if model in seen:
            raise ProviderError("fallback cycle")
        seen.add(model)
        spec = self.config["models"][model]
        provider = self.providers.get(spec.get("provider"))
        started = False
        try:
            if provider is None:
                raise ProviderError(f"unknown provider: {spec.get('provider')}")
            for piece in provider.stream(messages, spec, max_tokens, options):
                started = True
                if not isinstance(piece, str):
                    raise ProviderError("provider yielded a non-string")
                yield piece
            return
        except ProviderError:
            if started:
                raise
        for fallback in spec.get("fallbacks") or []:
            if fallback not in self.config["models"]:
                continue
            yielded = False
            try:
                for piece in self._route(fallback, messages, max_tokens, options, seen):
                    yielded = True
                    yield piece
                return
            except ProviderError:
                if yielded:
                    raise
                continue
        raise ProviderError(f"all providers failed for {model}")
