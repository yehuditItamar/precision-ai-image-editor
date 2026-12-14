# Pixi in one container: the built web app and the edit service that serves it.
#   docker build -t pixi .
#   docker run --rm -p 8000:8000 pixi        -> http://localhost:8000
# Hosting platforms (Railway, Render, ...) set PORT themselves; the server listens on it.

# ---- Step 1: build the web app (React) into plain files ----
FROM node:20-alpine AS web
WORKDIR /web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

# ---- Step 2: the edit service (Python), serving those files ----
FROM python:3.12-slim
RUN pip install --no-cache-dir --disable-pip-version-check "uv==0.13.*"
ENV PYTHONUNBUFFERED=1 UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_NO_CACHE=1 \
    UV_PYTHON=/usr/local/bin/python3.12 UV_PYTHON_DOWNLOADS=never
WORKDIR /app/server
# Libraries first, so changing our own code doesn't reinstall them.
COPY server/pyproject.toml server/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project
COPY server/ ./
RUN uv sync --frozen --no-dev
COPY --from=web /web/dist /app/web/dist

# Never run as root inside the container.
RUN useradd --create-home --uid 10001 pixi
USER pixi

# The demo AI stays off: EDITOR_DEMO_PROVIDER is not set here. Users bring their own AI key.
ENV EDITOR_WEB_DIR=/app/web/dist PORT=8000
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD ["/app/server/.venv/bin/python", "-c", "import os,urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ[\"PORT\"]}/api/health', timeout=4)"]
# --no-access-log: request lines are never logged (keys travel in a header, but stay out of logs anyway).
# One worker on purpose: edits are tracked in memory, so every request must reach the same process.
CMD ["sh", "-c", "exec /app/server/.venv/bin/uvicorn precision_editor.api:app --host 0.0.0.0 --port \"$PORT\" --workers 1 --no-access-log --proxy-headers --forwarded-allow-ips='*'"]
