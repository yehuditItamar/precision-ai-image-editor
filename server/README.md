# Edit service

Takes a photo, a selection and an instruction, and returns a PNG in which only the selected pixels changed.

```
uv sync
uv run pytest -q
uv run uvicorn precision_editor.api:app --port 8000 --no-access-log
```
(`--no-access-log` because edit ids appear in the URLs, and an id gives access to its result for 10 minutes.)

API docs while it runs: http://127.0.0.1:8000/docs

| Request | What it does |
|---|---|
| `POST /api/edits` | Form fields `image`, `selection` (PNG, white = selected, same size), `instruction`, `provider` (`gemini` default, or `openai`). Header `X-Provider-Key`. Returns an id. |
| `GET /api/edits/{id}` | Progress, then `check` (`ok` or `warn`) with a hint, or a plain-language error |
| `GET /api/edits/{id}/result` | The PNG |
| `DELETE /api/edits/{id}` | Cancels or forgets the edit |
| `POST /api/keys/test` | Checks a key without paying. It can't detect missing credit. |

- Keys, photos and instructions are never written to disk or logged. Results expire after 10 minutes.
- One edit makes at most 2 paid AI calls (one retry).
- Run a single process only: jobs live in memory.
- Settings (environment): `GEMINI_IMAGE_MODEL`, `OPENAI_IMAGE_MODEL`, `OPENAI_IMAGE_QUALITY`, `EDITS_PER_MINUTE` (default 10 per address).
- `PIXEL_EXAMPLES=2000 uv run pytest tests/test_pixels.py` runs the pixel guarantee test harder.
- `scripts/smoke.py` makes one real, paid edit through a running server.
- If `../web/dist` exists (or `EDITOR_WEB_DIR` points to a build), the server also serves the web app at `/`, with a strict Content-Security-Policy.
- `EDITOR_DEMO_PROVIDER=1` adds a free `demo` provider that just tints the selected area, for development and browser tests. Never set it in production.
