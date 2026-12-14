# Pixi — change one part of a photo, keep everything else exactly as it was

**Try it:** https://precision-ai-image-editor-production.up.railway.app

Pixi is a photo editor in your browser. You select an area of a photo, describe the change in plain words ("make the mug mustard yellow"), and an AI edits **only that area**. Every pixel outside your selection stays byte-for-byte identical to the original, and Pixi checks this after every edit.

![The Pixi editor: a rectangle selected around a mug, with "Make the mug mustard yellow" typed in the side panel](docs/images/editor.png)

## How it works

1. **Open a photo.** JPEG or PNG, up to 25 MB.
2. **Select the part to change.** Draw rectangles, ellipses or freehand shapes. Add to the selection or cut from it.
3. **Describe the change** in your own words.
4. **Compare and keep it.** View before and after, or drag a slider between them. Keep the edit, try again, or try the other AI. Every kept edit becomes a version you can go back to, and you download the result as a PNG.

Pixi works in **English and Hebrew** (with full right-to-left layout), in light and dark mode, and on phones.

### Why other pixels can't change

AI image models often change more than you ask: they shift colours, soften faces or redraw the background. Pixi doesn't trust them with that. It sends the AI only the selected area, takes the AI's result, and then builds the final photo itself:

- **inside your selection:** the AI's new pixels;
- **outside your selection:** the original pixels, copied exactly.

Before showing you the result, Pixi checks that nothing outside the selection changed. If the AI's result doesn't fit (for example, a different size or a broken image), Pixi retries once, then explains what went wrong.

## You bring your own AI

Pixi doesn't sell AI. You connect **your own** account with one of these companies and paste its API key into Pixi:

| AI | Where to get a key | Notes |
|---|---|---|
| **Google Gemini** (recommended) | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) | Billing must be turned on in Google Cloud |
| **OpenAI** | [platform.openai.com/api-keys](https://platform.openai.com/api-keys) | Needs credit on your OpenAI account |

You pay the AI company directly, usually a few cents per edit. A ChatGPT Plus or Gemini app subscription **doesn't** include this: the companies bill API use separately.

### Your privacy

- **Your key** is kept in your browser only. It's sent with each edit to the Pixi server, which passes it to the AI company and never stores or logs it. Pixi remembers it on your device only if you tick "Remember on this device".
- **Your photos** are not saved anywhere. The server holds a finished edit in memory for 10 minutes so your browser can download it, then deletes it.
- There are no accounts, no database and no tracking.

## Try it on your computer

The easiest way is **Docker**, which runs Pixi in a ready-made box, so you don't need to install anything else.

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and open it.
2. Download this project. Either click **Code → Download ZIP** on GitHub and unzip it, or use git:
   ```
   git clone https://github.com/yehuditItamar/precision-ai-image-editor.git
   cd precision-ai-image-editor
   ```
3. Build and start Pixi. The first build takes a few minutes.
   ```
   docker build -t pixi .
   docker run -d --name pixi --restart unless-stopped -p 127.0.0.1:8080:8000 pixi
   ```
4. Open **http://localhost:8080**, choose a photo, and click **Connect your AI** when you're ready to apply an edit.

To stop it: `docker stop pixi`. To start it again: `docker start pixi`.

## Put it online

Pixi is a single Docker container with no database, so any service that runs a Dockerfile can host it. We use [Railway](https://railway.com):

1. Sign up at Railway with your GitHub account.
2. **New Project → Deploy from GitHub repo**, and choose this repository. Railway finds the `Dockerfile` and builds it.
3. In the service's **Settings → Networking**, click **Generate Domain** to get a secure `https://` address.

Every push to the `main` branch then updates the site automatically.

Things to know:

- **Run exactly one copy (replica).** Edits in progress are kept in memory, so a second copy wouldn't know about them.
- **Don't set `EDITOR_DEMO_PROVIDER`** on a public site (see Settings below).
- **Cost:** Pixi needs little memory (about 60 MB at rest), so it normally fits within Railway's Hobby plan (about $5 a month). The AI costs are paid by each user with their own key. Set a spending limit in Railway to be safe.

### Settings

You don't need to set anything. These environment variables are optional:

| Variable | What it does | Default |
|---|---|---|
| `PORT` | The port the server listens on. Hosting services set it for you. | `8000` |
| `EDITS_PER_MINUTE` | How many edits one visitor can start per minute | `10` |
| `GEMINI_IMAGE_MODEL` | Which Gemini image model to use | `gemini-nano-banana-3` |
| `OPENAI_IMAGE_MODEL` | Which OpenAI image model to use | `gpt-image-2` |
| `OPENAI_IMAGE_QUALITY` | OpenAI image quality: `low`, `medium` or `high` | `medium` |
| `EDITOR_DEMO_PROVIDER` | `1` adds a free "Demo" AI that only tints the selection. **For development only; never on a public site.** | off |

## For developers

Pixi has two parts:

| Folder | What it is |
|---|---|
| [`web/`](web/) | The app in the browser: React, TypeScript, Vite. Selection tools, connect your AI, before/after, versions, translations. |
| [`server/`](server/) | The edit service: Python, FastAPI. Sends the selected area to the AI, rebuilds the photo so nothing else changes, checks the result, and serves the built web app. |
| [`docs/`](docs/) | The product and technical plan, and the decisions behind it |

### Run it while developing

You'll need [uv](https://docs.astral.sh/uv/) (for Python 3.12) and [Node.js](https://nodejs.org/) 18 or newer. Use two terminals:

```
# Terminal 1: the edit service, with the free Demo AI turned on
cd server
uv sync
EDITOR_DEMO_PROVIDER=1 uv run uvicorn precision_editor.api:app --port 8000 --no-access-log
```

On Windows PowerShell, set the variable first: `$env:EDITOR_DEMO_PROVIDER="1"`, then run the `uv run` line.

```
# Terminal 2: the web app, which reloads as you change code
cd web
npm install
npm run dev
```

Open **http://localhost:5173**. In the Connect dialog, choose **Demo (no AI)** and type any key of 8 or more characters. You can then try every screen without paying for AI.

### Tests

```
cd server && uv run pytest -q     # the edit service, including the "other pixels never change" guarantee
cd web && npm test                # the selection engine and the translations
cd web && npm run typecheck       # TypeScript
```

More detail: [web/README.md](web/README.md) and [server/README.md](server/README.md), including the API and keyboard shortcuts.

## Screens

| Start screen | Hebrew |
|---|---|
| ![Pixi start screen in English](docs/images/start.png) | ![Pixi start screen in Hebrew](docs/images/start-hebrew.png) |
