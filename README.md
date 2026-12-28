<p align="center">
  <img src="docs/logo.svg" alt="vexAI" width="640">
</p>

<p align="center">
  <strong>Open inference runtime from Vexlore.</strong><br>
  One OpenAI-compatible server. Streaming. Failover. No hidden benchmark theater.
</p>

<p align="center">
  <a href="https://github.com/robinnnn0101-ship-it/vexAI/actions/workflows/ci.yml"><img src="https://github.com/robinnnn0101-ship-it/vexAI/actions/workflows/ci.yml/badge.svg" alt="ci"></a>
  <img src="https://img.shields.io/badge/python-3.10%2B-22D3EE" alt="Python 3.10+">
  <img src="https://img.shields.io/badge/license-Apache--2.0-9945FF" alt="Apache-2.0">
  <img src="https://img.shields.io/badge/protocol-OpenAI%20compatible-34D399" alt="OpenAI compatible">
</p>

<p align="center">
  <a href="https://robinnnn0101-ship-it.github.io/vexAI/"><strong>Open the free studio</strong></a>
  · no account · no token bill
</p>

The page is `docs/` on `main`. If the link 404s, enable it once: **Settings → Pages → Deploy from a branch → `main` → `/docs` → Save**.

The studio is not a frontier model and it is not always right.

| Mode | What it actually does |
|---|---|
| Chat | vex-tiny for vexAI. Anything it doesn't know is answered with the source text. |
| Talk | Microphone and spoken replies. Chrome may send audio to the browser vendor. |
| Search | Wikipedia, linked. Weather is a live Open-Meteo reading when you name a city. |
| Image / Video / GIF | Drawn on your device. Not a photo model. GIF is not the Giphy catalog. |
| Voice | Reads text aloud in the browser. |
| Control | Drives this page. It cannot control your computer. You can preview a shared window locally. |
| Quantum | A real circuit simulator, up to 6 qubits. |

vexAI is the serving path in front of a model. It speaks the chat-completions API, flushes tokens as they arrive, and fails over **before the first token** if the upstream is dead.

