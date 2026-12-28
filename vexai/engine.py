from __future__ import annotations

import json
import threading
from collections import OrderedDict

from vexai.protocol import LOCAL_PROVIDERS, approx_tokens, billing_name, chunk, completion, new_id, usage_block
from vexai.providers import ProviderError, default_providers

_CACHE_NOTE_PROVIDERS = {"echo"}


class EngineError(Exception):
    def __init__(self, message: str, status: int, code: str):
        super().__init__(message)
        self.status = status
        self.code = code


class ResponseCache:
    """Exact-match cache. Repeat prompts skip the provider entirely."""

    def __init__(self, size: int):
        self.size = size
        self.hits = 0
        self.misses = 0
        self._data: OrderedDict = OrderedDict()
        self._lock = threading.Lock()

    def get(self, key):
        with self._lock:
            if self.size <= 0:
                return None
            item = self._data.get(key)
            if item is None:
                self.misses += 1
                return None
            self._data.move_to_end(key)
            self.hits += 1
            return {"provider": item["provider"], "pieces": list(item["pieces"])}

    def put(self, key, provider: str, pieces: list[str]) -> None:
        with self._lock:
            if self.size <= 0:
                return
            self._data[key] = {"provider": provider, "pieces": list(pieces)}
            self._data.move_to_end(key)
            while len(self._data) > self.size:
                self._data.popitem(last=False)


