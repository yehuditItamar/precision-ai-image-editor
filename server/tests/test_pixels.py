"""The core promise: nothing outside the selection changes, whatever the AI returns."""

import asyncio
import io
import os

import numpy as np
import pytest
from helpers import FakeProvider, photo, png, selection
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st
from PIL import Image, ImageCms, ImageOps

from precision_editor import imaging, requestprep
from precision_editor.errors import EditError
from precision_editor.pipeline import run_edit
from precision_editor.providers import ProviderRequest

N = int(os.environ.get("PIXEL_EXAMPLES", "100"))
SRGB = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
MODES = ["good", "invert", "noise", "shift", "unchanged", "blank", "bright", "wrong_size", "half_size"]


@settings(max_examples=N, deadline=None, suppress_health_check=list(HealthCheck))
@given(st.integers(1, 320), st.integers(1, 320), st.sampled_from(["RGB", "RGBA", "L", "LA", "JPEG"]),
       st.sampled_from(["rect", "dots", "full", "border"]), st.sampled_from(MODES), st.integers(0, 2**31 - 1))
def test_outside_selection_is_identical(w, h, kind, shape, mode, seed):
    rng = np.random.default_rng(seed)
    px = rng.integers(0, 256, (h, w, 4), dtype=np.uint8)
    if kind == "JPEG":
        b = io.BytesIO()
        Image.fromarray(px[..., :3]).save(b, "JPEG", icc_profile=SRGB)
        data = b.getvalue()
    else:
        data = png({"RGB": px[..., :3], "RGBA": px, "L": px[..., 0], "LA": px[..., [0, 3]]}[kind], kind, icc_profile=SRGB)
    sel = np.zeros((h, w), bool)
    x0, y0 = int(rng.integers(0, w)), int(rng.integers(0, h))
    if shape == "dots":
        sel[rng.integers(0, h, 4), rng.integers(0, w, 4)] = True
    elif shape == "full":
        sel[:] = True
    else:
        sel[(0 if shape == "border" else y0): y0 + 1 + h // 3, (0 if shape == "border" else x0): x0 + 1 + w // 3] = True

    orig = imaging.load_original(data)
    prep = requestprep.prepare(orig, sel)
    assert prep.selection_model.any()
    out = asyncio.run(FakeProvider(mode, seed=seed).edit(ProviderRequest(prep.target, prep.model_mask, "x")))
    final = imaging.composite(orig, sel, requestprep.back_to_crop(out, prep.crop_box), prep.crop_box)
    back = Image.open(io.BytesIO(imaging.png_bytes(imaging.to_pil(final), orig.icc_profile)))

    got = np.asarray(back)
    assert back.size == orig.size and back.info.get("icc_profile") == SRGB
    assert np.array_equal(got[~sel], orig.pixels[~sel])
    if orig.has_alpha:
        assert np.array_equal(got[..., 3], orig.pixels[..., 3])


def test_full_pipeline_result_is_identical_outside():
    img, sel = photo(fmt="JPEG"), selection()
    r = asyncio.run(run_edit(img, sel, "make it green", FakeProvider("good")))
    before = imaging.load_original(img).pixels
    after = np.asarray(Image.open(io.BytesIO(r.png)))
    m = np.asarray(Image.open(io.BytesIO(sel))) >= 128
    assert np.array_equal(after[~m], before[~m]) and (after[m] != before[m]).any()


def test_violation_is_caught():
    a = np.zeros((4, 4, 3), np.uint8)
    b = a.copy()
    b[0, 0] = 1
    with pytest.raises(imaging.InvariantViolation):
        imaging.assert_invariant(a, b, np.zeros((4, 4), bool))


def test_edit_reaches_photo_border():
    orig = imaging.load_original(png(np.zeros((300, 400, 3), np.uint8)))
    sel = np.zeros((300, 400), bool)
    sel[100:200, :120] = True
    out = imaging.composite(orig, sel, np.full((300, 400, 3), 200, np.uint8), (0, 0, 400, 300))
    assert (out[150, 0] == 200).all() and not out[~sel].any()


def test_exif_orientations():
    raw = np.random.default_rng(1).integers(0, 256, (40, 64, 3), dtype=np.uint8)
    for o in range(1, 9):
        e = Image.Exif()
        e[0x0112] = o
        data = png(raw, exif=e)
        want = np.asarray(ImageOps.exif_transpose(Image.open(io.BytesIO(data))))
        assert np.array_equal(imaging.load_original(data).pixels, want), o


@pytest.mark.parametrize("w,h", [(100, 80), (6000, 10), (12, 5000), (5000, 2600), (1, 1)])
def test_model_size_accepted_by_both_providers(w, h):
    W, H = requestprep.model_size_for(w, h)
    assert W % 16 == H % 16 == 0 and 512 <= min(W, H) and max(W, H) <= 2048
    assert 655_360 <= W * H <= 8_294_400 and max(W, H) / min(W, H) <= 3


def test_input_rejections():
    def code(fn, *a):
        with pytest.raises(EditError) as e:
            fn(*a)
        return e.value.code
    webp, cmyk, big = io.BytesIO(), io.BytesIO(), io.BytesIO()
    Image.new("RGB", (9, 9)).save(webp, "WEBP")
    Image.new("CMYK", (9, 9)).save(cmyk, "JPEG")
    Image.new("1", (7000, 6000)).save(big, "PNG")
    assert code(imaging.load_original, webp.getvalue()) == "unsupported_format"
    assert code(imaging.load_original, cmyk.getvalue()) == "unsupported_format"
    assert code(imaging.load_original, png(np.zeros((9, 9), np.uint16))) == "unsupported_format"
    assert code(imaging.load_original, b"not an image") == "unsupported_format"
    noise = png(np.random.default_rng(0).integers(0, 256, (99, 99, 3), dtype=np.uint8))
    assert code(imaging.load_original, noise[: len(noise) // 2]) == "unsupported_format"  # truncated
    assert code(imaging.load_original, big.getvalue()) == "too_large"
    assert code(imaging.load_selection, png(np.full((9, 9), 127, np.uint8)), (9, 9)) == "selection_empty"
    assert code(imaging.load_selection, selection(), (9, 9)) == "invalid_input"
    assert imaging.load_selection(png(np.full((9, 9), 128, np.uint8)), (9, 9)).all()


def test_camera_mpo_uses_the_main_photo():
    b = io.BytesIO()
    Image.new("RGB", (300, 200), (200, 30, 30)).save(b, "MPO", save_all=True, append_images=[Image.new("RGB", (60, 40))])
    assert imaging.load_original(b.getvalue()).size == (300, 200)
