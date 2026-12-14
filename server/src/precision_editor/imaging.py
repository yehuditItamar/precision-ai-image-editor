"""Decode/normalise inputs, compositing, and PNG output.

v1 format scope: JPEG and 8-bit PNG in, PNG out. The "original" is the decoded,
EXIF-orientation-applied raster; every guarantee is defined against it.
"""

from __future__ import annotations

import io
from dataclasses import dataclass

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError
from scipy import ndimage

from .errors import EditError

MAX_PIXELS = 40_000_000
Image.MAX_IMAGE_PIXELS = MAX_PIXELS * 2  # Pillow raises above 2x; we check MAX_PIXELS ourselves
NEUTRAL_GREY = 128


@dataclass
class Original:
    pixels: np.ndarray  # uint8, H x W x 3 (RGB) or H x W x 4 (RGBA)
    icc_profile: bytes | None

    @property
    def has_alpha(self) -> bool:
        return self.pixels.shape[2] == 4

    @property
    def size(self) -> tuple[int, int]:  # (W, H)
        return self.pixels.shape[1], self.pixels.shape[0]

    def rgb_flattened(self) -> np.ndarray:
        """RGB for the model: alpha composited onto neutral grey (model input only)."""
        if not self.has_alpha:
            return self.pixels
        rgb = self.pixels[..., :3].astype(np.float32)
        a = self.pixels[..., 3:4].astype(np.float32) / 255.0
        flat = rgb * a + NEUTRAL_GREY * (1.0 - a)
        return np.clip(np.rint(flat), 0, 255).astype(np.uint8)


def _png_bit_depth(data: bytes) -> int:
    # IHDR is the first chunk: 8-byte signature, 4 len, 4 type, then W(4) H(4) depth(1)
    return data[24]


def load_original(data: bytes) -> Original:
    try:
        im = Image.open(io.BytesIO(data))  # reads the header only
    except Image.DecompressionBombError:
        raise EditError("too_large") from None
    except (UnidentifiedImageError, OSError, ValueError, SyntaxError):
        raise EditError("unsupported_format") from None
    # MPO = a normal camera JPEG with extra embedded previews; frame 0 is the photo browsers show.
    if im.format not in ("JPEG", "MPO", "PNG"):
        raise EditError("unsupported_format")
    if im.format == "PNG" and _png_bit_depth(data) == 16:
        raise EditError("unsupported_format", "16-bit PNG is not supported yet. Please use an 8-bit PNG or a JPEG.")
    if im.mode in ("CMYK", "I", "I;16", "I;16B", "F"):
        raise EditError("unsupported_format", "This colour format is not supported. Please use an RGB photo.")
    if im.format != "MPO" and getattr(im, "n_frames", 1) > 1:
        raise EditError("unsupported_format", "Animated images are not supported.")
    if im.width * im.height > MAX_PIXELS:  # checked before any pixel is decoded
        raise EditError("too_large")
    try:
        im.load()
    except Exception:  # noqa: BLE001 - truncated or corrupt pixel data
        raise EditError("unsupported_format", "This photo file seems to be damaged.") from None

    icc = im.info.get("icc_profile")
    im = ImageOps.exif_transpose(im)  # orientation applied; this raster IS the original

    if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
        im = im.convert("RGBA")
    else:
        im = im.convert("RGB")  # L, 1, P, RGB -> RGB with identical values
    return Original(pixels=np.asarray(im, dtype=np.uint8).copy(), icc_profile=icc)


def load_selection(data: bytes, size: tuple[int, int]) -> np.ndarray:
    """Selection PNG (white = selected) -> bool H x W. Threshold at 128."""
    try:
        im = Image.open(io.BytesIO(data))
        if im.format != "PNG":
            raise EditError("invalid_input", "The selection must be a PNG.")
        if im.size != size:  # before decoding, so a huge selection can't be used to exhaust memory
            raise EditError("invalid_input", "The selection does not match the photo's size.")
        if im.mode in ("RGBA", "LA"):
            # Accept either a white-on-black opaque mask or an alpha mask.
            arr = np.asarray(im.convert("RGBA"))
            sel = (arr[..., 3] >= 128) & (arr[..., :3].max(axis=2) >= 128)
        else:
            sel = np.asarray(im.convert("L")) >= 128
    except EditError:
        raise
    except Exception:  # noqa: BLE001
        raise EditError("invalid_input", "The selection could not be read.") from None
    if not sel.any():
        raise EditError("selection_empty")
    return sel


