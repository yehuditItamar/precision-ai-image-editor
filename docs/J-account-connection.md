# J. Using the User's Own AI Account: Research & Recommendation

> New in revision 2. Only official, permitted mechanisms are considered. Scraping, session-cookie reuse, impersonating official clients, and piggybacking on another tool's OAuth client are excluded. Google explicitly says piggybacking on Gemini CLI's OAuth "violates its terms and may lead to account suspension".

## 1. Four different things that get confused

| Concept | What it gives | Billing |
|---|---|---|
| **Consumer subscription** (ChatGPT Plus/Pro, Google AI Pro/Ultra) | Use of the provider's *own apps* (chatgpt.com, gemini.google.com, AI Studio UI) | Flat monthly fee |
| **Developer API access** | Programmatic access to models | Pay per use, on a separate developer billing account (platform.openai.com / AI Studio / Google Cloud) |
| **API key** | A secret that authenticates API calls to *one developer account* | Charged to that account |
| **OAuth / OpenID Connect** | A user lets *our app* act for them, within scopes | **Identity alone grants no model usage.** Usage needs a specific scope *and* a provider program that allows it. |

## 2. OpenAI

| Question | Finding | Source |
|---|---|---|
| Official way for a third-party web app to sign users in with their ChatGPT account? | **Yes: "Sign in with ChatGPT"** (OIDC + PKCE). The identity scopes are `openid profile email`. | [Doc] developers.openai.com/siwc |
| Can the app make model requests on the user's plan? | Yes, with the extra scopes `offline_access resource.invoke chatgpt.tokens.use.direct`, for **eligible Plus and Pro users**. "A valid ID token alone does not authorize ChatGPT plan usage." | [Doc] |
| **Does that cover image editing?** | **No.** The preview's "Unsupported tools" list includes **"Image generation"**. The only documented inference endpoint is `POST /v1/responses` (with `store:false`, `stream:true`); `/v1/images/edits` and gpt-image models are not mentioned. | [Doc] (preview-limitations page) |
| Can a hosted web app use it? | Plan usage is open to "open-source partners and selected private clients". Hosted or paid apps must fill in an **interest form**: "currently available to selected commercial partners through a limited trial." | [Doc] |
| Token storage | A public client (no client secret), PKCE, rotating refresh tokens, a token lifetime of about 1 hour. The docs describe local owner-only storage for local apps; **no hosted plan-usage flow is documented**. | [Doc] |
| Browser-only possible? | Not documented for plan usage. | |

**Conclusion:** a user's ChatGPT subscription **cannot legitimately pay for image edits in our web app today**. Sign in with ChatGPT is usable for *identity only*, which we don't need. Watch the preview: if OpenAI adds image generation and opens hosted access, this becomes the best option (see §6).

## 3. Google Gemini

| Question | Finding | Source |
|---|---|---|
| Official way for a third-party app to use a consumer subscription? | **Google AI Pro: "third-party app access is not supported"** (the suggested path is to upgrade to Ultra or connect an API key). **Ultra:** a *limited pilot* (until 2027-01-09) gives a monthly allowance inside **seven listed coding agents** only. | [Doc] aistudio.google.com/docs/google-ai-plan-in-other-apps, /google-ai-plans |
| Can subscription quota cover API requests? | Subscription quota applies **inside the AI Studio web UI**. Consumer plans give no extra API quota (plus some free credits, per a forum post [3P]). | [Doc] / [3P] |
| OAuth scopes? | The Gemini API accepts OAuth/Google Cloud credentials, but the calls bill **the Google Cloud project**, not the user's consumer subscription. Gemini CLI's subscription OAuth for individuals **ended on 2026-06-18**. | [Doc] / [3P GitHub issue] |
| Official SDK for this architecture? | No delegated-subscription SDK exists. The normal path is the Gen AI SDK with an **API key** (`x-goog-api-key`). | [Doc] |
| Browser-only? | Technically yes with an API key (CORS works), but the key is then exposed to the page. | [Doc] |

**Conclusion:** there is **no permitted way** to bill a user's Google AI Pro or Ultra subscription for our app's image edits. Gemini API keys from AI Studio are the official route. They are easy to create and AI Studio has a free tier, but the free tier for image models is limited or absent, so expect pay-as-you-go [Test].

## 4. Legitimate alternatives

