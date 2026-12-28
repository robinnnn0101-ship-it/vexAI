# Security

## Supported versions

| Version | Status |
|---|---|
| 0.4.x | supported |
| 0.3.x | supported |
| 0.2.x | supported |
| 0.1.x | supported |

## What 0.2.0 does not protect you from

The HTTP server has **no authentication**. The default bind is `127.0.0.1`. `--host 0.0.0.0`, a Docker port publish, or a reverse proxy without auth makes every endpoint world-callable, including chat and `/v1/stats`.

Upstream API keys are read from the environment named by `api_key_env` (default `VEXAI_API_KEY`). A key placed in the JSON config is ignored. Do not add a patch that starts honoring file-based keys without a threat note.

The reference engine evaluates arithmetic with a syntax tree, not Python `eval`. Do not replace that with `eval`.

Request bodies are capped (`max_body_bytes`, default 1 MiB). Messages are capped at 128. That is a local limit, not a sandbox for the upstream model. An attached model can still be prompt-injected. Treat upstream tool access as upstream's problem and yours.

## Reporting

Use [GitHub private vulnerability reporting](https://github.com/robinnnn0101-ship-it/vexAI/security) on this repository. Please do not open a public issue for an unfixed vulnerability.

Include the version (`python3 -m vexai --version`), the provider (`echo`, `ollama`, or `openai`), and a request that reproduces the bug without live credentials.