def png_bytes(img: Image.Image, icc: bytes | None = None, level: int = 3) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format="PNG", compress_level=level, **({"icc_profile": icc} if icc else {}))
    return buf.getvalue()


def to_pil(arr: np.ndarray) -> Image.Image:
    if arr.ndim == 2:
        return Image.fromarray(arr.astype(np.uint8), "L")
    return Image.fromarray(arr, "RGBA" if arr.shape[2] == 4 else "RGB")


# --------------------------------------------------------------------------- compositing


class InvariantViolation(AssertionError):
    pass


FEATHER_FRAC, FEATHER_MIN, FEATHER_MAX = 0.006, 1.5, 8.0
# 2%/24 px left a visible rim of the old colour inside narrow selections (PoC A.2).


def feather_width(crop_w: int, crop_h: int, selection_crop: np.ndarray) -> float:
    base = float(np.clip(FEATHER_FRAC * max(crop_w, crop_h), FEATHER_MIN, FEATHER_MAX))
    inner = ndimage.distance_transform_edt(selection_crop)
    max_inner = float(inner.max()) if inner.size else 0.0
    # thin selections: never let the ramp eat the whole stroke
    return max(1.0, min(base, max_inner / 2.0))


def composite(
    original: Original,
    selection: np.ndarray,
    generated_crop_rgb: np.ndarray,
    crop_box: tuple[int, int, int, int],
) -> np.ndarray:
    """Insert generated RGB into the original inside `selection` only.

    crop_box = (x0, y0, x1, y1) in original pixels; generated_crop_rgb must be exactly
    (y1-y0, x1-x0, 3). Inward-only feather; alpha channel always kept from the original.
    """
    x0, y0, x1, y1 = crop_box
    ch, cw = y1 - y0, x1 - x0
    if generated_crop_rgb.shape != (ch, cw, 3):
        raise ValueError(f"generated crop {generated_crop_rgb.shape} != {(ch, cw, 3)}")

    orig = original.pixels
    sel_crop = selection[y0:y1, x0:x1]
    # Distance to the nearest NON-selected pixel. The selection only reaches the crop edge where
    # that edge is the photo's own border. There is nothing to blend into there, so the border
    # doesn't count as "outside" (otherwise a rim of old pixels survives along the photo edge).
    if sel_crop.all():
        alpha = np.ones((ch, cw, 1), dtype=np.float32)
    else:
        dist = ndimage.distance_transform_edt(np.pad(sel_crop, 1, mode="edge"))[1:-1, 1:-1]
        fw = feather_width(cw, ch, sel_crop)
        alpha = np.clip(dist / fw, 0.0, 1.0).astype(np.float32)[..., None]  # 0 outside selection

    region = orig[y0:y1, x0:x1, :3].astype(np.float32)
    blended = alpha * generated_crop_rgb.astype(np.float32) + (1.0 - alpha) * region
    blended = np.clip(np.rint(blended), 0, 255).astype(np.uint8)

    out = orig.copy()
    out[y0:y1, x0:x1, :3] = blended
    out[~selection] = orig[~selection]  # explicit hard copy (all channels incl. alpha)
    if original.has_alpha:
        out[..., 3] = orig[..., 3]  # MVP policy: alpha never changes
    assert_invariant(orig, out, selection)
    return out


def assert_invariant(orig: np.ndarray, out: np.ndarray, selection: np.ndarray) -> None:
    if orig.shape != out.shape or orig.dtype != out.dtype:
        raise InvariantViolation(f"shape/dtype changed: {orig.shape}/{orig.dtype} -> {out.shape}/{out.dtype}")
    outside = ~selection
    if not np.array_equal(orig[outside], out[outside]):
        n = int(np.any(orig[outside] != out[outside], axis=-1).sum())
        raise InvariantViolation(f"{n} pixels outside the selection changed")
    if orig.shape[2] == 4 and not np.array_equal(orig[..., 3], out[..., 3]):
        raise InvariantViolation("alpha channel changed")
