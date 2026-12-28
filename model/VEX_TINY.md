# Model card — vex-tiny

| | |
|---|---|
| Name | `vex-tiny` |
| Owner | Vexlore |
| Version | 0.4.2 |
| License | Apache-2.0 |
| Parameters | 42,909 |
| Where it runs | In the browser on GitHub Pages, and inside `python3 -m vexai` |

## What it is

vex-tiny is a small neural encoder trained from scratch on the handbook in [train/handbook.py](../train/handbook.py). It was not trained on the public internet. It does not write essays, and it is not a frontier model.

The training loss is classification: the network learns to tell handbook questions apart. At runtime it embeds your question and returns the nearest handbook answer it learned. If that match is weak, it says it does not know.

Plain arithmetic such as `(2+2)*3` is calculated by the runtime, not by the network.

## How to use it

Anyone can open the GitHub Page. No account, no API key, no token balance. The weights download once and the rest stays on the device.

From the repo:

```bash
python3 -m vexai chat --model vex-tiny "is vexai free?"
```

## How to retrain

```bash
python3 train/train_tiny.py
```

That rewrites `vexai/weights/vex-tiny.json` and `docs/vex-tiny.json`. NumPy is only needed for training.

## What it will not do

- Pretend to be GPT, Grok, or a general assistant
- Answer news, weather, or other out-of-handbook questions
- Bill anyone for tokens
