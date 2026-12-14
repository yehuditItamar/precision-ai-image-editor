# E. MVP Scope, Proofs of Concept & Roadmap (revision 2)

## 1. Scope

**Must have (v1)**
- Upload JPEG/PNG (8-bit, ≤ 25 MB, ≤ 40 MP), with EXIF orientation applied; a clean drop zone
- Editor: zoom/pan/fit, undo/redo, clear selection, a semi-transparent highlight
- **Selection tools:**
  - **Rectangle** and **Ellipse** as primary tools. Shift = square/circle; Alt = from the centre.
  - Editing an active shape: move, 8 resize handles, arrow-key nudge, exact X/Y/W/H fields, live size label, Enter/Esc.
  - **Freehand** with a size slider as an extra tool.
  - **Add / Subtract** mode for every tool.
  - The UI calls this "Select area", never "mask".
- An instruction field and an **Apply** button; progress states ("Preparing…", "AI is editing…", "Checking result…", "Trying again…")
- **Connect AI:** BYOK for OpenAI or Gemini, with a key test, "remember on this device" and disconnect
- Pipeline: crop + mask + reference → prompt builder → provider → **geometric validation** → **compositor + invariant assert**
- Before/After slider; Accept / Reject; refine the selection after a failure; edit the same region repeatedly; **Back to original**
- PNG download at the original dimensions
- Plain-language errors (no "mask", "crop" or "registration" in the UI)
- The pixel-preservation and alignment test suites in CI

**Should have**
- The manual round-trip "Use my ChatGPT/Gemini app" (J §4 C)
- Colour-match seam reduction
- A text-LLM category classifier / prompt enrichment (only if PoC B shows a gain)
- History persisted in IndexedDB
- Selection hints (too large, or the request needs shadows outside the selection)
- A free tier on our key (env-flagged, capped)

**Could have**
- Click-to-select segmentation; several variations per request; editing transparency
- A browser-direct mode (WASM compositor, the key never leaves the browser)
- Sign in with ChatGPT, if OpenAI adds image generation and opens access to hosted apps
- HEIC/WebP/16-bit input

**Explicitly out:** accounts, payments, galleries, JPEG output, extra providers.

## 2. Proofs of concept (Phase 0, about 5 days)

Shared setup: a **benchmark of 20 cases** (8 small, 6 medium and 6 large selections; 3 transparent PNGs; 2 EXIF-rotated JPEGs; 4 cases that depend on context, such as "match the other shoe"). Each case has an image, a hand-drawn selection and an instruction. Scripts live in `poc/`, outputs in `poc/out/`, and the reports in `poc/REPORT.md`. Expected API spend is about **$15–25** in total, on your own developer keys.

### PoC A: Two-image input
- **Hypothesis:** adding the full image as a reference improves edit quality on context-dependent cases without hurting simple ones. Both providers accept target + mask + reference in one request.
- **Approach:** for each provider, run 3 variants on all 20 cases:
  - (a) crop + mask
  - (b) crop + mask + reference
  - (c) crop + reference, no mask
  - plus (b′): the reference with the crop location outlined.
  Day 1, first task: confirm the Gemini mask-edit request works with an **AI Studio API key**.
- **Metrics:** blind pairwise preference (you score randomised pairs), "acceptable" rate, ring SSIM (as a proxy for unwanted change), role-confusion rate, cost and latency per call.
- **Pass/decision:**
  - Keep the reference if (b) beats (a) in ≥ 60% of the context cases and is no worse on the others.
  - Keep the model mask if (b) beats (c).
  - Choose the default provider by win rate, then cost.

### PoC B: Prompt wrapping
- **Hypothesis:** the structured template ([I](I-prompt-architecture.md)) gives more consistent, better-contained edits than the raw instruction.
- **Approach:** on the best variant from A, run:
  - raw instruction vs. structured template vs. structured + LLM enrichment;
  - 2 runs each, to see run-to-run variance;
  - 5 extra prompts that are casual, in Hebrew, or contradictory.
- **Metrics:** acceptable rate, change outside the selection inside the crop (ring ΔE), run-to-run consistency (SSIM between the two runs inside the selection), rejection rate from the validator.
- **Pass/decision:**
  - The template is adopted if it improves the acceptable rate or ring ΔE without lowering the other.
  - Enrichment is adopted only with a ≥ 15-point gain on the casual/Hebrew subset.

### PoC C: Geometric alignment
- **Hypothesis:** returned crops are usually aligned within 0.5 px. Misalignments are mostly small translations or scalings that a similarity warp can correct, and the validator separates correctable from unsafe outputs.
- **Approach:**
  - Run the validator ([H §4](H-two-image-input.md)) on every output from A and B.
  - Plus a **synthetic set**: take the real outputs and apply known shifts (0.5–8 px), scales (0.98–1.05), rotations, a crop/zoom reframe, a 16:9 letterbox, and "returned the reference image".
