from __future__ import annotations

import json
import os
import subprocess
import sys
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from vexai.bench import format_bench, run_bench
from vexai.config import load_config
from vexai.engine import Engine, EngineError
from vexai.providers import EchoProvider, OpenAIProvider, Provider, ProviderError, iter_sse_data
from vexai.server import build_handler


class Down(Provider):
    def stream(self, messages, spec, max_tokens, options):
        raise ProviderError("down")


class Flaky(Provider):
    def stream(self, messages, spec, max_tokens, options):
        yield "partial"
        raise ProviderError("cut")


class Hold(Provider):
    def __init__(self):
        self.entered = threading.Event()
        self.release = threading.Event()

    def stream(self, messages, spec, max_tokens, options):
        self.entered.set()
        if not self.release.wait(3):
            raise ProviderError("held too long")
        yield "held"


class FakeResp:
    def __init__(self, lines: list[bytes], status: int = 200):
        self.lines = list(lines)
        self.status = status

    def readline(self):
        if not self.lines:
            return b""
        return self.lines.pop(0)

    def read(self, _n=-1):
        return b"nope"


class FakeConn:
    def close(self):
        return None


def http_call(httpd, method: str, path: str, payload: dict | None = None):
    host, port = httpd.server_address
    url = f"http://{host}:{port}{path}"
    data = None if payload is None else json.dumps(payload).encode()
    req = urllib.request.Request(url, data=data, method=method)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, resp.read().decode()
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode()


