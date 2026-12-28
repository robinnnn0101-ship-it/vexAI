# Changelog

## 0.1.0 — 2026-12-28

First public runtime.

- OpenAI-compatible `POST /v1/chat/completions`, streaming and assembled
- Aliases `vex-1` and `vex-instant` on the reference engine
- Ollama and OpenAI-compatible providers, failover before the first token
- Concurrency cap with HTTP 429
- API keys from the environment only
- `vexai serve`, `vexai chat`, `vexai bench`
- Bench output is labeled as a reference-engine floor, not a model score
