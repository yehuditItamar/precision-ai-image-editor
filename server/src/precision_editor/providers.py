"""Provider adapters. One logical request, two wire formats:

* Gemini: parts = target (BASE_IMAGE), mask (MASK), reference?, text. White = edit.
* OpenAI: image[] = target, reference?; the mask applies to the first image, transparent = edit.

A client is created per call with the user's key and dropped afterwards. The key only ever
travels in a request header and is stripped from anything that could end up in an error.
"""

from __future__ import annotations

import asyncio
import base64
import io
import os
from dataclasses import dataclass

import httpx
import numpy as np
from PIL import Image

from .errors import EditError
from .imaging import png_bytes

CALL_DEADLINE_S = 120.0  # the whole call: socket timeouts alone once let a call hang for 20 minutes
KEY_TEST_DEADLINE_S = 15.0
GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta"
OPENAI_BASE = "https://api.openai.com/v1"


@dataclass
class ProviderRequest:
    target: Image.Image
    mask: Image.Image  # L, 255 = edit, same size as target
    prompt: str
    reference: Image.Image | None = None


def check_key_format(key: str | None) -> str:
    key = (key or "").strip()
    if not (8 <= len(key) <= 512) or not key.isascii() or not key.isprintable() or " " in key:
        raise EditError("invalid_key")
    return key


def map_http_error(provider: str, status: int, text: str) -> EditError:
    """Provider error -> our code. The provider's text is never passed on to the user."""
    t = text.lower()
    if status in (401, 403) or "api_key_invalid" in t or "api key not valid" in t:
        return EditError("invalid_key")
    if status == 402 or (status == 429 and (
            "limit: 0" in t or "insufficient_quota" in t or "credit" in t or "billing_hard_limit" in t)):
        return EditError("no_billing")
    if status == 429:
        return EditError("quota_exceeded")
    if status == 400 and ("moderation" in t or "safety" in t or "content_policy" in t):
        return EditError("provider_refused")
    if status == 408 or status >= 500:
        return EditError("provider_error", retryable=True)
    return EditError("provider_error")


class HttpProvider:
    name = ""
    prompt_family = ""  # which prompt template to use; defaults to the name
    uses_reference = False

    def __init__(self, key: str, transport: httpx.AsyncBaseTransport | None = None):
        self._key = check_key_format(key)
        self._transport = transport  # tests only

    async def _send(self, method: str, url: str, deadline: float, **kw) -> httpx.Response:
        async def go():
            async with httpx.AsyncClient(timeout=deadline, transport=self._transport) as c:
                return await c.request(method, url, headers=self._headers(), **kw)
        try:
            r = await asyncio.wait_for(go(), deadline)
        except (TimeoutError, httpx.TimeoutException):
            raise EditError("provider_timeout", retryable=True) from None
        except httpx.HTTPError:
            raise EditError("provider_error", retryable=True) from None  # no cause: it may quote headers
        if r.status_code != 200:
            raise map_http_error(self.name, r.status_code, r.text[:4000])
        return r

    def _headers(self) -> dict:
        raise NotImplementedError

    @staticmethod
    def _decode(b64: str) -> Image.Image:
        try:
            im = Image.open(io.BytesIO(base64.b64decode(b64)))
            return im.convert("RGB")
        except Exception:  # noqa: BLE001 - corrupt or non-image payload
            raise EditError("provider_error", retryable=True) from None

    async def edit(self, req: ProviderRequest) -> Image.Image:
        raise NotImplementedError

    async def test_key(self) -> None:
        raise NotImplementedError


