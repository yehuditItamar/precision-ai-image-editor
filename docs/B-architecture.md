# B. Architecture Proposal (revision 2)

Changes from rev 1:
- The request design is two-image: crop + mask + full-image reference ([H](H-two-image-input.md)).
- New prompt builder ([I](I-prompt-architecture.md)) and a geometric validator/aligner ([H §4](H-two-image-input.md)).
- BYOK credentials ([J](J-account-connection.md)).
- JPEG/PNG input with PNG-only output.
- Providers limited to OpenAI + Gemini.

**Kept:** the stateless server, the native-resolution mask, the server-side NumPy compositor with inward feather and invariant assert, version history in the browser, async jobs with polling, one container.

## 1. Diagram

```mermaid
flowchart LR
  subgraph Browser["Browser SPA (React + TS)"]
    ED[Editor: zoom/pan, rectangle / ellipse /<br/>freehand, add / subtract,<br/>undo/redo, native-res selection]
    CN[Connect AI dialog<br/>BYOK key in memory / opt-in localStorage]
    VH[Version history<br/>v0 = original bytes, vN = PNG]
    RV[Before/After slider, accept / reject,<br/>back to original, PNG download]
    RT[Manual round-trip<br/>export crop+prompt / upload result]
  end

  subgraph Server["Edit service (FastAPI, one container, stateless)"]
    API[API: validation, rate limit,<br/>key redaction]
    JOB[In-memory jobs: TTL, timeout, 1 retry]
    PRE[Preprocess: decode JPEG/PNG, EXIF orient,<br/>threshold selection, crop window, scale,<br/>model mask, reference image]
    PB[Prompt builder<br/>category + templates per provider]
    PRV[Provider adapters<br/>OpenAI · Gemini · Fake]
    GV[Result validator<br/>shape, wrong image, blank, no change,<br/>selection-edge match]
    CMP[Compositor: inward feather,<br/>hard copy outside selection,<br/>invariant assert]
  end

  OAI[(OpenAI Images API)]
  GEM[(Gemini API)]

  ED -- "image bytes + selection PNG + instruction<br/>+ X-Provider-Key" --> API
  CN -.-> API
  API --> JOB --> PRE --> PB --> PRV
  PRV <--> OAI
  PRV <--> GEM
  PRV --> GV -- accept / corrected --> CMP
  GV -- retry --> JOB
  RT -- "user-supplied edited crop" --> GV
  CMP --> JOB -- "full-res PNG" --> RV --> VH --> ED
```

## 2. Component responsibilities

| Component | Responsibility | Never does |
|---|---|---|
| Editor (browser) | The selection is an ordered list of **ops** (`rect`, `ellipse` with integer pixel bounds; `free` strokes), each with `add`/`sub` mode. They are replayed in order into an 8-bit selection at the image's native size *after EXIF orientation*. A cached raster of committed ops plus the active shape keeps dragging fast at 24 MP. Also: overlay, undo/redo of ops. | Never re-encodes or composites image pixels |
| Connect AI dialog | Collect, test and forget a BYOK key; choose the provider | Never sends the key anywhere except our API's header |
| Version history | `v0` original, `vN` accepted PNGs; "back to original" | Never persists anything to the server |
| API layer | Limits (JPEG/PNG, ≤ 25 MB, ≤ 40 MP), dimension check of the selection, rate limit, **key redaction** in logs | Never stores keys, images or prompts |
| Preprocess | Decode, normalise, crop window snapped to provider rules, scale `s`, dilated model mask, ≤ 1.5 MP reference | |
| Prompt builder | Category, layered template, per-provider rendering, template version | Never alters the user's text (beyond escaping) |
| Provider adapters | Map the logical request to each API (image order and tags, mask polarity, size) | No business logic |
| **Result validator** | Gives **ok**, **warn** (visible edge; shown to the user, never blocked) or **retry** (unusable) by explicit thresholds ([H §4](H-two-image-input.md)) | Never force-resizes mismatched output without passing checks |
| Compositor | The single producer of final pixels; inward feather; hard copy outside the selection; invariant assert | Never reads model pixels outside the selection |

## 3. Data flow for one edit
1. The client sends `POST /api/edits` (multipart): `image` (exact bytes of the current version), `selection` (PNG 0/255 at the same width and height), `instruction`, `provider`. The header carries `X-Provider-Key`. Response: `202 {job_id}`.
2. Job:
   1. **Preprocess.**
   2. **Build the prompt.**
   3. **Provider call** (120 s **wall-clock** deadline on the whole call, not only a socket timeout; 1 retry on transient errors).
   4. **Validate.** On "retry", retry once with the stricter variant and no reference image, then return `edit_rejected`. An edit makes **at most 2 paid calls in total**, whatever the reason for the retry.
   5. **Scale back by 1/s.**
   6. **Composite and run the invariant assert.**
   7. **PNG encode** with the ICC profile.
