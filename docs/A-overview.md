# A. Product & Technical Overview

## Product
A small web app for non-experts:
1. Upload a photo.
2. Select the part to change with a rectangle, an ellipse or freehand drawing (for example a watch strap).
3. Type an instruction ("make the strap black leather").
4. Get the same photo back with **only the selected area changed**, then accept or reject it, keep editing, and download at the original resolution.

Out of scope for the MVP: accounts, payments, galleries, collaboration, mobile-first UI, automatic segmentation.

## Revision 2 changes
- **Formats:** input is JPEG or PNG (8-bit) only; output is **PNG only**, at the original dimensions.
- **AI request:** the crop to edit + a mask + the full image as a context reference. See [H](H-two-image-input.md).
- **New core parts:** prompt wrapping ([I](I-prompt-architecture.md)) and geometric validation of the returned crop ([H §4](H-two-image-input.md)).
- **Payment model:** users bring their own OpenAI or Gemini API key. Consumer subscriptions can't legitimately be used through these APIs today. See [J](J-account-connection.md).
- **Providers:** only OpenAI and Gemini.
- **UX additions:** "Back to original", refining after a failure, plain-language progress, and no technical terms in the UI.

**Revision 3 (2026-12-13):** selection is a **tool set** rather than a freehand brush only: precise rectangle and ellipse, with freehand as an extra option, all with add/subtract. The tool set is prototyped in `poc/tools/draw_selection.html`.

The requirements below are from rev 1, adjusted where marked.

## Requirements in brief
- **Editor:** upload JPEG or PNG (rev 2); zoom and pan; undo and redo; a semi-transparent overlay; reset.
- **Selection tools (rev 3):**
  - **Primary:** precise **Rectangle** and **Ellipse** tools.
    - Shift draws a square or circle; Alt draws from the centre.
    - An active shape can be moved, resized with 8 handles (Shift+corner keeps a square or circle) and nudged with the arrow keys (1 px, or 10 px with Shift).
    - It can also be set to exact numbers (X, Y, W, H) with a live size label, then confirmed with Enter or cancelled with Esc.
  - **Freehand** with adjustable size is available as an extra tool.
  - Every tool works in **Add** or **Subtract** mode, so shapes combine (for example rectangle minus circle).
- **AI edit:** an instruction plus a mask go to a masked-editing model.
- **Strict preservation (the critical requirement):** every pixel outside the selection is bit-identical to the input in the final output. This is enforced by our own compositing, never left to the model.
- **Results:** a comparison slider; accept or reject; chained edits; download at the original size.

## What makes this hard

| Challenge | Why it is hard | Our approach (details in B) |
|---|---|---|
| Models do not respect masks | Every current API regenerates or re-encodes the whole image. OpenAI's own cookbook says the model "will avoid" editing outside the mask, not that it won't. | We composite the result ourselves, and only mask pixels are taken from the AI output. |
| Model resolution ≠ photo resolution | Models work at about 1 megapixel with fixed sizes, while photos are 12–50 MP | Crop around the mask, resize the crop to the model size, then resize the output back |
| Tiny regions | A 60×40 px strap in a 6000×4000 photo is almost invisible to the model at full-frame scale | The crop makes the region large in the model's view |
| Seams at the mask edge | Generated colour and lighting differ from the original | Feather **inward only** and give the model a slightly dilated mask (optional colour matching later) |
| Exact pixels in a lossy world | Saving JPEG again changes *every* pixel slightly | Lossless (PNG) working copies; the original bytes are never decoded and re-encoded on the client |
| Chained edits | Repeated lossy steps degrade the image | Each version is lossless, and every edit changes only its own mask region |
| Transparency, EXIF orientation, ICC profiles, 16-bit | Each one can silently change "unchanged" pixels | One normalisation step at decode time, a fixed alpha policy, and the ICC profile copied through |
| Cost and latency | 10–60 s and a few cents per edit, and a public endpoint spends money | Async jobs with polling, a spend cap, and an access code |

## Definition of "unchanged"
Let `M` be the selection mask at the original resolution, where `M[p] = 1` when the exported selection value is ≥ 128. Then for every pixel `p` with `M[p] = 0`, the output equals the input in every channel, including alpha, and the output keeps the input's width, height, channel layout, bit depth and ICC profile. The pixel comparison is made on the decoded, orientation-normalised input, and it holds exactly for lossless output formats.
