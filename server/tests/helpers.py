from __future__ import annotations

import io

import httpx
import numpy as np
from PIL import Image

from precision_editor.errors import EditError

KEY = "test-key-SECRET-1234567890"


def png(arr, mode=None, **kw) -> bytes:
    b = io.BytesIO()
    Image.fromarray(arr, mode).save(b, "PNG", **kw)
    return b.getvalue()


def photo(w=640, h=480, fmt="PNG") -> bytes:
    yy, xx = np.mgrid[0:h, 0:w]
    a = np.stack([120 + 40 * np.sin(xx / 60), 110 + 30 * np.cos(yy / 50), 100 + xx * 0.05], -1).astype(np.uint8)
    b = io.BytesIO()
    Image.fromarray(a).save(b, fmt)
    return b.getvalue()


def selection(w=640, h=480, box=(200, 150, 400, 300)) -> bytes:
    a = np.zeros((h, w), np.uint8)
    x0, y0, x1, y1 = box
    a[y0:y1, x0:x1] = 255
    return png(a)


class FakeProvider:
    """Adversarial provider. `script` is one behaviour per call; the last one repeats."""

    name = "gemini"

    def __init__(self, *script, uses_reference=False, seed=0):
        self.script, self.calls, self.uses_reference = list(script) or ["good"], [], uses_reference
        self.rng = np.random.default_rng(seed)

    async def test_key(self):
        pass

    async def edit(self, req):
        mode = self.script[min(len(self.calls), len(self.script) - 1)]
        self.calls.append(req)
        if isinstance(mode, Exception):
            raise mode
        t = np.asarray(req.target)
        m = np.asarray(req.mask) >= 128
        good = t.copy()
        inner = m & (np.indices(m.shape).sum(0) % 3 == 0)
        good[inner] = (20, 160, 60)
        h, w = m.shape
        out = {
            "good": lambda: good,
            "invert": lambda: 255 - t,
            "noise": lambda: self.rng.integers(0, 256, t.shape, dtype=np.uint8),
            "shift": lambda: np.roll(good, (3, 7), (0, 1)),
            "unchanged": lambda: t,
            "blank": lambda: np.full_like(t, 128),
            "bright": lambda: np.clip(t.astype(int) + 40, 0, 255).astype(np.uint8),
            "wrong_size": lambda: np.asarray(Image.fromarray(good).resize((int(w * 1.25), h))),
            "half_size": lambda: np.asarray(Image.fromarray(good).resize((w // 2, h // 2))),
        }[mode]()
        return Image.fromarray(out)


def transient() -> EditError:
    return EditError("provider_error", retryable=True)


def mock(handler) -> httpx.MockTransport:
    return httpx.MockTransport(handler)
