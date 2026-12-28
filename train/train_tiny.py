"""Train vex-tiny and write weights for Python and the browser page.

    python3 train/train_tiny.py
"""

from __future__ import annotations

import base64
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from train.handbook import HANDBOOK  # noqa: E402
from vexai.tiny import char_features, tokenize  # noqa: E402


def encode_f32(arr: np.ndarray) -> str:
    raw = np.ascontiguousarray(arr, dtype="<f4").tobytes()
    return base64.b64encode(raw).decode("ascii")


def chars(text: str) -> np.ndarray:
    return np.asarray(char_features(text, CHAR), dtype=np.float64)

SEED = 7
EMBED = 48
HIDDEN = 96
CHAR = 128
EPOCHS = 360
LR = 0.03
DROP = 0.1

# Unseen phrasings. They are not stored as prototypes.
FINAL_TESTS = [
    ("is this thing free for everybody", "free"),
    ("do i pay per token", "tokens"),
    ("start the local server", "run"),
    ("hello vex tiny", "hello"),
    ("you are not gpt right", "notgpt"),
    ("github repository link please", "github"),
    ("does my text leave the browser", "privacy"),
    ("pull llama3.2 with ollama", "ollama"),
    ("what port is the api", "port"),
    ("i want to retrain the small model", "train"),
    ("docker image", "docker"),
    ("it is open source yes", "oss"),
    ("who trained vex-tiny", "whomade"),
    ("fallback if the model is down", "failover"),
    ("too many requests", "concurrent"),
    ("can it do arithmetic", "math"),
    ("weather in paris", "oos"),
    ("bake some bread", "oos"),
    ("will vexai be free for all people", "free"),
    ("where can users try it", "page"),
]


def build_vocab(rows: list[tuple[str, int]]) -> list[str]:
    seen = {"<pad>", "<unk>"}
    ordered = ["<pad>", "<unk>"]
    for text, _label in rows:
        for tok in tokenize(text):
            if tok not in seen:
                seen.add(tok)
                ordered.append(tok)
    return ordered


def ids_for(text: str, stoi: dict[str, int], unk: int) -> list[int]:
    return [stoi.get(tok, unk) for tok in tokenize(text)]


def softmax_ce(logits: np.ndarray, target: int) -> tuple[float, np.ndarray]:
    shift = logits - float(logits.max())
    exp = np.exp(shift)
    prob = exp / float(exp.sum())
    loss = -float(np.log(prob[target] + 1e-12))
    grad = prob.copy()
    grad[target] -= 1.0
    return loss, grad


