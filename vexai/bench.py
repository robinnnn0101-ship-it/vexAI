from __future__ import annotations

import time
from concurrent.futures import ThreadPoolExecutor, as_completed

from vexai.engine import Engine, EngineError


def percentile(values: list[float], pct: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    index = int(round((pct / 100) * (len(ordered) - 1)))
    index = max(0, min(len(ordered) - 1, index))
    return ordered[index]


def run_bench(engine: Engine, model: str | None, requests: int, concurrency: int) -> dict:
    if requests < 1:
        raise ValueError("requests must be >= 1")
    if concurrency < 1:
        raise ValueError("concurrency must be >= 1")
    target = model or engine.config["default_model"]
    body = {"model": target, "messages": [{"role": "user", "content": "ping"}]}
    latencies: list[float] = []
    errors = 0
    tokens = 0
    started = time.perf_counter()
    saved_cache = engine.cache.size
    engine.cache.size = 0

    def once():
        t0 = time.perf_counter()
        result = engine.complete(body)
        elapsed = (time.perf_counter() - t0) * 1000
        text = result["choices"][0]["message"]["content"]
        return elapsed, result["usage"]["completion_tokens"], text

    workers = min(concurrency, requests)
    try:
        with ThreadPoolExecutor(max_workers=workers) as pool:
            futures = [pool.submit(once) for _ in range(requests)]
            for future in as_completed(futures):
                try:
                    elapsed, count, _text = future.result()
                except (EngineError, Exception):
                    errors += 1
                    continue
                latencies.append(elapsed)
                tokens += count
    finally:
        engine.cache.size = saved_cache
    elapsed_s = max(time.perf_counter() - started, 1e-6)
    return {
        "model": target,
        "requests": requests,
        "concurrency": concurrency,
        "ok": len(latencies),
        "errors": errors,
        "p50_ms": percentile(latencies, 50),
        "p95_ms": percentile(latencies, 95),
        "tokens_out": tokens,
        "tokens_per_s": tokens / elapsed_s,
    }


def format_bench(row: dict) -> str:
    return (
        "vexAI bench\n"
        "note: reference-engine floor, not a model leaderboard score\n"
        f"model: {row['model']}\n"
        f"requests: {row['requests']}\n"
        f"concurrency: {row['concurrency']}\n"
        f"ok: {row['ok']}\n"
        f"errors: {row['errors']}\n"
        f"p50_ms: {row['p50_ms']:.3f}\n"
        f"p95_ms: {row['p95_ms']:.3f}\n"
        f"tokens_out: {row['tokens_out']}\n"
        f"tokens_per_s: {row['tokens_per_s']:.1f}\n"
    )
