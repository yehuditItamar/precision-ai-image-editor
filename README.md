# Pixi — precision photo editor

Change one part of a photo with AI, and keep every other pixel exactly as it was.

| Folder | What it is |
|---|---|
| `web/` | The app in the browser (React + TypeScript): selection tools, connect your AI, before/after, versions, Hebrew and English |
| `server/` | The edit service (Python, FastAPI): sends the selected area to the AI and composites the result so nothing else changes |
| `docs/` | Plan and decisions (start with `docs/README.md`) |

## Run it

Needs [uv](https://docs.astral.sh/uv/) and Node 18 or newer.

```
cd web
npm install
npm run build
cd ../server
uv sync
uv run uvicorn precision_editor.api:app --port 8000 --no-access-log
```
Then open http://127.0.0.1:8000 and click **Connect your AI** to add your Gemini or OpenAI key.

**While developing:** run the server with `EDITOR_DEMO_PROVIDER=1` and the web app with `npm run dev` (http://127.0.0.1:5173). The connection dialog then offers **Demo (no AI)**, which tints the selected area for free.

## Tests
```
cd server && uv run pytest -q
cd web && npm test
```
