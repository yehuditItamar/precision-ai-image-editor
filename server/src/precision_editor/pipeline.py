"""One edit: preprocess -> prompt -> provider -> validate -> composite -> PNG."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from dataclasses import dataclass

from . import imaging, prompts, requestprep, validator
from .errors import EditError
from .providers import HttpProvider, ProviderRequest

MAX_PROVIDER_CALLS = 2  # every call costs the user money: one retry in total, whatever the reason
_cpu = asyncio.Semaphore(2)  # large photos: bound peak memory


@dataclass
class EditOutcome:
    png: bytes
    verdict: str
    reasons: list[str]
    provider_calls: int


async def _in_thread(fn, *args):
    async with _cpu:
        return await asyncio.to_thread(fn, *args)


def load_inputs(image: bytes, selection: bytes):
    original = imaging.load_original(image)
    return original, imaging.load_selection(selection, original.size)


def _finish(original, selection, prep, output) -> bytes:
    crop = requestprep.back_to_crop(output, prep.crop_box)
    final = imaging.composite(original, selection, crop, prep.crop_box)  # asserts the pixel guarantee
    return imaging.png_bytes(imaging.to_pil(final), original.icc_profile)


async def run_edit(image: bytes, selection_png: bytes, instruction: str, provider: HttpProvider,
                   on_stage: Callable[[str], None] = lambda s: None) -> EditOutcome:
    on_stage("preparing")
    original, selection = await _in_thread(load_inputs, image, selection_png)
    prep = await _in_thread(requestprep.prepare, original, selection)

    last = EditError("edit_rejected")
    for attempt in range(MAX_PROVIDER_CALLS):
        unusable = attempt > 0 and last.code == "edit_rejected"
        reference = prep.reference if provider.uses_reference and not unusable else None
        family = getattr(provider, "prompt_family", "") or provider.name
        prompt = prompts.build(family, instruction, has_mask=True, has_reference=reference is not None,
                               retry=unusable)
        on_stage("editing" if attempt == 0 else "retrying")
        try:
            output = await provider.edit(ProviderRequest(prep.target, prep.model_mask, prompt.text, reference))
        except EditError as e:
            if not e.retryable:
                raise
            last = e
            continue
        on_stage("checking")
        v = await _in_thread(validator.evaluate, prep.target, output, prep.selection_model, reference)
        if v.verdict == "retry":
            last = EditError("edit_rejected")
            continue
        png = await _in_thread(_finish, original, selection, prep, output)
        return EditOutcome(png, v.verdict, v.reasons, attempt + 1)
    raise last
