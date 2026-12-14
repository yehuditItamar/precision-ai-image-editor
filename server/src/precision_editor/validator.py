"""Decide whether a model output is usable (docs/H section 4, calibrated in poc/REPORT.md C.1).

retry = certainly unusable; warn = show it, but point at the selection edge; ok = show it.
Content quality can't be judged here: that is what the user's before/after view is for.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
from PIL import Image
from scipy import ndimage
from skimage.color import deltaE_cie76, rgb2lab
from skimage.metrics import structural_similarity

# Provisional: 7 photos, 1 reviewer. Re-run poc/editlab/calibrate.py before changing them.
SEAM_WARN_DELTAE = 3.2     # mean colour difference along the selection edge
CHANGED_DELTAE = 5.0       # a pixel counts as changed above this
MIN_CHANGED_PCT = 0.5      # untouched areas measured <= 0.13 %, the smallest real edit 4 %
MAX_ASPECT_ERROR_PCT = 1.0


@dataclass
class Verdict:
    verdict: str  # ok | warn | retry
    reasons: list[str]
    changed_pct: float | None = None
    seam_delta_e: float | None = None


def _smooth_delta_e(a: np.ndarray, b: np.ndarray, sigma: float = 1.5) -> np.ndarray:
    """Per-pixel colour difference after a light blur, so noise and grain don't count."""
    def lab(x):
        return rgb2lab(np.stack([ndimage.gaussian_filter(x[..., i].astype(float), sigma) for i in range(3)], -1) / 255)
    return deltaE_cie76(lab(a), lab(b))


def seam_band(selection: np.ndarray, width: int = 4) -> np.ndarray:
    """Pixels within `width` px of the selection edge, on both sides. Where the selection is cut
    off by the photo border there is no seam, so the border itself doesn't count as an edge."""
    if selection.all() or not selection.any():
        return np.zeros_like(selection)
    pad = np.pad(selection, 1, mode="edge")
    inside = ndimage.distance_transform_edt(pad)[1:-1, 1:-1]
    outside = ndimage.distance_transform_edt(~pad)[1:-1, 1:-1]
    return np.where(selection, inside, outside) <= width


def _similarity(a: np.ndarray, b: np.ndarray) -> float:
    def grey(x):
        return (x @ np.array([0.299, 0.587, 0.114])).astype(np.float64)
    return float(structural_similarity(grey(a), grey(b), data_range=255))


def evaluate(target: Image.Image, output: Image.Image, selection: np.ndarray,
             reference: Image.Image | None) -> Verdict:
    """All inputs at model scale except `output`, which may have come back at another size."""
    W, H = target.size
    ow, oh = output.size
    if abs((ow / oh) / (W / H) - 1) * 100 > MAX_ASPECT_ERROR_PCT:
        return Verdict("retry", ["wrong_shape"])
    t = np.asarray(target.convert("RGB"))
    o = np.asarray(output.convert("RGB").resize((W, H), Image.Resampling.LANCZOS))
    if o.reshape(-1, 3).std(axis=0).max() < 2.0 <= t.reshape(-1, 3).std(axis=0).max():
        return Verdict("retry", ["blank_output"])
    if reference is not None:
        r = np.asarray(reference.convert("RGB").resize((W, H), Image.Resampling.LANCZOS))
        # Only meaningful when the crop and the full photo actually differ.
        if _similarity(t, r) < 0.9 and _similarity(o, r) > _similarity(o, t):
            return Verdict("retry", ["wrong_image"])

    diff = _smooth_delta_e(t, o)
    interior = ndimage.binary_erosion(selection, iterations=3)
    if not interior.any():
        interior = selection
    changed = round(100 * float((diff[interior] > CHANGED_DELTAE).mean()), 2)
    band = seam_band(selection)
    seam = round(float(diff[band].mean()), 2) if band.any() else None
    if changed < MIN_CHANGED_PCT:
        return Verdict("retry", ["no_visible_change"], changed, seam)
    if seam is not None and seam > SEAM_WARN_DELTAE:
        return Verdict("warn", ["visible_edge"], changed, seam)
    return Verdict("ok", [], changed, seam)