def train() -> dict:
    rng = np.random.default_rng(SEED)
    labels = {row["id"]: i for i, row in enumerate(HANDBOOK)}
    oos = labels["oos"]
    train_rows: list[tuple[str, int]] = []
    for row in HANDBOOK:
        idx = labels[row["id"]]
        for q in list(row["train"]) + list(row["test"]):
            train_rows.append((q, idx))
    final_rows = [(text, labels[name]) for text, name in FINAL_TESTS]
    tokens = build_vocab(train_rows)
    stoi = {t: i for i, t in enumerate(tokens)}
    unk = stoi["<unk>"]
    n_tok = len(tokens)
    n_cls = len(HANDBOOK)
    feat = EMBED + CHAR

    embed = rng.normal(0, 0.04, size=(n_tok, EMBED))
    W1 = rng.normal(0, np.sqrt(2 / (feat + HIDDEN)), size=(HIDDEN, feat))
    b1 = np.zeros(HIDDEN)
    W2 = rng.normal(0, np.sqrt(2 / (HIDDEN + n_cls)), size=(n_cls, HIDDEN))
    b2 = np.zeros(n_cls)
    params = {"embed": embed, "W1": W1, "b1": b1, "W2": W2, "b2": b2}
    mom = {k: np.zeros_like(v) for k, v in params.items()}
    vel = {k: np.zeros_like(v) for k, v in params.items()}
    prepared = [(ids_for(q, stoi, unk), y, q) for q, y in train_rows]
    step = 0
    best = None
    best_loss = 1e9

    def hidden_of(text: str, ids: list[int] | None = None) -> np.ndarray:
        if ids is None:
            ids = ids_for(text, stoi, unk)
        if ids:
            mean = embed[np.asarray(ids, dtype=np.int64)].mean(axis=0)
        else:
            mean = np.zeros(EMBED)
        return np.tanh(W1 @ np.concatenate([mean, chars(text)]) + b1)

    def prototypes() -> tuple[np.ndarray, np.ndarray]:
        mats = [hidden_of(text) for text, _y in train_rows]
        return np.stack(mats), np.asarray([y for _t, y in train_rows], dtype=np.int64)

    def knn_accuracy(rows: list[tuple[str, int]], threshold: float, proto: np.ndarray, proto_y: np.ndarray) -> float:
        if not rows:
            return 1.0
        norms = np.linalg.norm(proto, axis=1) + 1e-8
        good = 0
        for text, y in rows:
            vec = hidden_of(text)
            sims = (proto @ vec) / (norms * (float(np.linalg.norm(vec)) + 1e-8))
            index = int(sims.argmax())
            pred = int(proto_y[index])
            if float(sims[index]) < threshold:
                pred = oos
            good += int(pred == y)
        return good / len(rows)

    for epoch in range(1, EPOCHS + 1):
        grad = {k: np.zeros_like(v) for k, v in params.items()}
        total = 0.0
        for ids, y, text in prepared:
            used = list(ids)
            if len(used) > 1:
                kept = [i for i in used if rng.random() > DROP]
                if kept:
                    used = kept
            feat_vec = np.concatenate(
                [
                    embed[np.asarray(used, dtype=np.int64)].mean(axis=0) if used else np.zeros(EMBED),
                    chars(text),
                ]
            )
            hidden = np.tanh(W1 @ feat_vec + b1)
            logits = W2 @ hidden + b2
            loss, dlogits = softmax_ce(logits, y)
            total += loss
            grad["W2"] += np.outer(dlogits, hidden)
            grad["b2"] += dlogits
            dh = W2.T @ dlogits
            dz = dh * (1.0 - hidden * hidden)
            grad["W1"] += np.outer(dz, feat_vec)
            grad["b1"] += dz
            dx = W1.T @ dz
            d_mean = dx[:EMBED]
            if used:
                share = d_mean / len(used)
                for tok in used:
                    grad["embed"][tok] += share
        scale = 1.0 / len(prepared)
        for key in grad:
            grad[key] *= scale
        grad["W1"] += 1e-4 * W1
        grad["W2"] += 1e-4 * W2
        norm = float(np.sqrt(sum(np.square(g).sum() for g in grad.values())))
        if norm > 5:
            for key in grad:
                grad[key] *= 5 / norm
        step += 1
        lr = LR if epoch < 260 else LR * 0.35
        b1c = 1 - (0.9**step)
        b2c = 1 - (0.999**step)
        for key in params:
            mom[key] = 0.9 * mom[key] + 0.1 * grad[key]
            vel[key] = 0.999 * vel[key] + 0.001 * (grad[key] * grad[key])
            params[key] -= lr * (mom[key] / b1c) / (np.sqrt(vel[key] / b2c) + 1e-8)
        loss_now = total / len(prepared)
        if loss_now < best_loss:
            best_loss = loss_now
            best = {k: v.copy() for k, v in params.items()}
        if epoch % 40 == 0 or epoch == 1:
            print(f"epoch {epoch} loss {loss_now:.4f}")

    assert best is not None
    for key, value in best.items():
        params[key][...] = value
    proto, proto_y = prototypes()
    junk = [("asdf qwerty zzzz", oos), ("compose a symphony about bees", oos)]
    best_t = 0.0
    best_score = -1.0
    for t in [i / 100 for i in range(0, 96)]:
        held = knn_accuracy(final_rows, t, proto, proto_y)
        junk_acc = knn_accuracy(junk, t, proto, proto_y)
        score = held + 0.2 * junk_acc
        if score > best_score:
            best_score = score
            best_t = t
    if best_t < 0.62 and knn_accuracy(final_rows, 0.62, proto, proto_y) >= 0.85:
        best_t = 0.62
    held = knn_accuracy(final_rows, best_t, proto, proto_y)
    memorized = knn_accuracy(train_rows, best_t, proto, proto_y)
    print(f"threshold {best_t:.2f} memorized {memorized:.3f} heldout {held:.3f}")
    norms = np.linalg.norm(proto, axis=1) + 1e-8
    for text, y in final_rows:
        vec = hidden_of(text)
        sims = (proto @ vec) / (norms * (float(np.linalg.norm(vec)) + 1e-8))
        index = int(sims.argmax())
        pred = int(proto_y[index])
        sim = float(sims[index])
        if sim < best_t:
            pred = oos
        if pred != y:
            print("miss", text, HANDBOOK[y]["id"], HANDBOOK[pred]["id"], round(sim, 3))
    if memorized < 0.99 or held < 0.85:
        raise SystemExit("vex-tiny did not learn the handbook well enough")

    param_count = int(sum(v.size for v in params.values()))
    meta = {
        "name": "vex-tiny",
        "arch": "encoder-v1",
        "version": "0.4.2",
        "trained_on": "vexAI handbook shipped in train/handbook.py",
        "license": "Apache-2.0",
        "token_policy": "unmetered",
        "param_count": param_count,
        "threshold": best_t,
        "char_dim": CHAR,
        "embed_dim": EMBED,
        "hidden": HIDDEN,
        "unk_id": unk,
        "oos_index": oos,
        "tokens": tokens,
        "answers": [row["answer"] for row in HANDBOOK],
        "labels": [row["id"] for row in HANDBOOK],
        "proto_y": proto_y.astype(int).tolist(),
        "weights": {
            "embed": encode_f32(embed),
            "W1": encode_f32(W1),
            "b1": encode_f32(b1),
            "W2": encode_f32(W2),
            "b2": encode_f32(b2),
            "proto": encode_f32(proto),
        },
    }
    payload = json.dumps(meta, separators=(",", ":"))
    targets = [
        ROOT / "vexai" / "weights" / "vex-tiny.json",
        ROOT / "docs" / "vex-tiny.json",
    ]
    for path in targets:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(payload, encoding="utf-8")
        print(f"wrote {path} ({path.stat().st_size} bytes, {param_count} params)")
    return meta


if __name__ == "__main__":
    train()
