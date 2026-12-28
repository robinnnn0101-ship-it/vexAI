# Roadmap

0.1.0 is the path. Later versions have to earn each item with tests, not with adjectives.

## Next

- Optional bearer auth, so `--host 0.0.0.0` is not an open proxy
- HTTP/1.1 chunked responses, then keep the 1.0 close-delimited stream working
- Pass `response_format` / JSON schema through to upstreams that already support it
- A documented vLLM and llama.cpp config next to the Ollama example

## Later, only with proof

- Continuous-batching notes for people terminating vexAI in front of vLLM
- Speculative-decoding passthrough where the upstream already implements it
- A first-party weight release

A first-party weight release needs three things this repository does not invent:

1. Weights you can hash
2. A license that allows the redistribution
3. Evals run with a command someone else can repeat

Until those exist, `vex-1` stays an alias. The README will not grow a leaderboard to fill the gap.
