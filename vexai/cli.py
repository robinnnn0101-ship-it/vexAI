from __future__ import annotations

import argparse
import json
import sys

from vexai import __version__
from vexai.bench import format_bench, run_bench
from vexai.config import load_config
from vexai.engine import Engine, EngineError
from vexai.server import serve_forever


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="vexai", description="vexAI inference runtime")
    parser.add_argument("--version", action="version", version=f"vexAI {__version__}")
    sub = parser.add_subparsers(dest="cmd", required=True)

    serve = sub.add_parser("serve", help="run the OpenAI-compatible HTTP server")
    serve.add_argument("--host", default="127.0.0.1")
    serve.add_argument("--port", type=int, default=8787)
    serve.add_argument("--config", help="path to a JSON config file")

    bench = sub.add_parser("bench", help="measure the reference-engine floor")
    bench.add_argument("--config")
    bench.add_argument("--model")
    bench.add_argument("--requests", type=int, default=32)
    bench.add_argument("--concurrency", type=int, default=4)

    sub.add_parser("limits", help="print the token policy (local models are unmetered)")

    chat = sub.add_parser("chat", help="send one prompt to the local engine")
    chat.add_argument("prompt")
    chat.add_argument("--config")
    chat.add_argument("--model")
    chat.add_argument("--stream", action="store_true")

    args = parser.parse_args(argv)
    try:
        config = load_config(getattr(args, "config", None))
    except (OSError, ValueError) as exc:
        sys.stderr.write(f"vexai: config error: {exc}\n")
        return 2
    engine = Engine(config)

    if args.cmd == "serve":
        try:
            serve_forever(args.host, args.port, engine)
        except OSError as exc:
            sys.stderr.write(f"vexai: {exc}\n")
            return 1
        return 0

    if args.cmd == "bench":
        try:
            row = run_bench(engine, args.model, args.requests, args.concurrency)
        except ValueError as exc:
            sys.stderr.write(f"vexai: {exc}\n")
            return 2
        sys.stdout.write(format_bench(row))
        return 0 if row["errors"] == 0 else 1

    if args.cmd == "limits":
        sys.stdout.write(json.dumps(engine.limits(), indent=2) + "\n")
        return 0

    body = {
        "model": args.model or config["default_model"],
        "messages": [{"role": "user", "content": args.prompt}],
    }
    try:
        if args.stream:
            for item in engine.stream_chunks(body):
                delta = item["choices"][0]["delta"]
                piece = delta.get("content")
                if piece:
                    sys.stdout.write(piece)
                    sys.stdout.flush()
            sys.stdout.write("\n")
        else:
            result = engine.complete(body)
            sys.stdout.write(result["choices"][0]["message"]["content"] + "\n")
    except EngineError as exc:
        sys.stderr.write(f"vexai: {exc}\n")
        return 1
    return 0
