from __future__ import annotations

import json
from pathlib import Path

DEFAULT_CONFIG: dict = {
    "default_model": "vex-1",
    "max_concurrent": 64,
    "max_body_bytes": 1_000_000,
    "max_tokens_limit": 131072,
    "cache_size": 1024,
    "models": {
        "vex-1": {
            "provider": "echo",
            "fallbacks": ["vex-instant"],
            "max_tokens": 512,
        },
        "vex-instant": {
            "provider": "echo",
            "max_tokens": 256,
        },
        "vex-tiny": {
            "provider": "tiny",
            "max_tokens": 160,
            "cache": True,
        },
    },
}


def load_config(path: str | None) -> dict:
    if not path:
        return json.loads(json.dumps(DEFAULT_CONFIG))
    raw = Path(path).read_text(encoding="utf-8")
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError("config must be a JSON object")
    models = data.get("models")
    if not isinstance(models, dict) or not models:
        raise ValueError("config.models must be a non-empty object")
    for name, spec in models.items():
        if not isinstance(name, str) or not name:
            raise ValueError("model names must be non-empty strings")
        if not isinstance(spec, dict) or not spec.get("provider"):
            raise ValueError(f"model {name} needs a provider")
        fallbacks = spec.get("fallbacks") or []
        if not isinstance(fallbacks, list) or not all(isinstance(x, str) for x in fallbacks):
            raise ValueError(f"model {name} fallbacks must be a list of strings")
    default = data.get("default_model")
    if default not in models:
        raise ValueError("default_model is not listed in models")
    try:
        slots = int(data.get("max_concurrent", 64))
        body = int(data.get("max_body_bytes", 1_000_000))
        cache_size = int(data.get("cache_size", 1024))
        token_limit = int(data.get("max_tokens_limit", 131072))
    except (TypeError, ValueError) as exc:
        raise ValueError("max_concurrent, max_body_bytes, cache_size, and max_tokens_limit must be integers") from exc
    if slots < 0:
        raise ValueError("max_concurrent must be >= 0 (0 means unlimited)")
    if body < 1024:
        raise ValueError("max_body_bytes must be >= 1024")
    if cache_size < 0:
        raise ValueError("cache_size must be >= 0")
    if token_limit < 1:
        raise ValueError("max_tokens_limit must be >= 1")
    data["max_concurrent"] = slots
    data["max_body_bytes"] = body
    data["cache_size"] = cache_size
    data["max_tokens_limit"] = token_limit
    return data