class EngineTests(unittest.TestCase):
    def engine(self, config=None, providers=None):
        return Engine(config or load_config(None), providers)

    def test_ping_math_and_identity(self):
        engine = self.engine()
        ping = engine.complete({"messages": [{"role": "user", "content": "ping"}]})
        self.assertEqual(ping["choices"][0]["message"]["content"], "pong")
        math = engine.complete({"messages": [{"role": "user", "content": "(2+2)*3"}]})
        self.assertEqual(math["choices"][0]["message"]["content"], "12")
        who = engine.complete({"messages": [{"role": "user", "content": "who are you?"}]})
        self.assertIn("reference engine", who["choices"][0]["message"]["content"])
        self.assertEqual(ping["object"], "chat.completion")
        self.assertNotIn("neural weights", ping["choices"][0]["message"]["content"])

    def test_max_tokens_and_stop(self):
        engine = self.engine()
        body = {
            "messages": [{"role": "user", "content": "explain the runtime in detail please"}],
            "max_tokens": 1,
        }
        text = engine.complete(body)["choices"][0]["message"]["content"]
        self.assertNotIn(" ", text)
        stopped = engine.complete(
            {
                "messages": [{"role": "user", "content": "status of the port"}],
                "stop": ["Attach"],
            }
        )["choices"][0]["message"]["content"]
        self.assertFalse(stopped.endswith("Attach"))
        self.assertNotIn("Attach", stopped)

    def test_failover_and_no_swap_after_first_token(self):
        config = {
            "default_model": "vex-1",
            "max_concurrent": 4,
            "models": {
                "vex-1": {"provider": "down", "fallbacks": ["missing", "vex-instant"]},
                "vex-instant": {"provider": "echo", "max_tokens": 64},
            },
        }
        engine = Engine(config, {"down": Down(), "echo": EchoProvider()})
        self.assertEqual(
            engine.complete({"messages": [{"role": "user", "content": "ping"}]})["choices"][0]["message"]["content"],
            "pong",
        )
        flaky = Engine(
            {
                "default_model": "vex-1",
                "max_concurrent": 2,
                "models": {
                    "vex-1": {"provider": "flaky", "fallbacks": ["vex-instant"]},
                    "vex-instant": {"provider": "echo"},
                },
            },
            {"flaky": Flaky(), "echo": EchoProvider()},
        )
        with self.assertRaises(EngineError) as raised:
            flaky.complete({"messages": [{"role": "user", "content": "ping"}]})
        self.assertEqual(raised.exception.status, 503)

    def test_unknown_model_image_and_busy(self):
        engine = self.engine()
        with self.assertRaises(EngineError) as missing:
            engine.complete({"model": "nope", "messages": [{"role": "user", "content": "ping"}]})
        self.assertEqual(missing.exception.status, 404)
        with self.assertRaises(EngineError) as image:
            engine.complete(
                {
                    "messages": [
                        {"role": "user", "content": [{"type": "image_url", "image_url": {"url": "x"}}]}
                    ]
                }
            )
        self.assertEqual(image.exception.status, 400)

        hold = Hold()
        busy = Engine(
            {
                "default_model": "hold",
                "max_concurrent": 1,
                "models": {"hold": {"provider": "hold"}},
            },
            {"hold": hold},
        )
        box: dict = {}

        def run():
            try:
                box["ok"] = busy.complete({"messages": [{"role": "user", "content": "wait"}]})
            except EngineError as exc:
                box["error"] = exc

        thread = threading.Thread(target=run)
        thread.start()
        self.assertTrue(hold.entered.wait(2))
        with self.assertRaises(EngineError) as limited:
            busy.complete({"messages": [{"role": "user", "content": "again"}]})
        self.assertEqual(limited.exception.status, 429)
        hold.release.set()
        thread.join(3)
        self.assertIn("ok", box)

    def test_stream_chunks_and_bench(self):
        engine = self.engine()
        parts = []
        saw_role = False
        saw_usage = False
        for item in engine.stream_chunks({"messages": [{"role": "user", "content": "ping"}]}):
            delta = item["choices"][0]["delta"]
            if delta.get("role"):
                saw_role = True
            if delta.get("content"):
                parts.append(delta["content"])
            if item["choices"][0]["finish_reason"] == "stop":
                saw_usage = "usage" in item
        self.assertTrue(saw_role and saw_usage)
        self.assertEqual("".join(parts), "pong")
        row = run_bench(engine, None, 8, 2)
        text = format_bench(row)
        self.assertEqual(row["ok"], 8)
        self.assertEqual(row["errors"], 0)
        self.assertIn("not a model leaderboard score", text)

    def test_unmetered_cache_and_high_max_tokens(self):
        engine = self.engine()
        first = engine.complete({"messages": [{"role": "user", "content": "ping"}]})
        second = engine.complete({"messages": [{"role": "user", "content": "ping"}]})
        self.assertEqual(first["choices"][0]["message"]["content"], "pong")
        self.assertEqual(second["choices"][0]["message"]["content"], "pong")
        self.assertEqual(first["usage"]["billing"], "unmetered")
        self.assertEqual(first["usage"]["billed_tokens"], 0)
        self.assertEqual(first["usage"]["vexai_fee_tokens"], 0)
        self.assertEqual(second["usage"]["billing"], "unmetered")
        self.assertEqual(engine.stats()["cache_hits"], 1)
        self.assertIsNone(engine.limits()["token_cap"])
        self.assertEqual(engine.limits()["local_billed_tokens"], 0)
        wide = engine.complete(
            {"messages": [{"role": "user", "content": "ping"}], "max_tokens": 9000}
        )
        self.assertEqual(wide["choices"][0]["message"]["content"], "pong")
        with self.assertRaises(EngineError) as too_big:
            engine.complete(
                {"messages": [{"role": "user", "content": "ping"}], "max_tokens": 200000}
            )
        self.assertEqual(too_big.exception.status, 400)

    def test_failover_is_not_cached(self):
        class Boom(Provider):
            def __init__(self):
                self.calls = 0

            def stream(self, messages, spec, max_tokens, options):
                self.calls += 1
                raise ProviderError("down")

        boom = Boom()
        engine = Engine(
            {
                "default_model": "vex-1",
                "max_concurrent": 4,
                "models": {
                    "vex-1": {"provider": "boom", "fallbacks": ["vex-instant"]},
                    "vex-instant": {"provider": "echo"},
                },
            },
            {"boom": boom, "echo": EchoProvider()},
        )
        body = {"messages": [{"role": "user", "content": "ping"}]}
        self.assertEqual(engine.complete(body)["choices"][0]["message"]["content"], "pong")
        self.assertEqual(engine.complete(body)["choices"][0]["message"]["content"], "pong")
        self.assertEqual(boom.calls, 2)
        self.assertEqual(engine.cache.hits, 0)
        self.assertEqual(engine.complete(body)["usage"]["billing"], "unmetered")

    def test_upstream_billing_and_unlimited_slots(self):
        class One(Provider):
            def stream(self, messages, spec, max_tokens, options):
                yield "yo"

        engine = Engine(
            {
                "default_model": "hosted",
                "max_concurrent": 2,
                "models": {"hosted": {"provider": "openai"}},
            },
            {"openai": One()},
        )
        usage = engine.complete({"messages": [{"role": "user", "content": "hi"}]})["usage"]
        self.assertEqual(usage["billing"], "upstream")
        self.assertGreater(usage["billed_tokens"], 0)
        self.assertEqual(usage["vexai_fee_tokens"], 0)

        cfg = load_config_from(
            {
                "default_model": "vex-instant",
                "max_concurrent": 0,
                "models": {"vex-instant": {"provider": "echo"}},
            }
        )
        free = Engine(cfg)
        self.assertTrue(free._unlimited)
        self.assertEqual(
            free.complete({"messages": [{"role": "user", "content": "ping"}]})["choices"][0]["message"]["content"],
            "pong",
        )

    def test_tiny_model_is_unmetered(self):
        from vexai.tiny import TinyModel

        model = TinyModel.load_default()
        self.assertIn("free", model.answer("will vexai model be free to everyone").lower())
        self.assertIn("don't know", model.answer("what is the weather today").lower())
        self.assertEqual(model.answer("(2+2)*3"), "12")
        engine = self.engine()
        out = engine.complete({"model": "vex-tiny", "messages": [{"role": "user", "content": "ping"}]})
        self.assertEqual(out["choices"][0]["message"]["content"], "pong")
        self.assertEqual(out["usage"]["billing"], "unmetered")
        self.assertEqual(out["usage"]["billed_tokens"], 0)
        self.assertEqual(out["usage"]["vexai_fee_tokens"], 0)

    def test_openai_sse_and_key_from_env_only(self):
        lines = [
            b'data: {"choices":[{"delta":{"role":"assistant"}}]}\n',
            b"\n",
            b'data: {"choices":[{"delta":{"content":"hi "}}]}\n',
            b'data: {"choices":[{"delta":{"content":"there"}}]}\n',
            b"data: [DONE]\n",
        ]
        blobs = list(iter_sse_data(FakeResp(lines)))
        self.assertEqual(len(blobs), 3)

        captured = {}

        def fake_open(url, payload, headers, timeout):
            captured["url"] = url
            captured["payload"] = payload
            captured["headers"] = headers
            resp = FakeResp(
                [
                    b'data: {"choices":[{"delta":{"content":"yo"}}]}\n',
                    b"data: [DONE]\n",
                ]
            )
            return FakeConn(), resp

        import vexai.providers as providers

        original = providers.open_post
        providers.open_post = fake_open
        os.environ["VEXAI_TEST_KEY"] = "from-env"
        try:
            provider = OpenAIProvider()
            spec = {
                "upstream": "served-model",
                "base_url": "http://127.0.0.1:9/v1",
                "api_key": "do-not-send-this",
                "api_key_env": "VEXAI_TEST_KEY",
            }
            text = "".join(provider.stream([{"role": "user", "content": "hi"}], spec, 16, {"temperature": 0.2}))
        finally:
            providers.open_post = original
            os.environ.pop("VEXAI_TEST_KEY", None)
        self.assertEqual(text, "yo")
        self.assertTrue(captured["url"].endswith("/chat/completions"))
        self.assertEqual(captured["payload"]["model"], "served-model")
        self.assertEqual(captured["payload"]["temperature"], 0.2)
        self.assertEqual(captured["headers"]["Authorization"], "Bearer from-env")
        self.assertNotIn("do-not-send-this", json.dumps(captured))

    def test_config_rejects_bad_default(self):
        with self.assertRaises(ValueError):
            load_config_from({"default_model": "missing", "models": {"a": {"provider": "echo"}}})


