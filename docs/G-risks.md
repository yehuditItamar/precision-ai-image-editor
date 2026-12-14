# G. Risks, Assumptions & Open Questions (revision 2)

## Risks
Likelihood (L) and impact (I) are rated H (high), M (medium) or L (low).

| # | Risk | L | I | Mitigation | Validated by |
|---|---|---|---|---|---|
| R1 | Pixels outside the selection change (model, a code bug, a colour or orientation mismatch) | H for the model / L for our code | H | Compositor hard copy; assert on every output; adversarial tests | PoC D |
| R2 | **Role confusion**: the model edits or returns the reference instead of the crop | M (OpenAI) / L (Gemini) | H | Crop first and tagged `BASE_IMAGE`; explicit roles in the prompt; V4 check; retry without the reference | PoC A, C |
| R3 | **Misalignment / reframing** of the returned crop | M | H | Request exact dimensions; validator accept/correct/reject; no blind resizing | PoC C |
| R4 | Small regions edited badly | H | H | Crop-and-scale; dilated model mask | PoC A |
| R5 | Visible seams | M | M | Inward feather; dilated mask; colour match (Should) | PoC A, C |
| R6 | Large regions look soft (crop downscaled to about 1–2 MP; Gemini mask cap 2K) | M | M | Use the largest size allowed; warn when the selection is large | PoC A |
| R7 | **Gemini mask edits unavailable with an AI Studio API key** (Vertex-only) | M | M | Fall back to prompt-only edits plus the reference, or Vertex credentials for advanced users | PoC A, day 1 |
| R8 | **BYOK friction**: non-technical users can't get a key or add billing | H | M | Guided dialog; round-trip alternative; optional small free tier | PoC E |
| R9 | **Key leakage** (logs, XSS, localStorage) | L | H | Redaction middleware and a test; strict CSP, no third-party JS; memory-only by default; scoped keys | PoC E, F |
| R10 | Prompt template over-constrains ("preserve geometry" blocks a wanted change) | M | M | Category-specific constraint removal; precedence rule | PoC B |
| R11 | EXIF orientation mismatch between the browser and the server | M | H | One rule (apply orientation, on both sides); dimension check | PoC D |
| R12 | Provider churn (model renames, gpt-image-1 shutdown, preview changes) | H | L | Model IDs in config; adapters; nightly contract test | — |
| R13 | Content refusals on photos of people | M | M | Clear message; no retry on a refusal | PoC A |
| R14 | Privacy: photos of people go to the provider the user chose | M | M | Stated in the UI; we store nothing | — |

## Assumptions (to validate)
- A1: Both providers accept target + mask + reference in one request. OpenAI by position [Doc-summary]; Gemini by tags [Doc]. Gemini with an API key is [Test].
- A2: The reference image helps context-dependent edits (PoC A).
- A3: Requesting the exact output size gives pixel-aligned output in most cases (PoC C).
- A4: The structured prompt improves consistency (PoC B).
- A5: Inward feather of 2–24 px hides seams without visibly shrinking the edit.
- A6: Users accept the BYOK setup (or use the round-trip) (PoC E).

## Open questions for you
1. **Free tier:** do you want an optional capped free tier on your own key (for example $2/day), or pure BYOK?
2. **Round-trip** ("use my ChatGPT/Gemini app"): worth it in v1.1 as the legitimate way to use a subscription?
3. **Key handling:** is passing the key through our server (never stored) acceptable, or is "the key never leaves the browser" a hard requirement? That would move compositing into WASM, which is much more work.
4. **Language:** should the UI or prompts handle Hebrew instructions from day 1? This affects PoC B.
5. **Hosting:** do you already have a Fly.io or Render account?
