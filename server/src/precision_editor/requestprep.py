"""Build the model-side inputs: crop window, model size, target, model mask, reference."""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
from PIL import Image
from scipy import ndimage

from .imaging import Original, to_pil

# Constraints satisfied by BOTH providers:
#   OpenAI: W,H multiples of 16, ratio <= 3:1, 655,360 <= W*H <= 8,294,400
#   Gemini mask edit: base >= 512x512, <= 2K (~4.2 MP), output == base dims
MIN_SHORT = 512
MAX_LONG = 2048
MIN_PIXELS = 655_360
TARGET_PIXELS = 1_048_576
MAX_ASPECT = 2.0
REFERENCE_MAX_PIXELS = 1_500_000


@dataclass
class PreparedRequest:
    crop_box: tuple[int, int, int, int]  # x0, y0, x1, y1 in original pixels
    model_size: tuple[int, int]  # (W, H) sent to / expected from the model
    target: Image.Image  # RGB crop resized to model_size
    model_mask: Image.Image  # L, 255 = edit, model_size, dilated
    selection_model: np.ndarray  # bool, model_size, NOT dilated (for metrics)
    reference: Image.Image  # RGB full image, <= 1.5 MP


def _bbox(sel: np.ndarray) -> tuple[int, int, int, int]:
    ys, xs = np.nonzero(sel)
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def _fit_span(lo: float, hi: float, limit: int) -> tuple[int, int]:
    """Shift [lo, hi) inside [0, limit) keeping its length where possible."""
    length = min(hi - lo, limit)
    lo = max(0.0, min(lo, limit - length))
    return math.floor(lo), math.floor(lo) + round(length)


def crop_window(sel: np.ndarray, pad_frac: float = 0.5, min_pad: int = 48,
                max_aspect: float = MAX_ASPECT, min_side: int = 64) -> tuple[int, int, int, int]:
    h, w = sel.shape
    x0, y0, x1, y1 = _bbox(sel)
    pad = max(min_pad, pad_frac * max(x1 - x0, y1 - y0))
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    cw = max(x1 - x0 + 2 * pad, min_side)
    chh = max(y1 - y0 + 2 * pad, min_side)
    # bound the aspect ratio by growing the short side (more context, never less)
    if cw / chh > max_aspect:
        chh = cw / max_aspect
    elif chh / cw > max_aspect:
        cw = chh / max_aspect
    ax0, ax1 = _fit_span(cx - cw / 2, cx + cw / 2, w)
    ay0, ay1 = _fit_span(cy - chh / 2, cy + chh / 2, h)
    # the window must contain the whole selection bbox
    ax0, ay0 = min(ax0, x0), min(ay0, y0)
    ax1, ay1 = max(ax1, x1), max(ay1, y1)
    return ax0, ay0, ax1, ay1


def _round16(v: float) -> int:
    return max(16, round(v / 16.0) * 16)


def model_size_for(crop_w: int, crop_h: int) -> tuple[int, int]:
    s = math.sqrt(TARGET_PIXELS / (crop_w * crop_h))
    W, H = crop_w * s, crop_h * s
    short = min(W, H)
    if short < MIN_SHORT:
        W, H = W * MIN_SHORT / short, H * MIN_SHORT / short
    long_ = max(W, H)
    if long_ > MAX_LONG:
        W, H = W * MAX_LONG / long_, H * MAX_LONG / long_
    # Very long, thin photos: stretch the short side so both providers accept the size (ratio <= 3:1).
    floor = max(MIN_SHORT, max(W, H) / 2.9)
    W, H = _round16(max(W, floor)), _round16(max(H, floor))
    while W * H < MIN_PIXELS:
        W, H = W + 16, H + 16
    return W, H


def prepare(original: Original, selection: np.ndarray, dilate_frac: float = 0.02) -> PreparedRequest:
    x0, y0, x1, y1 = crop_window(selection)
    cw, ch = x1 - x0, y1 - y0
    W, H = model_size_for(cw, ch)

    rgb = original.rgb_flattened()
    target = to_pil(rgb[y0:y1, x0:x1]).resize((W, H), Image.Resampling.LANCZOS)

    sel_crop = to_pil(selection[y0:y1, x0:x1].astype(np.uint8) * 255)
    sel_model = np.asarray(sel_crop.resize((W, H), Image.Resampling.NEAREST)) >= 128
    if not sel_model.any():  # a few scattered pixels in a big crop can vanish when scaled down
        ys, xs = np.nonzero(selection[y0:y1, x0:x1])
        sel_model = np.zeros((H, W), bool)
        sel_model[ys * H // ch, xs * W // cw] = True
    dilate_px = max(2, round(dilate_frac * max(W, H)))
    model_mask = ndimage.binary_dilation(sel_model, iterations=dilate_px)

    full = to_pil(rgb)
    fw, fh = full.size
    rs = min(1.0, math.sqrt(REFERENCE_MAX_PIXELS / (fw * fh)))
    ref = full.resize((max(1, round(fw * rs)), max(1, round(fh * rs))), Image.Resampling.LANCZOS) if rs < 1 else full.copy()

    return PreparedRequest(
        crop_box=(x0, y0, x1, y1),
        model_size=(W, H),
        target=target,
        model_mask=to_pil(model_mask.astype(np.uint8) * 255),
        selection_model=sel_model,
        reference=ref,
    )


def back_to_crop(model_output: Image.Image, crop_box: tuple[int, int, int, int]) -> np.ndarray:
    x0, y0, x1, y1 = crop_box
    img = model_output.convert("RGB").resize((x1 - x0, y1 - y0), Image.Resampling.LANCZOS)
    return np.asarray(img, dtype=np.uint8)
