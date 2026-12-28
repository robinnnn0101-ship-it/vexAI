"""vex-tiny inference. Standard library only.

The model is a small neural encoder trained on the handbook in train/handbook.py.
Runtime picks the nearest handbook question in that learned space.
"""

from __future__ import annotations

import base64
import json
import math
import re
import struct
from pathlib import Path

_TOKEN = re.compile(r"[a-z0-9]+(?:[.'-][a-z0-9]+)*|[?!,]")
_MATH = re.compile(r"[0-9.\s+\-*/()]+")
_ASCII = re.compile(r"[^a-z0-9?.!,'\-\s]+")
_SPACE = re.compile(r"\s+")

WEIGHTS = Path(__file__).resolve().parent / "weights" / "vex-tiny.json"


def normalize(text: str) -> str:
    text = (text or "").lower().replace("\u2019", "'")
    text = _ASCII.sub(" ", text)
    return _SPACE.sub(" ", text).strip()


def tokenize(text: str) -> list[str]:
    return _TOKEN.findall(normalize(text))


def fnv32(data: bytes) -> int:
    h = 2166136261
    for byte in data:
        h ^= byte
        h = (h * 16777619) & 0xFFFFFFFF
    return h


def char_features(text: str, dim: int) -> list[float]:
    raw = f" {normalize(text)} "
    vec = [0.0] * dim
    if len(raw) < 3 or dim <= 0:
        return vec
    for i in range(len(raw) - 2):
        gram = raw[i : i + 3].encode("utf-8")
        bucket = fnv32(gram) % dim
        sign = 1.0 if (fnv32(b"s" + gram) & 1) == 0 else -1.0
        vec[bucket] += sign
    norm = math.sqrt(sum(v * v for v in vec))
    if norm > 0:
        vec = [v / norm for v in vec]
    return vec


def decode_f32(blob: str) -> list[float]:
    raw = base64.b64decode(blob)
    count = len(raw) // 4
    return list(struct.unpack("<" + str(count) + "f", raw))


def dot(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


def matvec(matrix: list[float], rows: int, cols: int, vec: list[float]) -> list[float]:
    out = [0.0] * rows
    for r in range(rows):
        off = r * cols
        total = 0.0
        for c in range(cols):
            total += matrix[off + c] * vec[c]
        out[r] = total
    return out


def add(a: list[float], b: list[float]) -> list[float]:
    return [x + y for x, y in zip(a, b)]


def try_arith(text: str) -> str | None:
    raw = (text or "").strip()
    if not raw or not _MATH.fullmatch(raw):
        return None
    from vexai.providers import _eval_arith, _format_number

    try:
        return _format_number(_eval_arith(raw))
    except Exception:
        return None


class TinyModel:
    def __init__(self, meta: dict):
        self.meta = meta
        self.tokens: list[str] = list(meta["tokens"])
        self.stoi = {tok: i for i, tok in enumerate(self.tokens)}
        self.answers: list[str] = list(meta["answers"])
        self.labels: list[str] = list(meta["labels"])
        self.unk = int(meta["unk_id"])
        self.oos = int(meta["oos_index"])
        self.threshold = float(meta["threshold"])
        self.char_dim = int(meta["char_dim"])
        self.embed_dim = int(meta["embed_dim"])
        self.hidden_dim = int(meta["hidden"])
        n = len(self.tokens)
        feat = self.embed_dim + self.char_dim
        k = len(self.answers)
        p = len(meta["proto_y"])
        weights = meta["weights"]
        embed = decode_f32(weights["embed"])
        if len(embed) != n * self.embed_dim:
            raise ValueError("embed shape does not match the vocab")
        self.embed = embed
        self.W1 = decode_f32(weights["W1"])
        self.b1 = decode_f32(weights["b1"])
        self.W2 = decode_f32(weights["W2"])
        self.b2 = decode_f32(weights["b2"])
        self.proto = decode_f32(weights["proto"])
        self.proto_y = [int(x) for x in meta["proto_y"]]
        if len(self.W1) != self.hidden_dim * feat or len(self.b1) != self.hidden_dim:
            raise ValueError("encoder shape does not match")
        if len(self.W2) != k * self.hidden_dim or len(self.proto) != p * self.hidden_dim:
            raise ValueError("prototype shape does not match")
        del k, p, n, feat
        self.proto_norm = []
        for i in range(len(self.proto_y)):
            off = i * self.hidden_dim
            row = self.proto[off : off + self.hidden_dim]
            self.proto_norm.append(math.sqrt(dot(row, row)) + 1e-8)

    @classmethod
    def load(cls, path: str | Path) -> "TinyModel":
        meta = json.loads(Path(path).read_text(encoding="utf-8"))
        return cls(meta)

    @classmethod
    def load_default(cls) -> "TinyModel":
        if not WEIGHTS.is_file():
            raise FileNotFoundError(f"vex-tiny weights missing: {WEIGHTS}")
        return cls.load(WEIGHTS)

    def token_ids(self, text: str) -> list[int]:
        return [self.stoi.get(tok, self.unk) for tok in tokenize(text)]

    def features(self, text: str, ids: list[int] | None = None) -> list[float]:
        if ids is None:
            ids = self.token_ids(text)
        mean = [0.0] * self.embed_dim
        if ids:
            for tok in ids:
                off = tok * self.embed_dim
                for i in range(self.embed_dim):
                    mean[i] += self.embed[off + i]
            scale = 1.0 / len(ids)
            mean = [v * scale for v in mean]
        return mean + char_features(text, self.char_dim)

    def hidden(self, text: str, ids: list[int] | None = None) -> list[float]:
        feat = self.features(text, ids)
        cols = self.embed_dim + self.char_dim
        pre = add(matvec(self.W1, self.hidden_dim, cols, feat), self.b1)
        return [math.tanh(v) for v in pre]

    def nearest(self, text: str) -> tuple[int, float]:
        vec = self.hidden(text)
        denom_h = math.sqrt(dot(vec, vec)) + 1e-8
        best_i = 0
        best_s = -2.0
        h = self.hidden_dim
        for i, y in enumerate(self.proto_y):
            off = i * h
            sim = dot(self.proto[off : off + h], vec) / (self.proto_norm[i] * denom_h)
            if sim > best_s:
                best_s = sim
                best_i = y
        return best_i, best_s

    def answer(self, text: str) -> str:
        arith = try_arith(text)
        if arith is not None:
            return arith
        if not tokenize(text):
            return self.answers[self.oos]
        label, sim = self.nearest(text)
        if sim < self.threshold:
            label = self.oos
        return self.answers[label]

    def pieces(self, text: str) -> list[str]:
        answer = self.answer(text)
        parts = answer.split(" ")
        if not parts:
            return []
        out = [parts[0]]
        for part in parts[1:]:
            out.append(" " + part)
        return out


_DEFAULT: TinyModel | None = None


def default_model() -> TinyModel:
    global _DEFAULT
    if _DEFAULT is None:
        _DEFAULT = TinyModel.load_default()
    return _DEFAULT
