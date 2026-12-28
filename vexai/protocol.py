from __future__ import annotations

import time
import uuid

LOCAL_PROVIDERS = {"echo", "ollama", "tiny"}


def new_id() -> str:
    return "chatcmpl-" + uuid.uuid4().hex


def approx_tokens(text: str) -> int:
    if not text or not text.strip():
        return 0
    return len(text.split())


def billing_name(provider: str | None) -> str:
    if provider in LOCAL_PROVIDERS or not provider:
        return "unmetered"
    return "upstream"


def usage_block(prompt_tokens: int, completion_tokens: int, billing: str) -> dict:
    total = prompt_tokens + completion_tokens
    unmetered = billing == "unmetered"
    return {
        "prompt_tokens": prompt_tokens,
        "completion_tokens": completion_tokens,
        "total_tokens": total,
        "billed_tokens": 0 if unmetered else total,
        "vexai_fee_tokens": 0,
        "billing": "unmetered" if unmetered else "upstream",
    }


def completion(cid: str, model: str, text: str, usage: dict) -> dict:
    created = int(time.time())
    return {
        "id": cid,
        "object": "chat.completion",
        "created": created,
        "model": model,
        "system_fingerprint": "vexai-0.4.0",
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": text},
                "finish_reason": "stop",
            }
        ],
        "usage": usage,
    }


def chunk(
    cid: str,
    model: str,
    *,
    role: str | None = None,
    content: str | None = None,
    finish: str | None = None,
    usage: dict | None = None,
) -> dict:
    delta: dict = {}
    if role:
        delta["role"] = role
    if content is not None:
        delta["content"] = content
    body = {
        "id": cid,
        "object": "chat.completion.chunk",
        "created": int(time.time()),
        "model": model,
        "system_fingerprint": "vexai-0.4.0",
        "choices": [{"index": 0, "delta": delta, "finish_reason": finish}],
    }
    if usage is not None:
        body["usage"] = usage
    return body


def error_body(message: str, code: str) -> dict:
    return {"error": {"message": message, "type": code, "code": code}}
