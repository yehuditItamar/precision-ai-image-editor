"""HTTP API (docs/B section 6).

    uv run uvicorn precision_editor.api:app --port 8000
"""

from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated

from fastapi import FastAPI, File, Form, Header, Request, Response, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException
from starlette.formparsers import MultiPartParser

from . import pipeline
from .errors import EditError
from .jobs import Job, JobStore, RateLimiter
from .prompts import MAX_USER_CHARS
from .providers import make_provider

MAX_IMAGE_BYTES = 25 * 1024 * 1024
MAX_BODY_BYTES = 60 * 1024 * 1024  # photo + selection + form overhead
MultiPartParser.spool_max_size = MAX_BODY_BYTES  # keep uploads in memory: photos never touch the disk

logging.getLogger("httpx").setLevel(logging.WARNING)

STAGE_TEXT = {
    "queued": "Waiting…", "preparing": "Preparing…", "editing": "AI is editing…",
    "retrying": "Trying again…", "checking": "Checking result…",
}
HINTS = {"visible_edge": "Check the edge of your selection. If it doesn't blend in, try again or try the other AI."}
Key = Annotated[str | None, Header(alias="X-Provider-Key")]
# No third-party scripts or connections: a stolen page can't send a remembered key anywhere.
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; "
       "connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
WEB_DIR = Path(os.environ.get("EDITOR_WEB_DIR", Path(__file__).resolve().parents[3] / "web" / "dist"))


class BodyLimit:
    """Refuses oversized bodies while they stream in, even without a Content-Length header."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        declared = dict(scope["headers"]).get(b"content-length", b"0")
        if declared.isdigit() and int(declared) > MAX_BODY_BYTES:
            e = EditError("too_large")
            return await JSONResponse(e.body(), e.http_status)(scope, receive, send)
        seen = 0

        async def limited():
            nonlocal seen
            msg = await receive()
            seen += len(msg.get("body", b""))
            if seen > MAX_BODY_BYTES:
                raise EditError("too_large")
            return msg
        await self.app(scope, limited, send)


def create_app(provider_factory=make_provider, edits_per_minute: int | None = None,
               store: JobStore | None = None) -> FastAPI:
    store = store or JobStore()
    edit_limit = RateLimiter(edits_per_minute or int(os.environ.get("EDITS_PER_MINUTE", "10")))
    key_limit = RateLimiter(10)

    @asynccontextmanager
    async def lifespan(_app):
        async def sweeper():
            while True:
                await asyncio.sleep(30)
                store.sweep()
        t = asyncio.create_task(sweeper())
        yield
        t.cancel()

    app = FastAPI(title="Precision AI Image Editor", version="0.1.0", lifespan=lifespan)
    app.add_middleware(BodyLimit)
    app.state.store = store

    @app.middleware("http")
    async def headers(request: Request, call_next):
        resp = await call_next(request)
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["Referrer-Policy"] = "no-referrer"
        resp.headers["Content-Security-Policy"] = CSP
        resp.headers["X-Frame-Options"] = "DENY"
        if request.url.path.startswith("/api/"):
            resp.headers["Cache-Control"] = "no-store"
        return resp

    @app.exception_handler(EditError)
    async def on_edit_error(_r, e: EditError):
        return JSONResponse(e.body(), e.http_status)

    @app.exception_handler(RequestValidationError)
    async def on_invalid(_r, _e):  # FastAPI's default body echoes the input back
        e = EditError("invalid_input")
        return JSONResponse(e.body(), e.http_status)

    @app.exception_handler(HTTPException)
    async def on_http_error(_r, e: HTTPException):  # unknown path, wrong method, unreadable body
        err = EditError("invalid_input")
        return JSONResponse(err.body(), e.status_code, headers=e.headers)

    def client(request: Request) -> str:
        return request.client.host if request.client else "unknown"

    def view(job: Job) -> dict:
        out: dict = {"id": job.id, "status": job.status, "stage": job.stage}
        if job.status in ("queued", "running"):
            out["message"] = STAGE_TEXT[job.stage]
        elif job.outcome:
            hints = [HINTS[r] for r in job.outcome.reasons if r in HINTS]
            out |= {"message": "Done", "check": job.outcome.verdict, "hint": hints[0] if hints else None,
                    "ai_calls": job.outcome.provider_calls, "result_url": f"/api/edits/{job.id}/result"}
        elif job.error:
            out |= {"message": job.error.message, **job.error.body()}
        return out

    @app.get("/api/health")
    async def health():
        return {"ok": True}

    @app.post("/api/edits", status_code=202)
    async def start_edit(request: Request, image: Annotated[UploadFile, File()], selection: Annotated[UploadFile, File()],
                         instruction: Annotated[str, Form()], provider: Annotated[str, Form()] = "gemini",
                         x_provider_key: Key = None):
        prov = provider_factory(provider, x_provider_key)
        if not instruction.strip():
            raise EditError("invalid_input", "Describe what should change.")
        if len(instruction) > MAX_USER_CHARS:
            raise EditError("invalid_input", f"Please keep the instruction under {MAX_USER_CHARS} characters.")
        if (image.size or 0) > MAX_IMAGE_BYTES:
            raise EditError("too_large")
        edit_limit.check(client(request))
        img, sel = await image.read(), await selection.read()
        job = store.start(lambda stage: pipeline.run_edit(img, sel, instruction, prov, stage))
        return view(job)

    @app.get("/api/edits/{job_id}")
    async def get_edit(job_id: str):
        return view(store.get(job_id))

    @app.get("/api/edits/{job_id}/result")
    async def get_result(job_id: str):
        job = store.get(job_id)
        if not job.outcome:
            raise job.error or EditError("not_found", "This edit isn't finished yet.")
        return Response(job.outcome.png, media_type="image/png")

    @app.delete("/api/edits/{job_id}", status_code=204)
    async def delete_edit(job_id: str):
        store.delete(job_id)

    @app.post("/api/keys/test")
    async def test_key(request: Request, provider: Annotated[str, Form()], x_provider_key: Key = None):
        key_limit.check(client(request))
        await make_checked(provider_factory, provider, x_provider_key)
        # Neither provider reveals missing credit without a paid call (docs/J section 6).
        return {"ok": True, "billing_verified": False,
                "message": "Key accepted. Editing also needs credit or billing on your AI account."}

    if (web_dir := Path(os.environ.get("EDITOR_WEB_DIR", WEB_DIR))).is_dir():  # the built web app (npm run build)
        app.mount("/", StaticFiles(directory=web_dir, html=True), name="web")
    return app


async def make_checked(factory, name: str, key: str | None) -> None:
    await factory(name, key).test_key()


app = create_app()
