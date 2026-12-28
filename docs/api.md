# HTTP API

Base URL when you run `python3 -m vexai serve`: `http://127.0.0.1:8787`

The server speaks HTTP/1.0 and closes the connection after each response. Clients that stream must read until the socket closes. `curl -N` does this.

## `GET /health`

```json
{"status":"ok","version":"0.1.0"}
```

## `GET /v1/models`

```json
{
  "object": "list",
  "data": [
    {"id": "vex-1", "object": "model", "owned_by": "vexlore", "provider": "echo"}
  ]
}
```

`provider` is the runtime name (`echo`, `ollama`, `openai`). Upstream URLs and API keys are not returned.

## `GET /v1/stats`

```json
{
  "object": "vexai.stats",
  "inflight": 0,
  "completed": 0,
  "errors": 0,
  "tokens_out": 0,
  "rejected_busy": 0
}
```

`tokens_out` counts streamed pieces, which for the reference engine are words. It is an operational counter, not a billed tokenizer.

## `POST /v1/chat/completions`

Request fields that 0.1.0 understands:

| Field | Required | Notes |
|---|---|---|
| `messages` | yes | 1 to 128 items. `role` is `system`, `user`, `assistant`, or `tool`. |
| `model` | no | Defaults to `default_model` in the config. Unknown name is HTTP 404. |
| `stream` | no | Boolean. Default `false`. |
| `max_tokens` | no | Integer 0 through 8192. Caps pieces from the provider. |
| `temperature` | no | Forwarded to Ollama and OpenAI-compatible upstreams. Ignored by `echo`. |
| `stop` | no | String or list of strings. |
| `n` | no | Only `1` is accepted. |

`content` is a string, or a list of `{ "type": "text", "text": "..." }` parts. Image parts return HTTP 400.

Non-streaming response:

```bash
curl -sS http://127.0.0.1:8787/v1/chat/completions \
  -H 'content-type: application/json' \
  -d '{"model":"vex-1","messages":[{"role":"user","content":"ping"}]}'
```

`usage.prompt_tokens` and `usage.completion_tokens` are whitespace counts. Do not bill against them.

Streaming response:

```bash
curl -N http://127.0.0.1:8787/v1/chat/completions \
  -H 'content-type: application/json' \
  -d '{"model":"vex-1","stream":true,"messages":[{"role":"user","content":"ping"}]}'
```

Events are `data: {json}\n\n`, then `data: [DONE]`. The first choice delta carries `role`. Later deltas carry `content`. The last choice has `finish_reason` set to `stop` and includes `usage`.

## Errors

```json
{"error":{"message":"...","type":"model_not_found","code":"model_not_found"}}
```

| HTTP | `code` | When |
|---|---|---|
| 400 | `invalid_request_error` | Bad JSON, roles, images, `n`, `max_tokens`, `stop` |
| 404 | `model_not_found` | Alias is not in the config |
| 404 | `not_found` | Unknown path |
| 413 | `invalid_request_error` | Body larger than `max_body_bytes` (default 1 MiB) |
| 429 | `rate_limit_error` | `max_concurrent` slots are taken |
| 503 | `upstream_error` | Every provider in the fallback chain failed |
| 500 | `internal_error` | Unexpected fault. The client message stays generic. |

## Authentication

None. Bind localhost, or put your own proxy in front. A key sitting in a config file is not read. Set `api_key_env` (default name `VEXAI_API_KEY`) and export the variable.
