from __future__ import annotations

import json
import socket
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

from vexai import __version__
from vexai.engine import Engine, EngineError
from vexai.protocol import error_body


class VexServer(ThreadingHTTPServer):
    request_queue_size = 256
    daemon_threads = True
    allow_reuse_address = True


def build_handler(engine: Engine):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def version_string(self):
            return f"vexAI/{__version__}"

        def log_message(self, fmt, *args):
            sys.stderr.write("vexai " + (fmt % args) + "\n")

        def setup(self):
            super().setup()
            try:
                self.connection.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            except (OSError, AttributeError):
                pass

        def handle(self):
            self.engine = engine
            super().handle()

        def do_OPTIONS(self):
            self._empty(204)

        def do_GET(self):
            path = _path(self.path)
            if path == "/":
                self._json(
                    200,
                    {
                        "object": "vexai.runtime",
                        "name": "vexAI",
                        "version": __version__,
                        "models": "/v1/models",
                        "limits": "/v1/limits",
                        "token_policy": "local-unmetered",
                    },
                )
                return
            if path == "/health":
                self._json(200, {"status": "ok", "version": __version__})
                return
            if path == "/v1/models":
                self._json(200, self.engine.models())
                return
            if path == "/v1/limits":
                self._json(200, self.engine.limits())
                return
            if path == "/v1/stats":
                self._json(200, self.engine.stats())
                return
            self._json(404, error_body("not found", "not_found"))

        def do_POST(self):
            path = _path(self.path)
            if path != "/v1/chat/completions":
                self._json(404, error_body("not found", "not_found"))
                return
            body, err = self._read_json()
            if err is not None:
                status, payload = err
                self._json(status, payload)
                return
            stream = body.get("stream")
            if stream is not None and not isinstance(stream, bool):
                self._json(400, error_body("stream must be a boolean", "invalid_request_error"))
                return
            try:
                if stream:
                    self._sse(body)
                else:
                    self._json(200, self.engine.complete(body))
            except EngineError as exc:
                self._json(exc.status, error_body(str(exc), exc.code))
            except Exception:
                sys.stderr.write("vexai internal error\n")
                self._json(500, error_body("internal error", "internal_error"))

        def _sse(self, body: dict):
            try:
                chunks = self.engine.stream_chunks(body)
                first = next(chunks)
            except EngineError as exc:
                self._json(exc.status, error_body(str(exc), exc.code))
                return
            except Exception:
                sys.stderr.write("vexai internal error\n")
                self._json(500, error_body("internal error", "internal_error"))
                return
            self._chunked = self.request_version == "HTTP/1.1"
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream; charset=utf-8")
            self.send_header("Cache-Control", "no-cache")
            if self._chunked:
                self.send_header("Transfer-Encoding", "chunked")
            else:
                self.send_header("Connection", "close")
            self._cors()
            self.end_headers()
            try:
                self._write_body(self._event_bytes(first))
                for item in chunks:
                    self._write_body(self._event_bytes(item))
                self._write_body(b"data: [DONE]\n\n")
            except (BrokenPipeError, ConnectionResetError):
                return
            except Exception:
                try:
                    self._write_body(b"data: [DONE]\n\n")
                except (BrokenPipeError, ConnectionResetError, OSError):
                    return
            finally:
                self._finish_chunks()

        def _event_bytes(self, item: dict) -> bytes:
            payload = json.dumps(item, separators=(",", ":")).encode("utf-8")
            return b"data: " + payload + b"\n\n"

        def _write_body(self, data: bytes) -> None:
            if getattr(self, "_chunked", False):
                self.wfile.write(b"%X\r\n" % len(data) + data + b"\r\n")
            else:
                self.wfile.write(data)
            self.wfile.flush()

        def _finish_chunks(self) -> None:
            if not getattr(self, "_chunked", False):
                return
            try:
                self.wfile.write(b"0\r\n\r\n")
                self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, OSError):
                return
            self._chunked = False

        def _read_json(self):
            try:
                length = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                return None, (400, error_body("invalid Content-Length", "invalid_request_error"))
            limit = int(self.engine.config.get("max_body_bytes") or 1_000_000)
            if length > limit:
                return None, (413, error_body("body too large", "invalid_request_error"))
            raw = self.rfile.read(length) if length else b""
            if not raw:
                return None, (400, error_body("body is required", "invalid_request_error"))
            try:
                data = json.loads(raw.decode("utf-8"))
            except (UnicodeDecodeError, json.JSONDecodeError):
                return None, (400, error_body("body must be JSON", "invalid_request_error"))
            if not isinstance(data, dict):
                return None, (400, error_body("body must be a JSON object", "invalid_request_error"))
            return data, None

        def _json(self, status: int, payload: dict):
            raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self._cors()
            self.end_headers()
            self.wfile.write(raw)

        def _empty(self, status: int):
            self.send_response(status)
            self.send_header("Content-Length", "0")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
            self._cors()
            self.end_headers()

        def _cors(self):
            self.send_header("Access-Control-Allow-Origin", "*")

    return Handler


def _path(raw: str) -> str:
    path = urlparse(raw).path.rstrip("/")
    return path or "/"


def serve_forever(host: str, port: int, engine: Engine) -> None:
    httpd = VexServer((host, port), build_handler(engine))
    print(f"vexAI {__version__} http://{host}:{port}", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
