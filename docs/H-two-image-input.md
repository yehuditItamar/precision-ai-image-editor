# H. Two-Image Input: Evaluation & Recommendation

> New in revision 2 (2026-12-12). This replaces the "crop + mask only" request design in B §3. The compositor, the stateless server and the test philosophy are unchanged.

## 1. What the providers actually support

Labels: **[Doc]** = official documentation; **[Doc-summary]** = official page that was only partly read verbatim; **[3P]** = third-party listing; **[Test]** = assumption for a PoC to check.

| Capability | OpenAI GPT Image (`/v1/images/edits`, gpt-image-2 / 2.5 / 2.6) | Google Gemini (Nano Banana 3, `gemini-nano-banana-3`) |
|---|---|---|
| Several input images in one edit request | Yes. `image` takes an array of **up to 16** images. [Doc-summary] | Yes. **Up to 14** reference images. [Doc] |
| Way to say which image is the target and which is the reference | **Prompt only.** No role parameter. The mask (and the newer `markup` overlay) apply to the **first** image; "additional images serve as references". [Doc-summary] | **Explicit tags.** `imageMetadata.referenceType = BASE_IMAGE` for the target and `MASK` for the mask. Any other images are references. If there are 2 or more non-mask images, the target **must** be tagged `BASE_IMAGE`. [Doc] |
| Explicit mask | Yes. Transparent pixels mark the edit area; the mask must have the same size as the first image. It is "prompt-based": the model "may not follow its exact shape". [Doc-summary] | Yes, a binary mask edit (white = edit, black = keep) that must match the base image's dimensions exactly. It "strongly preserv[es] the rest", but is "not guaranteed pixel-for-pixel". It can't be combined with `systemInstruction`. **Max 2K** (about 4.2 MP). [Doc] *Documented on Vertex / Gemini Enterprise. Gemini API (AI Studio key) support is described only in a summary ("v1beta"), so treat it as [Test].* |
| Output size vs input | Requestable. `size` = W×H, both multiples of 16, ratio at most 3:1, 0.66–8.3 MP. It is **not** tied to the input. [Doc-summary] | Mask edit: **"Outputs always match the exact original dimensions of BASE_IMAGE."** [Doc] Prompt-only edit: the ratio is kept "for small in-place edits". [Doc] |
| Geometry preservation | Not documented. [Test] | Strong for mask edits, by the dimension guarantee above. Small shifts are still possible. [Test] |

**So both providers support the two-image workflow,** and both let us keep a mask:
- **OpenAI:** `image = [crop, full_reference]` plus a mask on the crop. Roles are set in the prompt.
- **Gemini:** `crop` is tagged `BASE_IMAGE`, the mask is tagged `MASK`, and the full image goes in untagged as a reference. Roles are partly set by the API itself.

**PoC A, day-1 result (2026-12-13):**
- The Gemini API (API key, `v1beta`) **parses** `imageMetadata.referenceType` without error.
- It **rejects** the Vertex-only `imageConfig.imageOutputOptions`.
- Update after billing was enabled: **the mask edit works with an AI Studio API key**, including with an extra untagged reference image. Output = the input dimensions; about 10 s. See `poc/REPORT.md` A.1b.

## 2. Comparing the three request designs

| | (1) Crop + mask (rev 1) | (2) Full image + crop, no mask (your proposal as written) | (3) **Crop + mask + full-image reference** (recommended) |
|---|---|---|---|
| What defines the editable shape | The mask | The rectangle only. The model must guess that the *strap* and not the wrist changes. | The mask |
| Global context (lighting, other straps, the watch face) | Only what fits in the crop's padding | Full | Full |
| Risk of the model editing the wrong thing | Low | **High.** The crop contains skin, a sleeve and a dial; the prompt alone has to pick out the strap. | Low |
| Risk of the model returning the *full image* instead of the crop | none | Medium (role confusion) | Medium on OpenAI (roles set only by the prompt); low on Gemini (BASE_IMAGE tag) |
| Cost | 1 input image | 2 input images | 2 input images + a mask (about +1–1.2k input tokens, roughly $0.001–0.01) |
| Alignment | Easy (one image in, one out) | Same as (3) | Same: validate the returned crop against the original crop (§4) |

### Answers to your questions
- **Is a mask still needed?** Yes, in two separate roles:
  1. The **compositor mask** is always needed. It is the user's selection, and it is the *only* thing that decides which pixels may change. No prompt or crop can replace it.
  2. The **model mask** is strongly recommended. Without it, everything in the crop rectangle is fair game to the model. After compositing, only pixels inside the selection come from the model, so if the model also recoloured the wrist, the part of the wrist *inside the selection* is wrong and the seams show. The mask keeps the model's effort and changes inside the shape. (PoC A tests the no-mask variant to measure the difference.)