| Option | UX | Complexity | Our cost | Privacy | Provider restrictions |
|---|---|---|---|---|---|
| **A. BYOK: user pastes an OpenAI or Gemini API key** | OK for technical users; non-technical users need guidance ("Get a key", about 2 minutes, plus adding billing) | Low | **$0** per edit | The key goes from the browser to our server per request; never stored or logged | Fully permitted; usage bills the user's developer account |
| B. Our key + small free tier (e.g. 5 edits/day per browser, global cap) | Best: zero setup | Low–medium (abuse controls) | Capped, e.g. $1–3/day | Normal | Permitted |
| C. **"Do it in ChatGPT/Gemini" round-trip:** we export the crop plus a ready-made prompt; the user edits it in their own ChatGPT or Gemini app and uploads the result back; we validate, align and composite | Clunky (download, paste, upload), but *uses their subscription legitimately* | Low (reuses the validation and compositing pipeline) | $0 | The image goes only to the provider the user chose, themselves | Permitted: the user uses the consumer app as intended |
| D. Sign in with ChatGPT plan usage | Ideal one-click | Medium | $0 | Good | **Not possible today** (no image generation; hosted apps need approval) |
| E. Unofficial reuse of consumer sessions | — | — | — | — | **Excluded** |

## 5. Recommendation
1. **Primary: BYOK** for OpenAI and Gemini, with a guided "Connect your AI" dialog. It has "Get an OpenAI key" and "Get a Gemini key" links with three-step instructions, and a **Test connection** button that makes a cheap metadata or model-list call to validate the key without generating an image.
2. **Secondary: the manual round-trip (C)**, branded *"Use my ChatGPT/Gemini app instead"*. This is the only legitimate way to use an existing **subscription** today. It costs little to build because the server already validates, aligns and composites any returned crop, and it is a nice demonstration of the pipeline.
3. **Optional: a tiny free tier (B)**, off by default and controlled by an environment variable. Use it for showing the app to friends.
4. **Revisit Sign in with ChatGPT** each quarter. The adapter interface (`Credentials → Provider`) leaves room for an OAuth-backed credential later without UI rework.

## 6. BYOK security design
- **Where the key lives:** in browser memory by default. A **"Remember on this device"** checkbox puts it in `localStorage`, with a plain warning ("anyone using this browser profile can use it").
  - There is **no server-side key storage**, so there is no database, encryption-at-rest or breach scope.
- **Transport:** HTTPS to our server in the `X-Provider-Key` header, never in a URL. The server uses it for a single upstream call and drops it.
  - The middleware **redacts it from all logs and error reports**, and the provider client is built per request (no global client caching the key).
- **Why still go through our server** rather than browser-to-provider directly:
  - Compositing must be exact and tested in Python.
  - The validation and registration needs NumPy, scikit-image and OpenCV.
  - One code path serves both BYOK and the free tier.
  - Cost: our server sees the key in transit, and the UI says so. A future "browser-direct" mode (WASM compositor) is a Could.
- **Hardening:**
  - Strict CSP, no third-party scripts or analytics (stops XSS from stealing `localStorage` keys).
  - Rate limiting even under BYOK, to protect our server.
  - A "Disconnect" button clears the key.
- **Key scope advice in the UI:**
  - OpenAI: create a **project key** with a spend limit, restricted to the Images API.
  - Gemini: an **AI Studio key restricted to the Generative Language API**.
- **Errors mapped to plain language:** invalid key, no billing, quota exceeded, model not enabled.
- **Finding from PoC A (2026-12-13):** a valid key is not a usable key.
  - Free-tier AI Studio keys have **0 quota** for `gemini-nano-banana-3` (429 `free_tier_requests, limit: 0`).
  - OpenAI orgs without credits return 429 "no credits remaining".
  - So "Test connection" must detect these exact cases and tell the user what to do (enable billing / add credits). A model-list call alone would report a false "connected".

## 7. Sources
- [OpenAI: Sign in with ChatGPT (quickstart, preview limitations)](https://developers.openai.com/siwc/quickstart)
- [OpenAI SIWC interest form](https://openai.com/form/sign-in-with-chatgpt-interest/)
- [The New Stack: Sign in with ChatGPT](https://thenewstack.io/sign-in-with-chatgpt/) · [eesel: how it works and limits (3P)](https://www.eesel.ai/blog/sign-in-with-chatgpt)
- [Google: Use your Google AI plan in other apps](https://aistudio.google.com/docs/google-ai-plan-in-other-apps) · [Google AI plans](https://aistudio.google.com/docs/google-ai-plans)
- [Gemini CLI issue on the OAuth deprecation](https://github.com/google-gemini/gemini-cli/issues/29796) · [Forum: third-party use of an AI Pro subscription](https://discuss.ai.google.dev/t/question-official-way-for-a-third-party-desktop-app-to-use-a-users-google-ai-pro-ultra-subscription-with-gemini/199349)
- [Replicas: what Google allows for Gemini CLI keys (3P)](https://replicas.dev/resources/gemini-cli-api-key)
