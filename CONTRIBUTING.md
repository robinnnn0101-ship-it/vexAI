# Contributing

Issues and pull requests are welcome. Keep them small enough to review.

## Run the tests

```bash
python3 -m unittest discover -s tests -t . -v
```

Python 3.10 or newer. No extra packages. If a change needs a dependency, say why the standard library cannot do it.

## The hot path

Do not add a framework, a retry loop, or a health probe in front of every request. Failover belongs before the first token. After that, do not swap models underneath a client that already received text.

## Claims

Do not add benchmark tables, badges, or README lines that say vexAI is the fastest or most capable model in the world.

If you measured something:

- the command is in this repo
- the hardware, weight name, and quantization are in the same paragraph
- the reference engine is labeled as a floor, never as a neural-net score

A number copied from another model card is a rejected PR.

## Secrets

Do not commit API keys, `.env` files, or a config that reads `api_key` from JSON. Tokens stay in the environment.

## Style

Match the files around you. Type hints, short functions, no narration comments. New behavior needs a test in `tests/`.