- **Metrics:** distribution of the measured transforms on real outputs; error of the estimated vs. known transform on synthetic data (target < 0.3 px / 0.3%); confusion matrix of accept/correct/reject against labelled truth.
- **Pass/decision:** zero unsafe outputs classed as "accept" or "correct" on the synthetic set; fewer than 15% of real outputs rejected. The thresholds are then frozen into config.

### PoC D: Pixel preservation
- **Hypothesis:** with any provider output, including adversarial ones, pixels outside the selection are bit-identical to the original.
- **Approach:**
  - Build the compositor plus fake providers: noise, invert, wrong size, shifted, RGBA, the reference image instead of the crop, corrupt.
  - Run a hypothesis property test over random RGB and RGBA images, JPEG-decoded inputs, EXIF orientations 1–8, and random selections (lines, dots, edge-touching, full image).
  - Also a 10-step chained-edit test.
- **Metrics:** count of differing pixels outside the selection (union, for chains); alpha equality; dimensions, mode and ICC equality.
- **Pass:** **0 differing pixels in ≥ 2,000 cases.** This becomes the permanent CI suite (F).

### PoC E: Account connection
- **Hypothesis:** consumer subscriptions can't legitimately pay for API image edits; BYOK works smoothly for both providers.
- **Approach:**
  - Desk research is done ([J](J-account-connection.md)).
  - Practical part: (1) create keys on both platforms from scratch and time the steps a non-technical user would follow; (2) implement `POST /api/keys/test` for both (cheap model-list call); (3) map the real error responses (invalid key, no billing, quota, model not enabled) to plain-language messages; (4) confirm the server logs never contain the key (log-capture test); (5) optionally, submit the OpenAI SIWC interest form, only if you want to.
- **Metrics:** minutes from "no key" to a working edit; the error messages covered.
- **Pass:** a working BYOK for both providers, and a written setup guide ≤ 5 steps per provider.

**Gate:** you review `poc/REPORT.md` (chosen defaults: provider, reference on/off, template, thresholds) before Phase 1.

## 3. Phases after the PoCs

**Status 2026-12-13:** Phase 0 closed (PoC A, B, D done; C validator done, alignment correction dropped for now; E partly covered by Phase 1). **Phase 1 built** in `server/` and tested (see its README). Moved to Phase 4: Docker and CI, which need a git repository.
**Phase 2 built, with most of Phase 3** in `web/` (2026-12-13): selection tools, Connect AI, Apply with progress, before/after split, keep / try again / discard, versions with back to original, PNG download. The server serves the built app. Checked in the browser with a demo AI: the selection sent matched the expected 89,640 pixels exactly, and 0 pixels changed outside it. **Not yet done:** Playwright tests, IndexedDB history, the manual round-trip, and a check with a real AI through the browser.

| Phase | Tasks | Depends on | Effort | Deliverable | Acceptance |
|---|---|---|---|---|---|
| **1. Edit service** | Skeleton (uv, ruff, pytest, Docker, CI); decode/normalise; compositor (from D); validator (from C); prompt builder + templates (from B); OpenAI and Gemini adapters; jobs/API/errors; BYOK header plus redaction; rate limit | Phase 0 | 4 d | API + OpenAPI schema | F unit + integration green; real-key smoke test on 3 cases |
| **2. Editor** | Vite/React/TS; upload; viewport maths; selection engine (ops → native-res raster), ported from the PoC tool; shape editing (handles, nudge, numeric fields); freehand; add/subtract; Connect AI dialog | PoC D's mask spec (can start in parallel with Phase 1) | 6–7 d | SPA with a fake backend | (1) A rectangle typed as X/Y/W/H selects exactly those pixels. (2) Shift-drawn and Shift-resized ellipses have W = H. (3) Rectangle minus circle saves the analytic pixel count (PoC: 80,412 of 80,412). (4) A 3-px freehand line at 800% on 24 MP works. (5) Undo/redo are exact by hash. (6) The overlay equals the exported selection. (7) The layout never shifts while drawing. |
| **3. Integration & results** | API client and polling with friendly progress; before/after slider; accept/reject/refine; versions + back to original; PNG download; Playwright E2E | 1, 2 | 3 d | Full flow | Watch-strap scenario works on both providers; E2E green |
| **4. Hardening & deploy** | Docker multi-stage; Fly.io/Render; CSP; log redaction check; retention check; short README with key guides | 3 | 2 d | Public URL | Tests green; no key or image in logs; nothing left on disk after the TTL |
| **5. Should-haves** | Round-trip, colour match, IndexedDB, hints | 4 | 3–4 d | v1.1 | Per feature |

**Total to v1: about 19–20 focused days** (Phase 0 ≈ 5 + 14–15), roughly 5–7 weeks as a side project.
