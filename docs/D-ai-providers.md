# D. AI Provider Comparison (revision 2: OpenAI + Gemini only)

Research date: 2026-12-12. Labels:
- **[Doc]**: official documentation.
- **[Doc-summary]**: official page that was only partly read verbatim; re-check it.
- **[3P]**: third-party source.
- **[Test]**: must be checked by a PoC.

**Neither provider guarantees unchanged pixels.** OpenAI's mask is "prompt-based"; Gemini's mask edit is "not guaranteed pixel-for-pixel". The compositor provides the guarantee, so providers are judged only on quality inside the selection and on alignment.

Scope: the MVP integrates **only OpenAI and Gemini**, as requested. FLUX Fill and Stability (rev 1) are dropped. Neither offers a capability the two lack, now that Gemini has mask edits, and each extra provider adds keys, prompts and tests.

| | **OpenAI GPT Image**: `/v1/images/edits` | **Google Gemini image**: `generateContent` |
|---|---|---|
| Current models | `gpt-image-2.6` (sunburst/flare variants) and `gpt-image-2.5`, with `gpt-image-2` as the earlier model. `gpt-image-1` was shut down on 2026-10-23. [Doc-summary] | `gemini-nano-banana-3` (recommended for new projects), `gemini-3-pro-image` (Nano Banana Pro), `gemini-3.1-flash-image` [Doc] |
| Multiple input images | Up to **16**; roles are set by position and the prompt [Doc-summary] | Up to **14**; `BASE_IMAGE` / `MASK` role tags [Doc] |
| Reference-image understanding | Strong, with every input processed "at high fidelity automatically" (gpt-image-2+) [Doc-summary]; quality on our crops is [Test] | Strong; multi-reference composition is a headline feature [Doc]; quality on our crops is [Test] |
| Explicit mask | Yes: alpha=0 = edit, applies to the first image, same dimensions as that image. `markup` overlay alternative on 2.5/2.6. [Doc-summary] | Yes: binary mask edit (white = edit) on Nano Banana 3, **capped at 2K**. Documented on Vertex; on the Gemini API (AI Studio key) the docs say "v1beta", so it is [Test]. [Doc] |
| Output resolution | Custom W×H in multiples of 16, ratio ≤ 3:1, 0.66–8.3 MP, max edge 3840 [Doc-summary] | 1K/2K/4K/8K tiers or custom up to about 2048²; **mask-edit output = the base image's exact dimensions** [Doc] |
| Geometry preservation | Undocumented; the community reports reframing and ignored masks [3P forum] → [Test] | Strong for mask edits (exact dimensions); small shifts possible [Test] |
| Instruction following | Excellent [3P consensus]; [Test] on our benchmark | Excellent [3P]; [Test] |
| Latency | Roughly 15–60 s [3P] → [Test] | Roughly 5–20 s [3P] → [Test] |
| Pricing | Token-based: image input $8/M, image output $30/M, text input $5/M (gpt-image-2.5 rates) [Doc-summary]. Per-edit estimate about **$0.05–0.20** at about 1 MP [Test] | Token-based. Output: 1K = 1,120 tokens, 2K = 1,680; input image 1,120 tokens at HIGH (70 at LOW) [Doc]. Nano Banana 3 is about **$0.034 (1K) / $0.05 (2K)** per image and Pro about $0.134 [3P]. Check the official [pricing](https://ai.google.dev/gemini-api/docs/pricing). |
| Authentication for our use | API key (user-provided, BYOK). Sign in with ChatGPT does **not** cover image generation. [Doc] | API key (`x-goog-api-key`, BYOK) or Google Cloud credentials (Vertex). AI Pro subscription: no third-party access. [Doc] |
| Consumer subscription usable? | **No** for our API use (see [J](J-account-connection.md)) | **No** (see J) |

## Recommendation
- **Ship both adapters in the MVP.** That is the condition of BYOK: users bring whichever key they have. The adapter interface is small (`edit(target, mask, reference, prompt, size) → image`).
- **Default and fallback:**
  - **Gemini Nano Banana 3** is the default, **confirmed by PoC A** (blind review of 7 real photos: 25/28 edits acceptable vs. 14/28 for `gpt-image-2`). It is cheaper, has explicit role tags, a real binary mask, and *an exact-dimension guarantee*. All of these directly lower the alignment risk.
  - **OpenAI** is the strong second, possibly better at instruction nuance.
  - PoC A decides between them by blind win rate, with a tie going to the cheaper one.
- **Gemini API (AI Studio key) mask-edit support is the single most important fact to confirm on day 1.** If mask edits are only available on Vertex, Gemini BYOK falls back to *prompt-only* editing with the reference image. That still works with our compositor, but validation rejects more often.

## Things for the PoCs to verify
1. Gemini mask edit via the AI Studio API key (`v1beta`): the request shape and whether it works with an added reference image.
2. OpenAI: whether a custom `size` exactly equal to the crop yields a pixel-aligned output, and how often it reframes.
3. Real per-edit cost and latency for both, at our crop sizes.
4. The content-refusal rate on everyday people photos.

## Sources
- [OpenAI Images edit reference](https://developers.openai.com/api/reference/python/resources/images/methods/edit) · [OpenAI image generation guide](https://developers.openai.com/api/docs/guides/image-generation) · [OpenAI cookbook](https://developers.openai.com/cookbook/examples/generate_images_with_gpt_image)
- [OpenAI community: mask ignored](https://community.openai.com/t/mask-is-completely-ignored-in-the-image-edit-api/1350867) · [OpenAI community: preserving unmasked areas](https://community.openai.com/t/gpt-image-api-how-can-i-reliably-edit-only-the-masked-selected-area-while-preserving-everything-else/1389833)
- [Gemini Nano Banana 3 model page](https://docs.cloud.google.com/gemini/platform/models/gemini/nano-banana-3) · [Gemini mask editing guide](https://docs.cloud.google.com/gemini/platform/models/capabilities/mask-edit-images) · [Gemini API image generation](https://ai.google.dev/gemini-api/docs/image-generation)
- [Gemini 3 Pro Image page](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/gemini/3-pro-image) · [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing) · [Nano Banana 3 announcement](https://cloud.google.com/blog/products/ai-machine-learning/announcing-nano-banana-3)