3. The client polls `GET /api/edits/{id}`, fetches `/result` and shows the before/after slider. Accept adds a version; reject keeps the selection and instruction for refining. Editing the same region again simply starts from the latest accepted version.
4. **Manual round-trip:**
   - `POST /api/roundtrip/export` returns `crop.png` plus the ready-made prompt text.
   - The user edits the crop in their own ChatGPT or Gemini app.
   - `POST /api/roundtrip/import` (the edited crop plus a crop token) runs the same validate → composite pipeline.
   - The crop token is an HMAC-signed blob of the crop window, scale and image hash, so the server stays stateless.

## 4. Compositor (unchanged from rev 1)
```
d     = distance_transform_edt(M)           # 0 outside the selection
alpha = clip(d / feather_px, 0, 1)           # inward-only ramp
out   = orig.copy()
out[crop] = round(alpha*gen + (1-alpha)*orig[crop])
out[~M]   = orig[~M]                         # explicit hard copy
assert array_equal(out[~M], orig[~M])        # every output, in production
```
`feather_px = clamp(0.006 × crop side, 1.5, 8)` (reduced in PoC A); it shrinks automatically for thin selections. The photo's own border does not count as a selection edge.

## 5. Image formats (simplified for v1)

| Input | Handling |
|---|---|
| JPEG (baseline/progressive, 8-bit, RGB or greyscale) | Decode with Pillow, then apply `exif_transpose`. That orientation-applied raster is **the "original"** for both the browser and the server. The browser applies EXIF orientation the same way (`createImageBitmap(..., {imageOrientation: 'from-image'})`), and the server rejects a selection whose dimensions don't match. Greyscale is expanded to RGB with identical values. CMYK and 12-bit → friendly "unsupported" message. |
| Camera JPEG with embedded previews (MPO) | Treated as JPEG: the primary photo is used, as browsers do (found with real camera files in PoC A) |
| PNG RGB / RGBA 8-bit | As is |
| PNG greyscale(+alpha) / palette | Converted to RGB(A). The values are preserved exactly (palette lookup is lossless). |
| PNG 16-bit, APNG, interlaced-16 | **Rejected in v1** ("Please use an 8-bit PNG or JPEG"). Converting would change the pixels. |
| Output | **PNG only**, at the original dimensions: RGB, or RGBA if the input had alpha. ICC profile copied; no EXIF orientation tag (already applied). |

**Transparency policy:**
- The model sees the crop flattened onto mid-grey. Gemini requires an opaque base image.
- The output keeps the **original alpha everywhere**; only RGB changes inside the selection.
- Where the selection covers fully transparent pixels, their RGB may change but they stay invisible. (Editing transparency itself is a Could.)

**Note on "identical" for JPEG inputs:** the guarantee is defined against the decoded, orientation-applied JPEG pixels. Saving the output as PNG keeps those values exactly. (Re-saving as JPEG would not, which is why there is no JPEG output.)

## 6. API surface

| Method & path | Purpose |
|---|---|
| `POST /api/edits` | Start an edit (header `X-Provider-Key`, or free-tier mode if enabled) |
| `GET /api/edits/{id}` | Status: `queued`, `running`, `retrying`, `done` or `failed`, plus a friendly message |
| `GET /api/edits/{id}/result` | `image/png`; kept until `DELETE /api/edits/{id}` or the 10-minute TTL, so a dropped download doesn't lose a paid edit |
| `POST /api/keys/test` | Validate a key with a cheap non-image call |
| `POST /api/roundtrip/export` · `/import` | Manual round-trip (Should) |
| `GET /api/health`, `GET /` | Liveness and the SPA |

Error codes: `invalid_input`, `unsupported_format`, `selection_empty`, `too_large`, `invalid_key`, `no_billing`, `quota_exceeded`, `provider_refused`, `provider_timeout`, `edit_rejected` (unusable result twice), `rate_limited`, `provider_error`, `busy`, `not_found`, `internal`.

## 7. Major decisions

| Decision | Why | Trade-off |
|---|---|---|
| **Crop + mask**; full-photo reference for OpenAI only | PoC A: no benefit on Gemini (7 ties); OpenAI 5/7 acceptable with it, 2/7 without | Less context for Gemini on edits that depend on the rest of the photo |
| Validator with ok / warn / retry | Only unusable outputs are retried; doubtful edges are shown with a hint, because the strict gate discarded 14 edits a human accepted (PoC A) | The user sometimes sees an unnecessary warning |
| **BYOK** + optional manual round-trip | Consumer subscriptions can't be used through APIs today (J); BYOK costs us $0 | Setup friction for non-technical users |
| Key passes through our server, never stored | Keeps the exact Python pipeline; no secret storage | The user must trust our server in transit (stated in the UI) |
| PNG-only output; JPEG/PNG 8-bit input | Makes "identical pixels" literally true and the pipeline small | No HEIC/WebP/16-bit in v1 |
| Stateless server, in-memory jobs, one instance | No DB or broker | Single instance only |
| Provider-specific adapters and prompt renderers over shared templates | APIs differ in roles, mask polarity and system fields | Two renderers to maintain |
