# Tokens

The free browser model is at [robinnnn0101-ship-it.github.io/vexAI](https://robinnnn0101-ship-it.github.io/vexAI/). It does not bill tokens.

vexAI does not sell tokens. There is no account balance to top up and no daily meter on this server.

## Local is unmetered

| Provider | Where it runs | What you pay vexAI | What you pay a vendor |
|---|---|---|---|
| `echo` | this process | 0 | 0 |
| `ollama` | your machine | 0 | 0 |
| `openai` | whoever owns `base_url` | 0 | that host's own prices |

Every completion includes:

```json
{
  "prompt_tokens": 1,
  "completion_tokens": 1,
  "total_tokens": 2,
  "billed_tokens": 0,
  "vexai_fee_tokens": 0,
  "billing": "unmetered"
}
```

`billing` is `upstream` only when the provider is not local. `billed_tokens` is then an estimate of what **that** host will count. `vexai_fee_tokens` stays 0. This process never adds a second bill.

`GET /v1/limits` and `python3 -m vexai limits` return `token_cap: null`, `daily_cap: null`, `credit_balance: null`.

## What "limitless" means here

- No vexAI credit pack.
- No per-token invoice from this repository.
- `max_concurrent: 0` turns off the local busy cap (`examples/vexai.limitless.json`).
- `max_tokens` may be as high as `max_tokens_limit` (default 131072) per request.

It does **not** mean:

- A hosted key (OpenAI, Groq, OpenRouter, or anyone else) stops charging. Their key, their meter.
- This repository contains frontier weights. It does not.
- You can skip a vendor's bill by pointing `base_url` at them without paying. You can't.

The way out of per-token pricing is to run weights you control. Ollama and [llama.cpp](https://github.com/ggml-org/llama.cpp)'s `llama-server` are the paths this runtime already speaks. Quality and speed are then the model file and the hardware, not a checkout page.

Prompt and completion counts in `usage` are whitespace approximations, not a tokenizer, and not a bill.