- **Is a crop alone enough to define the editable region?** No. A rectangle can't describe a curved strap. The crop is about *scale* (making a small region large for the model); the mask is about *shape*.
- **Does the full image improve understanding?** It is plausible for edits that depend on context ("make it match the other strap", "same leather as the belt", matching the scene's lighting). For simple recolours the padding in the crop is probably enough. **This is PoC A's main question.** The design keeps the reference *optional*, behind a flag, so we can switch it off if it doesn't help or confuses the model.
- **Can the model generate content outside the intended crop?** Not in the final image: we take only the returned crop, and only the pixels inside the selection. The real failure modes are: (a) it returns a re-framed or zoomed image, or the *reference* image instead of the crop, and (b) it changes pixels in the crop outside the selection, which we discard but which predicts seams. Both are caught by validation (§4).
- **Can the returned crop be aligned reliably?** Usually, because we request an output with the crop's exact dimensions: Gemini guarantees this for mask edits, and OpenAI allows custom sizes in multiples of 16. Sub-pixel or small shifts are found by registering the *unmasked ring* (crop pixels outside the selection, which should be unchanged) against the original. See §4.

## 3. Updated request pipeline (replaces B §3, steps 3.3–3.6)
1. Selection `M` at native resolution (unchanged from rev 1).
2. **Crop window:** bounding box of `M`, padded by `max(48 px, 0.5 × bbox)` and clamped to the image. Then **snapped so that the crop scaled to model size is a multiple of 16 per side** (OpenAI rule; harmless for Gemini). The aspect ratio stays at most 3:1, extending the context if needed.
3. **Model scale:** scale the crop so its long side is about 1024–1536 px (OpenAI) or at most 2048 px (Gemini mask-edit cap). Record the exact scale factor `s`.
4. **Inputs:**
   - `target` = the scaled crop (RGB, flattened onto grey if the image has alpha).
   - `model_mask` = `dilate(M_crop)` scaled with nearest-neighbour, in the provider's format (OpenAI: alpha 0 = edit; Gemini: white = edit).
   - `reference` = the full image downscaled to at most 1.5 MP. Variant for PoC A: a thin outline drawn on the reference showing where the crop is.
   - `prompt` = the wrapped prompt (see [I. Prompt architecture](I-prompt-architecture.md)).
5. **Call:**
   - OpenAI: `images.edit(image=[target, reference], mask=model_mask, size=f"{w}x{h}", prompt=…)`.
   - Gemini: `generateContent` with parts `[text, target(BASE_IMAGE), mask(MASK), reference]` and the output size equal to the target size.
6. **Validate and align** (§4), then scale back by `1/s` (Lanczos) to the crop's native size.
7. **Composite** (B §4: inward feather, hard copy outside `M`, invariant assert). This step is unchanged.

## 4. Geometric validation & alignment rules

The returned crop `R` is compared with the original target crop `T` (both at model scale) only on the **ring** `K` = crop pixels outside the dilated model mask, eroded by 4 px. Those pixels were never supposed to change, so they are our ground truth. Two checks look elsewhere: V8 inside the selection, and the edge check (see the decision rules) around its border.

| Step | Check | Method |
|---|---|---|
| V1 | Decodes; not blank or constant; RGB | Pillow; standard deviation > 2 |
| V2 | **Dimensions** equal those requested | exact match |
| V3 | **Aspect ratio** within 1% if the dimensions differ | lets us tell "same framing, other size" from "re-framed" |
| V4 | **Role confusion:** did it return the reference or the full scene? | Compare R with the reference downscaled to R's size, and with T (ring SSIM). The higher match tells us which image came back. |
| V5 | **Translation** | phase correlation (`skimage.registration.phase_cross_correlation`, upsample 10) on ring-masked greyscale |
| V6 | **Scale, rotation, perspective** | ORB/AKAZE keypoints on the ring → RANSAC similarity, then homography (OpenCV). Report scale, rotation and inlier count. |
| V7 | **Ring fidelity** after any correction | ring SSIM and mean ΔE (CIELAB) between corrected R and T |
| V8 | **Edit happened** | share of selected pixels with ΔE > 5 (otherwise "no visible change") |

**Decision rules** (rebuilt 2026-12-13 from 56 human-scored edits; see `poc/REPORT.md` C.1. Thresholds are provisional):

| Verdict | Condition | Action |
|---|---|---|
| **Retry** | V1 or V3 fails, role confusion (V4), or no visible change (V8: < 0.5% of selected pixels with ΔE > 5) | Retry once silently. If it fails again: *"The AI couldn't make a clean edit here. Try a slightly larger selection or a simpler instruction."* |
| **Warn** | Mean ΔE > 3.2 within 4 px of the selection edge (after a light blur) | Show the result with a hint: *"Check the edge of your selection."* Offer "Try again" and "Try the other provider". **Never block.** |
| **OK** | Everything else | Show the result |

- V5-V7 (shift, scale, ring fidelity) are **diagnostics only**. They measure pixels the compositor throws away, and would have discarded 14 edits the reviewer accepted.
- V8 uses the **share of changed pixels**, not the mean, so thin edits such as cables count.
- **Alignment correction** (similarity warp, then re-check the edge) is optional, only for "warn" results, and only if PoC C shows it helps.
- No automatic check can tell whether the *content* is right. Before/after with accept or try again stays essential.

Principles:
- **Never force-resize a mismatched output** to the crop size without first passing V3. Resizing would hide a framing error.
- Corrections only change *where* model pixels are sampled from. They never touch pixels outside `M`.
- Every decision and its metrics go into the job record (shown to the user only as "adjusted" / "retried"), which supports tuning.

Exact pixel preservation, visual quality, alignment and seam quality are judged separately:

| Property | Guaranteed by | Measured by |
|---|---|---|
| Exact preservation outside `M` | The compositor (deterministic) | Invariant assert on every output, plus property tests |
| Geometric alignment | Hard checks (V1, V3, V4) | V5–V7 as diagnostics; they do not reject |
| Seam quality | Inward feather, dilated model mask, optional colour match | Edge ΔE (the "warn" rule); visual review |
| Visual quality inside `M` | Provider and prompt | Blind benchmark (PoC A/B) |
