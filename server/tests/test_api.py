import io
import json
import logging
import time

import numpy as np
import pytest
from fastapi.testclient import TestClient
from helpers import KEY, FakeProvider, photo, selection
from PIL import Image

from precision_editor import api
from precision_editor.errors import EditError
from precision_editor.jobs import JobStore, RateLimiter


def client(*script, **kw):
    return TestClient(api.create_app(provider_factory=lambda n, k: FakeProvider(*script), **kw))


def post(c, image=None, sel=None, instruction="make it green", **kw):
    return c.post("/api/edits", headers={"X-Provider-Key": KEY}, data={"instruction": instruction},
                  files={"image": ("p.png", image or photo()), "selection": ("s.png", sel or selection())}, **kw)


def wait(c, job):
    for _ in range(400):
        s = c.get(f"/api/edits/{job['id']}").json()
        if s["status"] in ("done", "failed"):
            return s
        time.sleep(0.02)
    raise AssertionError("job did not finish")


def test_full_flow():
    with client("good") as c:
        r = post(c)
        assert r.status_code == 202 and r.headers["cache-control"] == "no-store"
        s = wait(c, r.json())
        assert s["status"] == "done" and s["ai_calls"] == 1
        res = c.get(s["result_url"])
        assert res.headers["content-type"] == "image/png"
        out, before = (np.asarray(Image.open(io.BytesIO(b))) for b in (res.content, photo()))
        m = np.asarray(Image.open(io.BytesIO(selection()))) >= 128
        assert np.array_equal(out[~m], before[~m])
        assert c.get(s["result_url"]).status_code == 200  # a dropped download can be repeated
        assert c.delete(f"/api/edits/{s['id']}").status_code == 204
        r = c.get(s["result_url"])
        assert r.status_code == 404 and r.json()["error"]["code"] == "not_found"


def test_warning_is_shown_with_a_hint():
    with client("bright") as c:
        s = wait(c, post(c).json())
        assert s["status"] == "done" and s["check"] == "warn" and "edge" in s["hint"]


def test_failures_are_friendly():
    with client("unchanged") as c:
        s = wait(c, post(c).json())
        assert s["status"] == "failed" and s["error"]["code"] == "edit_rejected"
        assert c.get(f"/api/edits/{s['id']}/result").status_code == 422
        s = wait(c, post(c, sel=selection(w=10, h=10, box=(1, 1, 5, 5))).json())
        assert s["error"]["code"] == "invalid_input"


def test_bad_requests():
    with client() as c:
        assert post(c, instruction="   ").json()["error"]["code"] == "invalid_input"
        assert post(c, instruction="x" * 501).status_code == 400
        r = c.post("/api/edits", data={"instruction": "SECRET TEXT"})
        assert r.status_code == 400 and "SECRET TEXT" not in r.text
        assert c.get("/api/edits/nope").status_code == 404
    with TestClient(api.create_app()) as c:  # real factory
        assert c.post("/api/keys/test", data={"provider": "gemini"}).json()["error"]["code"] == "invalid_key"
        r = c.post("/api/keys/test", data={"provider": "other"}, headers={"X-Provider-Key": KEY})
        assert r.json()["error"]["code"] == "invalid_input"


def test_size_limits(monkeypatch):
    monkeypatch.setattr(api, "MAX_IMAGE_BYTES", 1000)
    with client() as c:
        assert post(c).json()["error"]["code"] == "too_large"
    monkeypatch.setattr(api, "MAX_BODY_BYTES", 1000)
    with client() as c:
        assert post(c).status_code == 413
        chunks = (b"x" * 600 for _ in range(5))  # no Content-Length
        r = c.post("/api/edits", content=chunks, headers={"content-type": "multipart/form-data; boundary=b"})
        assert 400 <= r.status_code < 500


def test_rate_limit():
    with client(edits_per_minute=2) as c:
        assert [post(c).status_code for _ in range(3)] == [202, 202, 429]


def test_key_never_logged_or_returned(caplog):
    caplog.set_level(logging.DEBUG)
    for behaviour in ("good", EditError("invalid_key"), RuntimeError(f"boom {KEY}")):
        with client(behaviour) as c:
            s = wait(c, post(c).json())
            assert KEY not in json.dumps(s)
            assert not hasattr(c.app.state.store.get(s["id"]).task, "cancel")  # closure with the key is gone
    assert s["error"]["code"] == "internal"
    assert KEY not in caplog.text and KEY[:12] not in caplog.text


def test_uploads_stay_in_memory():
    assert api.MultiPartParser.spool_max_size >= 60 * 1024 * 1024


def test_jobs_expire_and_are_bounded():
    import asyncio

    async def go():
        now = [0.0]
        s = JobStore(ttl_s=10, max_active=2, clock=lambda: now[0])
        gate = asyncio.Event()

        async def work(stage):
            await gate.wait()
        a = s.start(work)
        s.start(work)
        with pytest.raises(EditError) as e:
            s.start(work)
        assert e.value.code == "busy"
        gate.set()
        await asyncio.sleep(0.01)
        assert s.get(a.id).status == "done"
        now[0] = 11
        with pytest.raises(EditError):
            s.get(a.id)
        assert not s._jobs
    asyncio.run(go())


def test_rate_limiter_window():
    now = [0.0]
    r = RateLimiter(1, 60, clock=lambda: now[0])
    r.check("a")
    r.check("b")
    with pytest.raises(EditError):
        r.check("a")
    now[0] = 61
    r.check("a")


def test_serves_the_web_app_with_a_strict_policy(tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("<!doctype html><title>app</title>")
    monkeypatch.setenv("EDITOR_WEB_DIR", str(tmp_path))
    with client() as c:
        r = c.get("/")
        assert r.status_code == 200 and "<title>app</title>" in r.text
        csp = r.headers["content-security-policy"]
        assert "script-src 'self'" in csp and "connect-src 'self'" in csp and "frame-ancestors 'none'" in csp
        assert c.get("/api/health").json() == {"ok": True}
