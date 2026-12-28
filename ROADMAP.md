# Roadmap

0.2.0 is the path: unmetered local tokens, HTTP/1.1, and a cache on the reference engine. Later versions have to earn each item with tests, not with adjectives.

## Done in 0.2.0

- HTTP/1.1 keep-alive and chunked SSE
- llama.cpp server config next to the Ollama example
- No local token meter

## Next

- Optional bearer auth, so `--host 0.0.0.0` is not an open proxy
- Pass `response_format` / JSON schema through to upstreams that already support it

## Later, only with proof

- Continuous-batching notes for people terminating vexAI in front of vLLM
- Speculative-decoding passthrough where the upstream already implements it
- A first-party weight release

A first-party weight release needs three things this repository does not invent:

1. Weights you can hash
2. A license that allows the redistribution
3. Evals run with a command someone else can repeat

Until those exist, `vex-1` stays an alias. The README will not grow a leaderboard to fill the gap.