class GeminiProvider(HttpProvider):
    name = "gemini"
    uses_reference = False  # PoC A: no benefit in 7 of 7 cases, and less of the photo leaves the device
    REFUSALS = frozenset({"SAFETY", "IMAGE_SAFETY", "PROHIBITED_CONTENT", "IMAGE_PROHIBITED_CONTENT", "BLOCKLIST",
                          "RECITATION", "IMAGE_RECITATION", "SPII"})

    def __init__(self, key, transport=None):
        super().__init__(key, transport)
        self.model = os.environ.get("GEMINI_IMAGE_MODEL", "gemini-nano-banana-3")

    def _headers(self):
        return {"x-goog-api-key": self._key}

    @staticmethod
    def _part(img: Image.Image, kind: str | None) -> dict:
        part: dict = {"inlineData": {"mimeType": "image/png", "data": base64.b64encode(png_bytes(img)).decode()}}
        if kind:
            part["imageMetadata"] = {"referenceType": kind}
        return part

    def body(self, req: ProviderRequest) -> dict:
        parts = [self._part(req.target, "BASE_IMAGE"), self._part(req.mask.convert("L"), "MASK")]
        if req.reference is not None:
            parts.append(self._part(req.reference, None))
        parts.append({"text": req.prompt})
        return {"contents": [{"role": "user", "parts": parts}],
                "generationConfig": {"responseModalities": ["TEXT", "IMAGE"]}}

    async def edit(self, req):
        r = await self._send("POST", f"{GEMINI_BASE}/models/{self.model}:generateContent", CALL_DEADLINE_S,
                             json=self.body(req))
        js = self._json(r)
        cand = (js.get("candidates") or [{}])[0]
        for part in (cand.get("content") or {}).get("parts") or []:
            data = (part.get("inlineData") or {}).get("data")
            if data and not part.get("thought"):
                return self._decode(data)
        if (js.get("promptFeedback") or {}).get("blockReason") or cand.get("finishReason") in self.REFUSALS:
            raise EditError("provider_refused")
        raise EditError("provider_error", retryable=True)  # answered without an image

    async def test_key(self):
        await self._send("GET", f"{GEMINI_BASE}/models/{self.model}", KEY_TEST_DEADLINE_S)

    @staticmethod
    def _json(r: httpx.Response) -> dict:
        try:
            js = r.json()
        except ValueError:
            js = None
        if not isinstance(js, dict):
            raise EditError("provider_error", retryable=True)
        return js


class OpenAIProvider(HttpProvider):
    name = "openai"
    uses_reference = True  # PoC A: 5/7 acceptable with the full photo, 2/7 without

    def __init__(self, key, transport=None):
        super().__init__(key, transport)
        self.model = os.environ.get("OPENAI_IMAGE_MODEL", "gpt-image-2")
        self.quality = os.environ.get("OPENAI_IMAGE_QUALITY", "medium")

    def _headers(self):
        return {"Authorization": f"Bearer {self._key}"}

    @staticmethod
    def mask_png(mask: Image.Image) -> bytes:
        edit = np.asarray(mask.convert("L")) >= 128
        rgba = np.zeros((*edit.shape, 4), np.uint8)
        rgba[..., 3] = np.where(edit, 0, 255)  # transparent = edit
        return png_bytes(Image.fromarray(rgba, "RGBA"))

    async def edit(self, req):
        files = [("image[]", ("target.png", png_bytes(req.target), "image/png"))]
        if req.reference is not None:
            files.append(("image[]", ("reference.png", png_bytes(req.reference), "image/png")))
        files.append(("mask", ("mask.png", self.mask_png(req.mask), "image/png")))
        W, H = req.target.size
        data = {"model": self.model, "prompt": req.prompt, "size": f"{W}x{H}", "quality": self.quality, "n": "1"}
        r = await self._send("POST", f"{OPENAI_BASE}/images/edits", CALL_DEADLINE_S, files=files, data=data)
        try:
            b64 = r.json()["data"][0]["b64_json"]
        except (ValueError, KeyError, IndexError, TypeError):
            raise EditError("provider_error", retryable=True) from None
        return self._decode(b64)

    async def test_key(self):
        await self._send("GET", f"{OPENAI_BASE}/models/{self.model}", KEY_TEST_DEADLINE_S)


class DemoProvider(HttpProvider):
    """Offline stand-in for trying the app and for browser tests: tints the selected area.
    Only available when the server runs with EDITOR_DEMO_PROVIDER=1. Costs nothing."""

    name = "demo"
    prompt_family = "gemini"

    def _headers(self):
        return {}

    async def edit(self, req):
        await asyncio.sleep(float(os.environ.get("EDITOR_DEMO_DELAY_S", "2")))
        t = np.asarray(req.target.convert("RGB")).astype(np.float32)
        m = (np.asarray(req.mask.convert("L")) >= 128)[..., None]
        tint = t * 0.45 + np.array([40, 170, 90], np.float32) * 0.55
        return Image.fromarray(np.where(m, tint, t).clip(0, 255).astype(np.uint8))

    async def test_key(self):
        pass


PROVIDERS: dict[str, type[HttpProvider]] = {"gemini": GeminiProvider, "openai": OpenAIProvider}


def make_provider(name: str, key: str | None) -> HttpProvider:
    if name == "demo" and os.environ.get("EDITOR_DEMO_PROVIDER") == "1":
        return DemoProvider(key)
    if name not in PROVIDERS:
        raise EditError("invalid_input", "Choose Gemini or OpenAI.")
    return PROVIDERS[name](key)