class Engine:
    def __init__(self, config: dict, providers: dict | None = None):
        self.config = config
        self.providers = providers if providers is not None else default_providers()
        raw_slots = config.get("max_concurrent", 64)
        try:
            slots = int(raw_slots)
        except (TypeError, ValueError):
            slots = 64
        self._unlimited = slots <= 0
        self._slots = None if self._unlimited else threading.BoundedSemaphore(slots)
        self._lock = threading.Lock()
        self.inflight = 0
        self.completed = 0
        self.errors = 0
        self.tokens_out = 0
        self.local_tokens = 0
        self.upstream_tokens = 0
        self.rejected_busy = 0
        try:
            cache_size = int(config.get("cache_size", 1024))
        except (TypeError, ValueError):
            cache_size = 1024
        self.cache = ResponseCache(max(cache_size, 0))

    def stats(self) -> dict:
        with self._lock:
            return {
                "object": "vexai.stats",
                "inflight": self.inflight,
                "completed": self.completed,
                "errors": self.errors,
                "tokens_out": self.tokens_out,
                "local_tokens": self.local_tokens,
                "upstream_tokens": self.upstream_tokens,
                "billed_tokens": 0,
                "rejected_busy": self.rejected_busy,
                "cache_hits": self.cache.hits,
                "cache_misses": self.cache.misses,
                "token_policy": "local-unmetered",
            }

    def limits(self) -> dict:
        return {
            "object": "vexai.limits",
            "policy": "local-unmetered",
            "token_cap": None,
            "daily_cap": None,
            "credit_balance": None,
            "vexai_fee_tokens": 0,
            "local_billed_tokens": 0,
            "local_providers": ["echo", "ollama", "tiny"],
            "hosted_providers": ["openai"],
            "max_concurrent": 0 if self._unlimited else int(self.config.get("max_concurrent", 64)),
            "unlimited_concurrency": self._unlimited,
            "cache_size": self.cache.size,
            "max_tokens_limit": self._token_ceiling(),
            "note": (
                "Local providers (echo, ollama, tiny) are unmetered. vexAI has no token "
                "balance, no credit pack, and no per-token fee. Throughput is your "
                "hardware. A hosted upstream still bills on that provider's own key. "
                "This server does not grant unpaid access to someone else's API."
            ),
        }

    def models(self) -> dict:
        data = []
        for name, spec in self.config["models"].items():
            provider = spec.get("provider")
            data.append(
                {
                    "id": name,
                    "object": "model",
                    "owned_by": "vexlore",
                    "provider": provider,
                    "billing": billing_name(provider if isinstance(provider, str) else None),
                }
            )
        return {"object": "list", "data": data}

    def complete(self, body: dict) -> dict:
        model, messages, max_tokens, options = self._parse(body)
        meta: dict = {}
        parts = list(self._iter_pieces(model, messages, max_tokens, options, meta))
        text = "".join(parts)
        usage = self._usage(messages, text, meta)
        return completion(new_id(), model, text, usage)

    def stream_chunks(self, body: dict):
        model, messages, max_tokens, options = self._parse(body)
        meta: dict = {}
        iterator = self._iter_pieces(model, messages, max_tokens, options, meta)
        try:
            first = next(iterator)
        except StopIteration:
            first = None
        cid = new_id()
        yield chunk(cid, model, role="assistant")
        count_text = []
        if first is not None:
            count_text.append(first)
            yield chunk(cid, model, content=first)
            for piece in iterator:
                count_text.append(piece)
                yield chunk(cid, model, content=piece)
        text = "".join(count_text)
        yield chunk(cid, model, finish="stop", usage=self._usage(messages, text, meta))

    def _usage(self, messages, text: str, meta: dict) -> dict:
        prompt = sum(approx_tokens(m["content"]) for m in messages)
        completion_tokens = approx_tokens(text)
        return usage_block(prompt, completion_tokens, billing_name(meta.get("provider")))

    def _parse(self, body: dict):
        if not isinstance(body, dict):
            raise EngineError("body must be a JSON object", 400, "invalid_request_error")
        if "n" in body and body["n"] not in (None, 1):
            raise EngineError("only n=1 is supported", 400, "invalid_request_error")
        model = body.get("model") or self.config["default_model"]
        if not isinstance(model, str) or model not in self.config["models"]:
            raise EngineError(f"model not found: {model}", 404, "model_not_found")
        messages = body.get("messages")
        if not isinstance(messages, list) or not messages:
            raise EngineError("messages is required", 400, "invalid_request_error")
        if len(messages) > 128:
            raise EngineError("too many messages", 400, "invalid_request_error")
        clean = []
        for message in messages:
            if not isinstance(message, dict):
                raise EngineError("each message must be an object", 400, "invalid_request_error")
            role = message.get("role")
            if role not in {"system", "user", "assistant", "tool"}:
                raise EngineError(f"invalid role: {role}", 400, "invalid_request_error")
            content = self._content(message.get("content"))
            if len(content) > 100_000:
                raise EngineError("message content is too large", 400, "invalid_request_error")
            clean.append({"role": role, "content": content})
        max_tokens = self._max_tokens(body, self.config["models"][model])
        options: dict = {}
        if "temperature" in body and body["temperature"] is not None:
            temp = body["temperature"]
            if isinstance(temp, bool) or not isinstance(temp, (int, float)):
                raise EngineError("temperature must be a number", 400, "invalid_request_error")
            options["temperature"] = float(temp)
        if body.get("stop") is not None:
            stop = body["stop"]
            if isinstance(stop, str):
                options["stop"] = [stop]
            elif isinstance(stop, list) and all(isinstance(item, str) and item for item in stop):
                options["stop"] = list(stop)
            else:
                raise EngineError("stop must be a string or a list of strings", 400, "invalid_request_error")
        return model, clean, max_tokens, options

    def _content(self, content) -> str:
        if isinstance(content, str):
            return content
        if isinstance(content, list):
            bits = []
            for part in content:
                if isinstance(part, str):
                    bits.append(part)
                    continue
                if not isinstance(part, dict):
                    raise EngineError("unsupported content part", 400, "invalid_request_error")
                kind = part.get("type", "text")
                if kind == "text":
                    bits.append(str(part.get("text") or ""))
                    continue
                if kind == "image_url":
                    raise EngineError("image inputs are not supported", 400, "invalid_request_error")
                raise EngineError("unsupported content part", 400, "invalid_request_error")
            return "".join(bits)
        raise EngineError("content must be a string", 400, "invalid_request_error")

    def _token_ceiling(self) -> int:
        raw = self.config.get("max_tokens_limit", 131072)
        try:
            ceiling = int(raw)
        except (TypeError, ValueError):
            return 131072
        if ceiling < 1:
            return 131072
        return ceiling

    def _max_tokens(self, body: dict, spec: dict) -> int:
        if "max_tokens" in body and body["max_tokens"] is not None:
            value = body["max_tokens"]
        elif spec.get("max_tokens") is not None:
            value = spec["max_tokens"]
        else:
            value = 512
        if isinstance(value, bool) or not isinstance(value, int):
            raise EngineError("max_tokens must be an integer", 400, "invalid_request_error")
        ceiling = self._token_ceiling()
        if value < 0 or value > ceiling:
            raise EngineError("max_tokens is out of range", 400, "invalid_request_error")
        return value

    def _cacheable(self, model: str, options: dict) -> bool:
        if self.cache.size <= 0:
            return False
        spec = self.config["models"][model]
        if spec.get("cache") is False:
            return False
        provider = spec.get("provider")
        if provider not in _CACHE_NOTE_PROVIDERS and not spec.get("cache"):
            return False
        temp = options.get("temperature")
        if temp not in (None, 0, 0.0):
            return False
        return True

    def _cache_key(self, model: str, messages, max_tokens: int, options: dict):
        return (
            model,
            max_tokens,
            tuple(options.get("stop") or ()),
            json.dumps(messages, separators=(",", ":")),
        )

    def _iter_pieces(self, model: str, messages, max_tokens: int, options: dict, meta: dict):
        key = None
        if self._cacheable(model, options):
            key = self._cache_key(model, messages, max_tokens, options)
            hit = self.cache.get(key)
            if hit is not None:
                meta["provider"] = hit["provider"]
                meta["cache"] = "hit"
                count = 0
                for piece in hit["pieces"]:
                    if count >= max_tokens:
                        break
                    count += 1
                    yield piece
                self._record_cache_hit(count, meta.get("provider"))
                return
        yield from self._generate(model, messages, max_tokens, options, meta)
        if key and meta.get("done") and not meta.get("fallback"):
            self.cache.put(key, meta.get("provider") or "", meta.get("pieces") or [])

    def _record_cache_hit(self, count: int, provider: str | None) -> None:
        with self._lock:
            self.completed += 1
            self.tokens_out += count
            if provider in LOCAL_PROVIDERS or not provider:
                self.local_tokens += count
            else:
                self.upstream_tokens += count

    def _acquire(self) -> bool:
        if self._unlimited:
            return True
        return bool(self._slots.acquire(timeout=0.01))

    def _release(self) -> None:
        if self._unlimited or self._slots is None:
            return
        self._slots.release()

    def _generate(self, model: str, messages, max_tokens: int, options: dict, meta: dict):
        if not self._acquire():
            with self._lock:
                self.rejected_busy += 1
            raise EngineError("runtime is saturated", 429, "rate_limit_error")
        count = 0
        success = False
        collected: list[str] = []
        try:
            with self._lock:
                self.inflight += 1
            source = self._route(model, messages, max_tokens, options, set(), meta)
            try:
                for piece in source:
                    if count >= max_tokens:
                        break
                    count += 1
                    collected.append(piece)
                    yield piece
                success = True
                meta["done"] = True
                meta["pieces"] = collected
            except ProviderError as exc:
                raise EngineError(str(exc), 503, "upstream_error") from exc
            finally:
                source.close()
        finally:
            with self._lock:
                self.inflight -= 1
                self.tokens_out += count
                provider = meta.get("provider")
                if provider in LOCAL_PROVIDERS or not provider:
                    self.local_tokens += count
                else:
                    self.upstream_tokens += count
                if success:
                    self.completed += 1
                else:
                    self.errors += 1
            self._release()

    def _route(self, model, messages, max_tokens, options, seen: set, meta: dict):
        if model in seen:
            raise ProviderError("fallback cycle")
        seen.add(model)
        spec = self.config["models"][model]
        provider = self.providers.get(spec.get("provider"))
        started = False
        try:
            if provider is None:
                raise ProviderError(f"unknown provider: {spec.get('provider')}")
            meta["provider"] = spec.get("provider") or provider.name
            for piece in provider.stream(messages, spec, max_tokens, options):
                started = True
                if not isinstance(piece, str):
                    raise ProviderError("provider yielded a non-string")
                yield piece
            return
        except ProviderError:
            if started:
                raise
            meta.pop("provider", None)
        for fallback in spec.get("fallbacks") or []:
            if fallback not in self.config["models"]:
                continue
            meta["fallback"] = True
            yielded = False
            try:
                for piece in self._route(fallback, messages, max_tokens, options, seen, meta):
                    yielded = True
                    yield piece
                return
            except ProviderError:
                if yielded:
                    raise
                continue
        raise ProviderError(f"all providers failed for {model}")
