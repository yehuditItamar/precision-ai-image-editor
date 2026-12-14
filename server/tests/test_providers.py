import asyncio
import base64
import io
import json
import time

import httpx
import numpy as np
import pytest
from helpers import KEY, mock
from PIL import Image

from precision_editor import providers
from precision_editor.errors import EditError
from precision_editor.imaging import png_bytes
from precision_editor.providers import GeminiProvider, OpenAIProvider, ProviderRequest

T = Image.new("RGB", (1024, 768), (10, 20, 30))
M = Image.new("L", (1024, 768), 0)
M.paste(255, (100, 100, 200, 200))
IMG = base64.b64encode(png_bytes(T)).decode()
REQ = ProviderRequest(T, M, "PROMPT", T.resize((64, 48)))
OK = {"gemini": {"candidates": [{"content": {"parts": [
          {"thought": True, "inlineData": {"data": "ignored"}}, {"inlineData": {"data": IMG}}]}}]},
      "openai": {"data": [{"b64_json": IMG}]}}
CLS = {"gemini": GeminiProvider, "openai": OpenAIProvider}


def call(name, handler, what="edit"):
    p = CLS[name](KEY, mock(handler))
    return asyncio.run(p.edit(REQ) if what == "edit" else p.test_key())


def test_gemini_request_shape():
    seen = {}

    def h(r: httpx.Request):
        seen.update(url=str(r.url), key=r.headers["x-goog-api-key"], body=json.loads(r.content))
        return httpx.Response(200, json=OK["gemini"])
    assert call("gemini", h).size == (1024, 768)
    parts = seen["body"]["contents"][0]["parts"]
    assert [p.get("imageMetadata", {}).get("referenceType") for p in parts] == ["BASE_IMAGE", "MASK", None, None]
    mask = np.asarray(Image.open(io.BytesIO(base64.b64decode(parts[1]["inlineData"]["data"]))))
    assert mask[150, 150] == 255 and mask[0, 0] == 0
    assert parts[3] == {"text": "PROMPT"} and seen["key"] == KEY and KEY not in seen["url"]


def test_openai_request_shape():
    seen = {}

    def h(r: httpx.Request):
        seen.update(url=str(r.url), auth=r.headers["authorization"], body=r.content)
        return httpx.Response(200, json=OK["openai"])
    assert call("openai", h).size == (1024, 768)
    b = seen["body"]
    assert b.count(b'name="image[]"') == 2 and b.index(b"target.png") < b.index(b"reference.png")
    assert b'name="size"\r\n\r\n1024x768' in b and seen["auth"] == f"Bearer {KEY}" and KEY not in seen["url"]
    alpha = np.asarray(Image.open(io.BytesIO(OpenAIProvider.mask_png(M))))[..., 3]
    assert alpha[150, 150] == 0 and alpha[0, 0] == 255


@pytest.mark.parametrize("name,status,text,code", [
    ("gemini", 400, "API key not valid. API_KEY_INVALID", "invalid_key"),
    ("gemini", 429, "free_tier_requests, limit: 0", "no_billing"),
    ("gemini", 429, "per minute, limit: 10", "quota_exceeded"),
    ("gemini", 503, "overloaded", "provider_error"),
    ("openai", 401, "Incorrect API key", "invalid_key"),
    ("openai", 429, "no credits remaining", "no_billing"),
    ("openai", 429, "insufficient_quota", "no_billing"),
    ("openai", 429, "Rate limit reached", "quota_exceeded"),
    ("openai", 400, "moderation_blocked", "provider_refused"),
    ("openai", 400, "bad size", "provider_error"),
])
def test_error_mapping_hides_provider_text_and_key(name, status, text, code):
    with pytest.raises(EditError) as e:
        call(name, lambda r: httpx.Response(status, text=f"{text} {KEY}"))
    assert e.value.code == code and e.value.retryable == (status >= 500)
    assert KEY not in json.dumps(e.value.body()) and text not in json.dumps(e.value.body())


def test_gemini_refusal_and_missing_image():
    for js, code in [({"promptFeedback": {"blockReason": "SAFETY"}}, "provider_refused"),
                     ({"candidates": [{"finishReason": "IMAGE_SAFETY"}]}, "provider_refused"),
                     ({"candidates": [{"content": {"parts": [{"text": "hi"}]}}]}, "provider_error")]:
        with pytest.raises(EditError) as e:
            call("gemini", lambda r, js=js: httpx.Response(200, json=js))
        assert e.value.code == code


@pytest.mark.parametrize("name", ["gemini", "openai"])
@pytest.mark.parametrize("body", [b"", b"[]", b'{"data":[{"b64_json":"AAAA"}],"candidates":[{"content":{"parts":[{"inlineData":{"data":"AAAA"}}]}}]}'])
def test_corrupt_answers_are_transient(name, body):
    with pytest.raises(EditError) as e:
        call(name, lambda r: httpx.Response(200, content=body))
    assert e.value.code == "provider_error" and e.value.retryable


def test_stalled_call_hits_the_wall_clock_deadline(monkeypatch):
    monkeypatch.setattr(providers, "CALL_DEADLINE_S", 0.2)

    async def h(r):
        await asyncio.sleep(5)
    t0 = time.perf_counter()
    with pytest.raises(EditError) as e:
        call("gemini", h)
    assert e.value.code == "provider_timeout" and time.perf_counter() - t0 < 3


@pytest.mark.parametrize("key", [None, "", "short", "has space inside", "new\nline-12345", "ключ-ключ-ключ", "x" * 600])
def test_malformed_keys_are_refused_before_any_request(key):
    with pytest.raises(EditError) as e:
        GeminiProvider(key)
    assert e.value.code == "invalid_key"


def test_demo_provider_only_when_enabled(monkeypatch):
    from precision_editor.providers import make_provider

    monkeypatch.delenv("EDITOR_DEMO_PROVIDER", raising=False)
    with pytest.raises(EditError):
        make_provider("demo", KEY)
    monkeypatch.setenv("EDITOR_DEMO_PROVIDER", "1")
    monkeypatch.setenv("EDITOR_DEMO_DELAY_S", "0")
    out = asyncio.run(make_provider("demo", KEY).edit(REQ))
    from helpers import photo, selection

    from precision_editor.pipeline import run_edit
    assert asyncio.run(run_edit(photo(), selection(), "make it green", make_provider("demo", KEY))).png
    assert out.size == T.size and np.asarray(out)[150, 150].tolist() != np.asarray(T)[150, 150].tolist()
