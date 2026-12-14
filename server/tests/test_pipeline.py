import asyncio

import pytest
from helpers import FakeProvider, photo, selection, transient

from precision_editor import pipeline
from precision_editor.errors import EditError


def run(prov, stages=None):
    return asyncio.run(pipeline.run_edit(photo(), selection(), "make it green", prov,
                                         stages.append if stages is not None else lambda s: None))


def test_good_edit_uses_one_call():
    stages = []
    p = FakeProvider("good")
    r = run(p, stages)
    assert r.provider_calls == len(p.calls) == 1
    assert stages == ["preparing", "editing", "checking"]


def test_visible_edge_warns_but_is_returned():
    r = run(FakeProvider("bright"))
    assert (r.verdict, r.reasons) == ("warn", ["visible_edge"]) and r.png


@pytest.mark.parametrize("bad", ["unchanged", "blank", "wrong_size"])
def test_unusable_output_is_retried_once_without_reference(bad):
    p = FakeProvider(bad, "good", uses_reference=True)
    r = run(p)
    assert r.provider_calls == 2
    assert p.calls[0].reference is not None and p.calls[1].reference is None
    assert "previous output" in p.calls[1].prompt and "previous output" not in p.calls[0].prompt


def test_never_more_than_two_paid_calls():
    for script, code in [(["unchanged"], "edit_rejected"), ([transient()], "provider_error"),
                         ([transient(), "unchanged"], "edit_rejected")]:
        p = FakeProvider(*script)
        with pytest.raises(EditError) as e:
            run(p)
        assert e.value.code == code and len(p.calls) == 2


def test_transient_error_retries_with_the_same_request():
    p = FakeProvider(transient(), "good", uses_reference=True)
    assert run(p).provider_calls == 2
    assert p.calls[1].reference is not None and "previous output" not in p.calls[1].prompt


@pytest.mark.parametrize("code", ["invalid_key", "no_billing", "provider_refused", "quota_exceeded"])
def test_permanent_errors_are_not_retried(code):
    p = FakeProvider(EditError(code))
    with pytest.raises(EditError) as e:
        run(p)
    assert e.value.code == code and len(p.calls) == 1


def test_bad_input_never_reaches_the_provider():
    p = FakeProvider()
    with pytest.raises(EditError):
        asyncio.run(pipeline.run_edit(b"junk", selection(), "x", p))
    assert not p.calls
