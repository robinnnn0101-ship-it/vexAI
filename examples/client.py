"""Tiny stdlib client for a local vexAI server.

    python3 examples/client.py "ping"
"""

from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request


def main() -> int:
    prompt = sys.argv[1] if len(sys.argv) > 1 else "ping"
    body = json.dumps(
        {"model": "vex-1", "messages": [{"role": "user", "content": prompt}]}
    ).encode()
    req = urllib.request.Request(
        "http://127.0.0.1:8787/v1/chat/completions",
        data=body,
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            payload = json.loads(resp.read().decode())
    except urllib.error.URLError as exc:
        sys.stderr.write(f"vexai client: {exc}\n")
        sys.stderr.write("start the server with: python3 -m vexai serve\n")
        return 1
    sys.stdout.write(payload["choices"][0]["message"]["content"] + "\n")
    usage = payload.get("usage") or {}
    if usage:
        sys.stderr.write(
            f"billing={usage.get('billing')} billed_tokens={usage.get('billed_tokens')} "
            f"vexai_fee_tokens={usage.get('vexai_fee_tokens')}\n"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