def load_config_from(data: dict):
    path = ROOT / "tests" / "_tmp_config.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    try:
        return load_config(str(path))
    finally:
        path.unlink(missing_ok=True)


class ServerTests(unittest.TestCase):
    def setUp(self):
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), build_handler(Engine(load_config(None))))
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()

    def test_health_chat_and_stream(self):
        status, body = http_call(self.httpd, "GET", "/health")
        self.assertEqual(status, 200)
        self.assertIn("ok", body)
        status, body = http_call(
            self.httpd,
            "POST",
            "/v1/chat/completions",
            {"model": "vex-1", "messages": [{"role": "user", "content": "2+2*3"}]},
        )
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)["choices"][0]["message"]["content"], "8")
        status, body = http_call(
            self.httpd,
            "POST",
            "/v1/chat/completions",
            {"model": "vex-instant", "stream": True, "messages": [{"role": "user", "content": "ping"}]},
        )
        self.assertEqual(status, 200)
        self.assertIn("pong", body)
        self.assertIn("data: [DONE]", body)
        status, body = http_call(self.httpd, "POST", "/v1/chat/completions", None)
        self.assertEqual(status, 400)
        status, raw = http_call(
            self.httpd,
            "POST",
            "/v1/chat/completions",
            {"model": "missing", "messages": [{"role": "user", "content": "ping"}]},
        )
        self.assertEqual(status, 404)
        self.assertIn("model_not_found", raw)
        status, raw = http_call(self.httpd, "GET", "/v1/limits")
        self.assertEqual(status, 200)
        limits = json.loads(raw)
        self.assertEqual(limits["policy"], "local-unmetered")
        self.assertIsNone(limits["token_cap"])
        self.assertEqual(limits["vexai_fee_tokens"], 0)
        self.assertEqual(limits["local_billed_tokens"], 0)


class CliTests(unittest.TestCase):
    def test_chat_and_bench(self):
        chat = subprocess.run(
            [sys.executable, "-m", "vexai", "chat", "ping"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(chat.returncode, 0, chat.stderr)
        self.assertEqual(chat.stdout.strip(), "pong")
        bench = subprocess.run(
            [sys.executable, "-m", "vexai", "bench", "--requests", "4", "--concurrency", "2"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(bench.returncode, 0, bench.stderr)
        self.assertIn("reference-engine floor", bench.stdout)
        limits = subprocess.run(
            [sys.executable, "-m", "vexai", "limits"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(limits.returncode, 0, limits.stderr)
        self.assertIn("local-unmetered", limits.stdout)
        self.assertIn("\"token_cap\": null", limits.stdout)


if __name__ == "__main__":
    unittest.main()
