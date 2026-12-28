# Changelog

## 0.4.3 — 2026-12-28

The studio controls stay on screen and finish inside the click.

- Tabs, Listen, Speak, Search, Draw, PNG, and GIF were checked in a browser
- PNG and GIF download in the click, so the browser does not block them
- Record video, then press Save video
- "Hello how are you" no longer repeats the canned greeting

## 0.4.2 — 2026-12-28

The studio page is a six-tab interface. Each control does one thing.

- Chat, Talk, Search, Image, Voice, Quantum
- Image: Draw, then Download PNG, Download GIF, or Download video
- Talk: Listen once and speak the answer. Voice: Speak and Stop
- Quantum: H, X, Z, CNOT, Bell pair, Reset, with live probabilities
- vex-tiny retrained on those controls

## 0.4.1 — 2026-12-28

World questions are answered from the source instead of refused.

- Wikipedia search now picks the article whose introduction answers the question
- Weather in a named city is a live Open-Meteo reading
- The page shows that text and the link. It still does not invent a fact when no page comes back

## 0.4.0 — 2026-12-28

Studio modes on the free page. The handbook model was retrained so it describes them accurately.

- Talk: browser speech recognition and spoken replies
- Search: Wikipedia, with the article link, or a refusal. No live weather or news
- Image, video, and GIF: generated on the device. Not a photo model and not the Giphy catalog
- Voice: text to speech
- Control: drives this page only, including an optional local window preview
- Quantum: a real statevector simulator, up to 6 qubits
- Facts are not guaranteed. Handbook answers are about vexAI. World facts are quoted or refused

## 0.3.0 — 2026-12-28

vex-tiny, a real small model, and a free page where anyone can use it.

- Trained `vex-tiny` on the handbook in `train/handbook.py` (39,061 parameters)
- `python3 -m vexai chat --model vex-tiny "..."` serves it with `billing: unmetered`
- GitHub Pages chat runs the same weights in the browser. No account, no upload, no token fee
- Retrain with `python3 train/train_tiny.py`

## 0.2.0 — 2026-12-28

Faster path. No local token meter.

- Local providers (`echo`, `ollama`) report `billing: unmetered` and `billed_tokens: 0`
- `vexai_fee_tokens` is always 0. Hosted upstreams keep their own bill, under `billing: upstream`
- `GET /v1/limits` and `vexai limits`. `token_cap`, `daily_cap`, and `credit_balance` are null
- `max_concurrent: 0` disables the local busy cap
- Per-request `max_tokens` ceiling raised to 131072 (`max_tokens_limit`)
- HTTP/1.1 keep-alive for JSON, chunked SSE for streams
- TCP_NODELAY on accepted sockets and on upstream sockets
- Exact-match response cache for the reference engine (off during `vexai bench`)
- Examples for an unmetered Ollama config and a llama.cpp server

## 0.1.0 — 2026-12-28

First public runtime.

- OpenAI-compatible `POST /v1/chat/completions`, streaming and assembled
- Aliases `vex-1` and `vex-instant` on the reference engine
- Ollama and OpenAI-compatible providers, failover before the first token
- Concurrency cap with HTTP 429
- API keys from the environment only
- `vexai serve`, `vexai chat`, `vexai bench`
- Bench output is labeled as a reference-engine floor, not a model score
