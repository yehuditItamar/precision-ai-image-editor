# F. Testing Strategy

Principle: **the pixel-preservation guarantee is tested against an adversarial fake provider**, one that deliberately returns the worst output it can. If the compositor is correct, nothing the model returns can affect pixels outside `M`.

## Fake providers (test-only)
| Name | Behaviour |
|---|---|
| `NoiseProvider` | Random noise over the whole frame |
| `InvertProvider` | Inverts every pixel, so a leak is obvious |
| `WrongSizeProvider` | Returns a different size or aspect ratio than requested |
| `ShiftProvider` | Returns the input shifted by 7 px (simulates misalignment) |
| `AlphaProvider` | Returns RGBA with random alpha |
| `BrokenProvider` | Returns a corrupt PNG, an empty body, a timeout, a 500 or a content-policy refusal |

## Unit tests (pytest + hypothesis)
**Pixel-preservation property tests (core):**
1. `test_outside_mask_bit_exact`: hypothesis generates an image (sizes 1–600 px; modes L, LA, RGB, RGBA, I;16, RGB 16-bit), a random mask (blobs, single pixels, thin lines, mask touching the edges, full-image mask) and any fake provider. Assert `np.array_equal(out[~M], orig[~M])` for **every channel, including alpha**.
2. `test_shape_mode_icc_preserved`: output width, height, mode, bit depth and the ICC profile bytes equal the input.
3. `test_alpha_zero_outside`: the blend weight is exactly 0 for all `~M` pixels, and 1 in the mask interior beyond `feather_px`.
4. `test_inside_mask_changes`: with `InvertProvider`, the interior pixels (distance > feather) all differ from the original, which catches a no-op bug.
5. `test_thin_mask_still_edits`: 1-px and 3-px lines produce *some* change (the feather adapts).
6. `test_chain_union_invariant`: apply 10 random edits in a row; pixels outside the union of the masks equal `v0` exactly.
7. `test_deterministic`: same inputs and same provider output give byte-identical PNGs.
8. `test_mask_threshold`: a mask value of 127 → outside and 128 → inside; an antialiased brush edge is handled consistently.

**Preprocess:**
- EXIF orientations 1–8 decode to the same upright pixels, and the result is saved *without* an orientation tag.
- The crop box contains the mask bounding box, stays inside the image, and has the requested aspect ratio; masks at corners and edges are included.
- Resizing to the model size and back returns exactly the crop size.
- Decompression bomb (100k×100k header) → `too_large` before allocation.

**Provider adapters (respx-mocked HTTP):**
- OpenAI mask conversion: our white=edit becomes alpha=0 (edit) at the same size as the image.
- FLUX: white=edit, base64 or URL handling, polling.
- Retry policy: a 5xx or timeout is retried once with backoff; a 4xx or refusal is not retried.

**Frontend (Vitest):**
- Screen↔image coordinate transforms under zoom and pan, round-trips within 0.5 px.
- Rasterising strokes is deterministic: same strokes → same mask hash; undo then redo → same hash.
- A freehand subtract stroke clears exactly the pixels an add stroke of the same size painted.
- **Shape tools (rev 3):**
  - A rectangle op with integer bounds rasterises to exactly `(x1−x0)×(y1−y0)` pixels at exactly those coordinates (edge pixels in, neighbours out).
  - An ellipse op's selected-pixel count is within 0.5% of the analytic area, and is symmetric.
  - Shift-constrained draw and resize give W = H (regression: independent rounding once gave 190×189).
  - Alt draws centred on the start point.
  - Arrow nudges move by exactly 1 / 10 px and are clamped to the image.
  - Ops replay in order: rectangle-add then circle-sub equals the analytic difference (the PoC measured 80,412 = 80,412).
  - Esc removes only the active shape.
  - Undo/redo across mixed shape and freehand ops restores identical selection hashes.
  - **Layout stability:** the canvas's screen position doesn't change when a shape becomes active (regression: the header reflow distorted shapes mid-drag).
- Mask export has the image's native width and height, a single channel, and only 0/255 values after the threshold.