The flagship alias is `vex-1`. In this repository that alias is backed by a deterministic reference engine, so a fresh clone runs with nothing to download. Point `vex-1` at [Ollama](https://ollama.com) or any OpenAI-compatible server (including [llama.cpp](https://github.com/ggml-org/llama.cpp) `llama-server`) and the intelligence is that model's. vexAI's job is the path: short, measured, and honest when it breaks.

This is not a weight dump, and it does not reprint another lab's scores as its own.

## Tokens

There is no vexAI token to buy. Local providers are **unmetered**: `billed_tokens` is 0, `vexai_fee_tokens` is 0, and `GET /v1/limits` returns `token_cap: null`.

| Path | Bill |
|---|---|
| Run the model yourself (`echo`, Ollama, llama.cpp on your machine) | No vendor meter. The limit is hardware. |
| Point `vex-1` at a hosted API | That host still bills their key. vexAI adds nothing on top. |

`python3 -m vexai limits` prints the same policy. Detail is in [docs/tokens.md](docs/tokens.md). Unlimited here means no credit pack in this server. It does not unlock someone else's API for free, and it does not ship frontier weights.

## Status

| | 0.4.0 |
|---|---|
| `POST /v1/chat/completions` | yes |
| Streaming SSE (HTTP/1.1 chunked) | yes |
| Keep-alive on JSON responses | yes |
| TCP_NODELAY (client socket and upstream socket) | yes |
| Exact-match cache for the reference engine | yes |
| Ollama provider | yes, unmetered |
| OpenAI-compatible provider (vLLM, llama.cpp server, hosted APIs) | yes |
| Failover before the first token | yes |
| Local token meter | none |
| Trained handbook model (`vex-tiny`) | yes — small, not a frontier model |
| Browser demo | [GitHub Pages](https://robinnnn0101-ship-it.github.io/vexAI/) |
| Reference engine (`vex-instant`) | yes — not a neural net |
| Frontier weights bundled | no |
| `vex-tiny` weights | yes — handbook model, in the repo and on the page |
| Authentication | no — default bind is localhost |

## 60 seconds

Requires Python 3.10 or newer. No install step.

```bash
git clone https://github.com/robinnnn0101-ship-it/vexAI.git
cd vexAI
python3 -m vexai serve
```

Another shell:

```bash
curl -sS http://127.0.0.1:8787/v1/chat/completions \
  -H 'content-type: application/json' \
  -d '{"model":"vex-1","messages":[{"role":"user","content":"(2+2)*3"}]}'
```

```bash
python3 -m vexai chat "who are you?"
python3 -m vexai bench
```

`bench` measures the **reference-engine floor** on your machine, with the response cache turned off for that run. The report says so on the first lines. It is not a model leaderboard number. Do not publish it as one.

Repeated identical prompts to the reference engine are served from an exact-match cache (`cache_size`, default 1024). That is a latency win for the protocol path. It does not make the reference engine a neural model. Set `cache_size` to 0 to disable it. Ollama and hosted providers are not cached unless a model sets `"cache": true` and `temperature` is 0.

## Attach a real model

`examples/vexai.ollama.json` routes `vex-1` to a local Ollama model and keeps `vex-instant` as the fallback if Ollama is down. `examples/vexai.limitless.json` is the same idea with `max_concurrent: 0` (no local busy cap) and a higher `max_tokens` ceiling. Tokens stay unmetered because the weights are on your machine.

```bash
# terminal A — weights you already pulled
ollama serve
ollama pull llama3.2

# terminal B
python3 -m vexai serve --config examples/vexai.limitless.json
```

llama.cpp's server is the other fast local path. It speaks the OpenAI API, so vexAI does not need a new provider:

```bash
llama-server -m your-model.gguf --port 8080
python3 -m vexai serve --config examples/vexai.llamacpp.json
```

Any server that implements `POST /v1/chat/completions` works the same way. Copy [`examples/vexai.openai.json`](examples/vexai.openai.json), set the upstream model name, and export the key in the environment. Keys in the JSON file are ignored on purpose. A hosted key is still billed by that host.

```bash
export VEXAI_API_KEY=...
python3 -m vexai serve --config examples/vexai.openai.json
```

Failover rule: if the primary errors **before** it yields a token, vexAI tries the fallback list. If a token has already been sent, the stream is not silently swapped onto another model.

## API

| Method | Path | |
|---|---|---|
| `GET` | `/health` | liveness |
| `GET` | `/v1/models` | aliases, no secrets |
| `GET` | `/v1/limits` | token policy. Local cap is null. |
| `POST` | `/v1/chat/completions` | stream or assemble |
| `GET` | `/v1/stats` | inflight, completed, cache, busy rejects |

Token counts are whitespace approximations, not a tokenizer, and not a bill. Details and curl for streaming are in [docs/api.md](docs/api.md). The token policy is in [docs/tokens.md](docs/tokens.md). The hot path is described in [docs/architecture.md](docs/architecture.md). What `vex-1` is, and is not, is in [model/MODEL_CARD.md](model/MODEL_CARD.md).

The server binds `127.0.0.1:8787` unless you pass `--host`. There is no auth in 0.2.0. Do not expose it on an open network.

## Docker

```bash
docker build -t vexai .
docker run --rm -p 8787:8787 vexai
```

To use a config, mount it and override the command:

```bash
docker run --rm -p 8787:8787 \
  -v "$PWD/examples/vexai.ollama.json:/config.json:ro" \
  --add-host=host.docker.internal:host-gateway \
  vexai serve --host 0.0.0.0 --port 8787 --config /config.json
```

Inside the container, point `base_url` at `http://host.docker.internal:11434`, not `127.0.0.1`.

## Layout

```text
vexai/            runtime: config, engine, providers, HTTP, CLI
tests/            unit tests, stdlib only
examples/         echo, Ollama, and OpenAI-compatible configs
docs/             API and architecture
model/            model card for the aliases this repo ships
```

## Develop

```bash
python3 -m unittest discover -s tests -t . -v
python3 -m vexai bench --requests 32 --concurrency 4
```

Optional editable install, so the `vexai` command is on `PATH`:

```bash
pip install -e .
```

The runtime imports nothing outside the standard library. Keep it that way unless a dependency earns its place.

Contributing rules, including the ban on borrowed benchmark claims, are in [CONTRIBUTING.md](CONTRIBUTING.md). Security notes are in [SECURITY.md](SECURITY.md). The short roadmap is in [ROADMAP.md](ROADMAP.md).

## License

[Apache-2.0](LICENSE). Copyright 2026 Vexlore.
