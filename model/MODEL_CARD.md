# Model card — vex-1 and vex-instant

| | |
|---|---|
| Name | `vex-1` (flagship alias), `vex-instant` (reference alias) |
| Owner | Vexlore |
| Version | 0.2.0 |
| Date | 2026-12-28 |
| License | Apache-2.0 for this runtime. Upstream weights keep their own license. |

## What ships in the repository

Both aliases default to the `echo` provider.

`echo` is a deterministic reference engine:

- `ping` returns `pong`
- a pure arithmetic expression is evaluated with real operator precedence, no `eval` of Python
- identity questions state that this process has no neural weights
- every other prompt is answered by saying a real model is not attached

It exists so the protocol, the stream, the cap, and the failover can be tested on a laptop with no download. It will not pass a reasoning benchmark. It is not supposed to.

## What `vex-1` is for

`vex-1` is the name you keep when you attach a real model. Change the provider, not the client.

```json
{
  "provider": "ollama",
  "upstream": "llama3.2",
  "base_url": "http://127.0.0.1:11434",
  "fallbacks": ["vex-instant"]
}
```

or an OpenAI-compatible server (`vLLM`, `llama.cpp`, a hosted API):

```json
{
  "provider": "openai",
  "upstream": "served-model-name",
  "base_url": "http://127.0.0.1:8000/v1",
  "api_key_env": "VEXAI_API_KEY",
  "fallbacks": ["vex-instant"]
}
```

After that, quality, context length, and speed are properties of `upstream`. Say the upstream's name when you quote a score.

Local upstreams (Ollama, llama.cpp on this machine) are unmetered. `usage.billed_tokens` is 0 and vexAI does not keep a credit balance. A hosted `base_url` is billed by that host. See [docs/tokens.md](../docs/tokens.md).

## Intended use

- Local and self-hosted chat completions
- A stable alias in front of swappable weights
- CI for clients that speak the OpenAI chat API

## Out of scope

- Claiming a world-record model from this repository alone
- Hidden chain-of-thought
- Image inputs (HTTP 400)
- Training, fine-tuning, or a tokenizer that matches any specific model family
- A vexAI token SKU. There isn't one.

## Metrics

`python3 -m vexai bench` reports latency and pieces per second for the process you just built, on the model alias you name. The reference engine is a floor. It is not comparable to MMLU, GPQA, or a vendor speed table.

When an upstream is attached, measure that system yourself and publish the hardware, the weight name, the quantization, and the command. Numbers without that are rejected in review. See [CONTRIBUTING.md](../CONTRIBUTING.md).

## Ethical notes

The reference engine does not browse, does not call tools, and does not retain prompts. An attached upstream might. Read that project's data policy before you point `vex-1` at it.

Do not bind `--host 0.0.0.0` on a shared network until you have put an authenticating proxy in front. 0.2.0 will serve whoever can open the socket.
