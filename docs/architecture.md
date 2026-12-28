# Architecture

vexAI is a single process. The standard library does the HTTP, the JSON, and the upstream sockets. There is no framework on the hot path.

```text
client
  │  POST /v1/chat/completions
  ▼
server          validate, then stream or assemble
  ▼
engine          slot, cap, stats, failover
  ▼
provider       echo | ollama | openai-compatible
```

## Hot path

1. Reject a bad request before taking a concurrency slot. Unknown models, bad roles, image parts, and oversized bodies die here.
2. Take one slot from `max_concurrent`, unless it is `0`. Zero means unlimited concurrency: the only cap is the machine. If a finite cap is set and none are free within 10 ms, return HTTP 429. The wait is short on purpose: a saturated runtime should fail visibly, not build an invisible queue.
3. If the alias is the reference engine (`echo`), `temperature` is unset or 0, and `cache_size` is non-zero, an exact-match cache can answer without calling the provider. Cache hits do not take a slot. Failover answers are not cached, so a dead Ollama is tried again on the next call. `vexai bench` sets the cache size to 0 for the run so the number stays a floor, not a cache hit.
4. Call the primary provider. Upstream calls are streamed, even when the client asked for a full JSON body. The non-streaming response is the assembled stream. Upstream sockets set `TCP_NODELAY` so small token writes are not held by Nagle.
5. If the provider raises **before** the first piece, walk `fallbacks` in order. Cycles are cut. A fallback that is not in `models` is skipped.
6. If a piece has already been yielded, do not switch models. The client has already seen tokens. A later fault ends that stream.
7. Cap the number of pieces at `max_tokens` (request value, else the alias value, else 512). The hard ceiling is `max_tokens_limit` (default 131072).
8. Release the slot in a `finally` block, including client disconnect.

Streaming responses are flushed per event. HTTP/1.1 clients get chunked SSE so the connection can be reused. JSON responses send `Content-Length` and stay keep-alive. Accepted sockets set `TCP_NODELAY`.

The reference engine has no artificial delay, which is why `vexai bench` is a floor measurement of this process and not a model score.

## Providers

| Name | Talks to | Notes |
|---|---|---|
| `echo` | nothing | Deterministic reference engine. Unmetered. Cached when the prompt repeats. Arithmetic, `ping`, and a plain statement that it has no weights. |
| `ollama` | `POST {base_url}/api/chat` | Default base `http://127.0.0.1:11434`. Unmetered. `upstream` is the Ollama model name. |
| `openai` | `POST {base_url}/chat/completions` | Default base `http://127.0.0.1:8000/v1`. Bearer token comes from the environment. Billing is `upstream` (their meter, our fee is 0). |

`echo` exists so CI, the Docker image, and a first clone do not need a GPU or a weight file. It is not a compressed neural network with the label scratched off.

## What is deliberately absent

- No bundled weights. A "most powerful model" checkpoint is a distribution problem (size, license, training data, evals), not a README adjective.
- No proactive health probe on the request path. A probe would add a round trip to every call. Dead upstreams fail, then the fallback list runs.
- No authentication, no disk writes, no plugin loader. Those are easy to add badly and are listed in the roadmap instead of being faked.

## Concurrency

`ThreadingHTTPServer` (accept queue 256) plus a `BoundedSemaphore` when `max_concurrent` is greater than 0. `max_concurrent: 0` does not take a slot. Stats counters sit behind one lock. Providers may block on sockets; they must not assume they own the process.

## Failure mode you can see

`GET /v1/stats` exposes `errors` and `rejected_busy`. A runtime that hides saturation behind retries is slower and harder to debug. vexAI reports it.
