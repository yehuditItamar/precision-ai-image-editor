# Precision AI Image Editor: MVP Blueprint

Status: **revision 2**. This is the plan written before the app was built. The app now exists in [`web/`](../web/) and [`server/`](../server/); see the [main README](../README.md) to run it.
Date: 2026-12-12

| Doc | Contents | Rev 2 |
|---|---|---|
| [A. Product & Technical Overview](A-overview.md) | Product, requirements, hard problems | updated |
| [B. Architecture Proposal](B-architecture.md) | Components, data flow, API, diagram, formats, decisions | rewritten |
| [C. Technology Comparison](C-technology.md) | Options per layer, with a pick | updated |
| [D. AI Provider Comparison](D-ai-providers.md) | OpenAI vs Gemini, facts vs assumptions | rewritten |
| [E. Scope, PoCs & Roadmap](E-roadmap.md) | Must/Should/Could, PoCs A–E, phases | rewritten |
| [F. Testing Strategy](F-testing.md) | Pixel preservation, alignment, prompts, key safety | updated |
| [G. Risks & Open Questions](G-risks.md) | Risks, assumptions, questions | rewritten |
| [H. Two-Image Input](H-two-image-input.md) | Evaluation of your proposal + validation and alignment rules | **new** |
| [I. Prompt Architecture](I-prompt-architecture.md) | Layered templates, categories, example prompts | **new** |
| [J. Account Connection](J-account-connection.md) | Subscriptions vs API, OAuth findings, BYOK design | **new** |

## The plan in one paragraph
- **Editor:** a React + TypeScript editor where the user selects an area with precise rectangle and ellipse tools (freehand as an extra, all with add/subtract). The selection is kept at the photo's native resolution.
- **Server:** a stateless Python service. It builds three inputs: a scaled **crop** to edit, a **mask** of the selection, and the **full image as a context reference**. It wraps the user's instruction in a layered prompt and calls **OpenAI or Gemini with the user's own API key**.
- **Checks:** it validates the returned crop's geometry and accepts, corrects or rejects it. It then composites with NumPy so that every pixel outside the selection is copied exactly from the original, and asserts this on every output.
- **Output:** PNG only. One container, no accounts, no database.

## Key findings in this revision
1. **Your two-image idea works, with a mask kept.** Both APIs accept several images. Gemini Nano Banana 3 even tags the target (`BASE_IMAGE`) and the mask and **returns exactly the base image's dimensions**. A crop alone can't define a curved shape, so the mask stays.
2. **Consumer subscriptions can't pay for our edits.** OpenAI's "Sign in with ChatGPT" exists but excludes image generation and is a limited trial for hosted apps. Google says AI Pro has no third-party access. → **BYOK**, plus an optional legitimate "edit it in your own ChatGPT/Gemini app and upload the result" round-trip.
3. **Gemini is the default** (PoC A blind review: 25/28 edits acceptable vs. 14/28 for OpenAI): cheaper, a real binary mask, and an exact-dimension output. OpenAI is the strong second. The full-photo reference showed no benefit on Gemini, so it is off by default there.
