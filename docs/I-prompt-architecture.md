# I. Prompt Architecture

> New in revision 2. Prompts improve the *odds* of a good edit; they guarantee nothing. The selection boundary is enforced by the compositor and by geometric validation ([H §4](H-two-image-input.md)), not by wording.

## 1. Layers

```
┌──────────────────────────────────────────────────────────────┐
│ L1  Role block        – which image is which (provider-specific)│
│ L2  Task block        – category template (recolor, material…)  │
│ L3  User instruction  – verbatim, delimited, never edited        │
│ L4  Constraints       – preservation rules, filtered by category │
│ L5  Output contract   – size/framing, "return only the edit"     │
└──────────────────────────────────────────────────────────────┘
```

- The templates live in `prompts/*.md` (Jinja2), versioned in git. Each job records `template_id@version` so results can be compared across prompt changes.
- A renderer per provider (`render_openai`, `render_gemini`) puts the same layers into each API's slots:
  - **OpenAI**: one `prompt` string, since `/images/edits` has no system field.
  - **Gemini**: text parts. Mask edits **cannot** use `systemInstruction` [Doc], so the rules also go in the user turn.
- **User text vs system text:** the user's instruction is wrapped in a clearly labelled block (`USER REQUEST: """…"""`). Triple quotes inside it are escaped and its length is capped at 500 characters. The constraints refer to it ("the change described in USER REQUEST"), so the user's text never mixes with our rules.

## 2. Categories

| Category | Typical requests | What the template adds | Constraints removed |
|---|---|---|---|
| `recolor` | "make it black", "darker blue" | Change colour only; keep material, texture, folds, highlights | none |
| `material` | "black leather", "make it metal" | Change material appearance and reflectance; keep shape and stitching positions | texture-preservation rule |
| `replace` | "replace the mug with a glass" | A new object of the *same footprint and pose* | "do not introduce new objects" (inside the region) |
| `remove` | "remove the stain/person" | Fill with a plausible continuation of the surrounding background | "do not remove objects" (inside the region) |
| `add` | "add a small logo" | Add only inside the region, sized to fit | "do not introduce objects" (inside the region) |
| `restyle` | "make it look vintage" | Apply the style to the region only | texture rule |
| `generic` | anything else | Base template | none |

**Classifying requests:**
- **MVP:** keyword rules (≈ 40 patterns: colour words, "remove", "replace … with", material nouns).
- **Should:** a cheap text-LLM classifier with JSON output on the user's own key (for example a mini model). PoC B decides whether it beats the rules.
- The category is **never shown** to the user.

## 3. Ambiguity & contradictions

| Situation | Handling |
|---|---|
| Empty or very short instruction ("fix", "better") | The UI asks inline: *"What should change? e.g. 'make it black'."* Nothing is sent. |
| Unclear what the target is ("change it to red" with a large mixed selection) | Send anyway; the mask decides the target. Later: a "Selection looks large; select just the part you want to change" hint when the mask covers more than 40% of the image. |
| The request conflicts with a constraint ("make the strap thicker" vs. "preserve geometry") | The category drops that constraint (`replace`/`reshape` rules). **Precedence rule in every template:** *the USER REQUEST decides what changes; the constraints govern everything else.* |
| The request needs changes outside the selection ("add a shadow under the cup") | The edit is still cut at the selection. A UI hint appears: *"Changes are limited to the area you selected. Select the shadow area too."* (Triggered by keywords: shadow, reflection, extend, bigger.) |
| The request is a question or not an edit ("what is this?") | Rule-based check, then the UI says: *"Describe the change you want."* |

## 4. Rewrite / enrichment LLM call: worth it?

| Pros | Cons |
|---|---|
| Fixes vague or casual phrasing and is multilingual (the user may type in Hebrew) | +1–3 s latency and a small cost (≈ $0.0005); a second failure point |
| Can turn "make it black" into a precise description ("matte black leather strap, same stitching") | Risk of drift: the rewrite adds things the user didn't ask for |

**Decision:**
- **Not in the MVP.** Image models of the gpt-image-2 and Nano Banana 3 class follow instructions well and are multilingual.
- It returns as an *optional* step only if PoC B shows a ≥ 15-point gain in the acceptable rate on casual or non-English prompts.
- If it is added, it may **only add descriptive detail about the target**, never new objects or a new scope. The rewrite is checked for that and the user's original text is still sent (L3).

## 5. Provider-specific?
Yes, but thinly. The shared layers L2–L4 are the same for both providers. L1 (roles) and L5 (output contract) differ because:
- OpenAI identifies images by position;
- Gemini tags the base image and the mask;
- Gemini's guide advises extending the mask past shadows and reflections and has no system field in mask mode.

## 6. Example prompts

User input: **"Change the watch strap to black."** Category: `recolor`.

### OpenAI (`images.edit`, `image=[target_crop, full_reference]`, `mask` on image 1)
```
You are editing a photograph. Two images are provided.

IMAGE 1 is the EDIT TARGET: a close-up crop of a larger photo. It is the only image you may change.
IMAGE 2 is the FULL ORIGINAL PHOTO, provided for context only (scene, lighting, materials, colours). Do not edit or return Image 2.
The transparent area of the mask marks the exact region of Image 1 to change.

USER REQUEST: """Change the watch strap to black."""

Apply the USER REQUEST to the object inside the masked region of Image 1:
- Change only the colour of the strap to black. Keep its material, texture, stitching, folds and wear.
- Preserve the strap's exact shape, outline, width, perspective and position, and its connection to the watch case and buckle.
- Keep the scene's lighting: same highlight positions, shadow direction and reflection strength as in Image 2.
- Do not add, remove, move or resize any object. Do not change anything outside the masked region.
The USER REQUEST decides what changes; these rules govern everything else.

Output: return Image 1 edited, at exactly the same framing, size, crop and camera viewpoint. No borders, no zoom, no reframing, no text.
```

### Gemini (`generateContent`, mask edit)
Parts: `[text]`, `[target_crop, referenceType=BASE_IMAGE]`, `[mask, referenceType=MASK]`, `[full_reference]`
```
Edit the BASE_IMAGE only, inside the white area of the MASK. The additional untagged image is the full original photo, for context only. Do not reproduce it.

USER REQUEST: """Change the watch strap to black."""

[same rule list as above]

Return the edited BASE_IMAGE at its original dimensions and framing.
```

### Retry variant (used after a "Reject" in H §4)
The output-contract line is stronger: *"Your previous output changed the framing. The output must overlay Image 1 pixel-for-pixel: identical composition and scale, with the only difference inside the mask."* The reference image is dropped, since it is the likely source of role confusion.

### `remove` example: "remove the scratch"
```
… USER REQUEST: """remove the scratch"""
Remove the described mark inside the masked region and fill it with a seamless continuation of the surrounding surface: same texture, grain, colour and lighting. Do not alter anything else. …
```