## Revision 2 additions

**Format scope (v1):**
- The unit test 1 generator is limited to 8-bit L/LA/RGB/RGBA/P PNG and RGB/greyscale JPEG.
- 16-bit PNG, CMYK JPEG, WebP and HEIC → assert `unsupported_format`.
- PNG-only output: assert the result is a PNG, RGB or RGBA (matching whether the input had alpha), with the original width and height.

**Two-image request (adapter tests, HTTP mocked):**
- OpenAI: `image[0]` is the target crop, `image[1]` the reference; the mask has the size of `image[0]` with alpha 0 = edit; `size` equals the target dimensions (multiples of 16).
- Gemini: the target is tagged `BASE_IMAGE`, the mask is tagged `MASK` (white = edit, at least 1 white pixel), the reference is untagged; no `systemInstruction` in mask mode.

**Result validator (ok / warn / retry):**
- Retry: wrong aspect ratio, the reference image returned, blank output, unchanged output (also with light noise).
- OK: an edit contained inside the selection; a thin edit covering about 2% of it.
- Warn: a colour change across the whole crop, giving a visible edge. The result is still returned.
- The photo's own border is not treated as a selection edge, and edits reach that border.
- Calibration: re-run against the human-scored set when thresholds change; no accepted edit may become "retry".
- If alignment correction is built: synthetic shifts and scales are recovered within 0.3 px / 0.3%.
- **Property: validation never changes pixels outside the selection.** The same invariant as unit test 1, run with `ShiftProvider` and correction enabled.

**Prompt builder:**
- Snapshot tests for each category × provider.
- The user text appears verbatim inside the delimiter; triple quotes are escaped; length is capped.
- A category that drops a constraint really omits it.
- The precedence sentence is always present.

**BYOK security:**
- Log-capture test: during a full job, and on provider errors, neither the `X-Provider-Key` value nor any substring of 8 or more of its characters appears in any log record or error response.
- The key is never echoed in API responses.
- No key is persisted: after the job, no file or global object holds it (checked by inspecting the provider client factory).

**Manual round-trip:**
- A tampered crop token → 400.
- An uploaded crop with wrong dimensions → validator path.
- Invariant holds.

## Integration tests (FastAPI TestClient + fake providers)
- `POST /api/edits` → poll → result: the full HTTP round trip keeps the invariant (the same assertion as unit test 1, run on decoded HTTP bytes).
- Validation: mask size mismatch, empty mask, unsupported type, oversize → the correct error codes.
- `BrokenProvider` cases → `bad_output` / `provider_timeout` / `provider_refused`, and nothing is cached or left behind.
- TTL: the result is gone after its fetch or the TTL; no files remain in the temp directory.
- Rate limit and spend cap return 429 / `budget_exceeded`.
- **Contract test (manual or nightly, real API, costs about $1):** run 3 benchmark cases against the real provider, check the invariant and save the outputs for visual review.

## End-to-end (Playwright, fake provider)
1. **Golden path:** upload a fixture photo → zoom → draw a rectangle, subtract an ellipse, add a freehand stroke → type a prompt → apply → the slider appears → accept → download. The test then decodes the downloaded PNG in Node (pngjs) and compares it with the fixture, using the mask the app exposes through a test-only hook. **Assert zero differing pixels outside the mask** and differences inside it.
2. **Chained edits:** two edits with different masks; the download differs from the original only within the union of the masks.
3. **Reject:** reject the result → the version is unchanged → download equals the original bit-for-bit.
4. **Undo/redo:** draw, undo, redo, then submit; the server receives the expected mask hash.
5. **Errors:** a provider refusal shows a friendly message; the mask and prompt are kept for a retry.
6. **Transparent PNG:** the alpha channel of the download equals the original's alpha everywhere.

## Visual quality (not automated as pass/fail)
- Benchmark report (Phase 0, rerun whenever the provider or defaults change): a side-by-side grid plus a seam score, which is the mean gradient magnitude along the mask boundary compared with the original's. It is tracked as a number, and only big regressions are flagged.
