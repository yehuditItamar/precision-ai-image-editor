"""Layered prompt builder (see docs/I-prompt-architecture.md).

PoC B found no difference on Gemini between this and the user's text alone for clear instructions.
It is kept because unclear, contradictory and non-English ones were not tested.

L1 roles (provider-specific) | L2 task (category) | L3 user request (verbatim) |
L4 constraints (filtered by category) | L5 output contract (provider-specific)
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, StrictUndefined

from .errors import EditError

TEMPLATE_DIR = Path(__file__).parent / "prompt_templates"
TEMPLATE_VERSION = "1"
MAX_USER_CHARS = 500

_env = Environment(loader=FileSystemLoader(TEMPLATE_DIR), undefined=StrictUndefined,
                   trim_blocks=True, lstrip_blocks=True, keep_trailing_newline=False)

CATEGORY_RULES: list[tuple[str, re.Pattern]] = [
    ("remove", re.compile(r"\b(remove|erase|delete|get rid of|clean up|take out)\b", re.IGNORECASE)),
    ("replace", re.compile(r"\b(replace|swap|turn (it|this|them) into)\b", re.IGNORECASE)),
    ("add", re.compile(r"\b(add|put|place|insert)\b", re.IGNORECASE)),
    ("material", re.compile(r"\b(leather|metal|metallic|gold|silver|wood(en)?|fabric|denim|velvet|silk|"
                            r"plastic|glass|marble|steel|suede|rubber|wool|cotton|canvas)\b", re.IGNORECASE)),
    ("restyle", re.compile(r"\b(style|vintage|retro|cartoon|painting|sketch|watercolou?r)\b", re.IGNORECASE)),
    ("recolor", re.compile(r"\b(colou?r|black|white|red|blue|green|yellow|orange|purple|pink|brown|grey|gray|"
                           r"beige|navy|teal|darker|lighter|brighter)\b", re.IGNORECASE)),
]

TASKS = {
    "recolor": "Change only the colour of the target as described. Keep its material, texture, folds, stitching, highlights and wear.",
    "material": "Change the material appearance of the target as described, with physically plausible reflectance. Keep its shape, outline, seams and stitching positions.",
    "replace": "Replace the target with what is described, matching the original's footprint, pose, scale and perspective.",
    "remove": "Remove what is described and fill the area with a seamless continuation of the surrounding surface: same texture, grain, colour and lighting.",
    "add": "Add what is described, sized and placed to fit naturally within the edit region.",
    "restyle": "Apply the described style to the target only.",
    "generic": "Apply the change described in the USER REQUEST to the target.",
}

# Constraint id -> text. Categories drop the ones that contradict their purpose.
CONSTRAINTS = {
    "geometry": "Preserve the target's exact shape, outline, size, perspective and position, and how it connects to neighbouring objects.",
    "texture": "Preserve the target's surface texture and fine detail.",
    "lighting": "Keep the scene's lighting: same highlight positions, shadow direction and reflection strength.",
    "no_new": "Do not add new objects.",
    "no_remove": "Do not remove objects.",
    "outside": "Do not change anything outside the edit region.",
}
DROP = {
    "material": {"texture"},
    "restyle": {"texture"},
    "replace": {"geometry", "texture", "no_new", "no_remove"},
    "remove": {"geometry", "texture", "no_remove"},
    "add": {"no_new"},
}


@dataclass
class BuiltPrompt:
    text: str
    category: str
    template: str
    version: str = TEMPLATE_VERSION


def classify(instruction: str) -> str:
    for cat, pat in CATEGORY_RULES:
        if pat.search(instruction):
            return cat
    return "generic"


def sanitize(instruction: str) -> str:
    s = " ".join(instruction.split())[:MAX_USER_CHARS]
    return s.replace('"""', "'''")


def build(provider: str, instruction: str, *, has_mask: bool, has_reference: bool,
          retry: bool = False) -> BuiltPrompt:
    user = sanitize(instruction)
    if not user:
        raise EditError("invalid_input", "Describe what should change.")
    cat = classify(user)
    constraints = [t for k, t in CONSTRAINTS.items() if k not in DROP.get(cat, set())]
    name = f"{provider}.j2"
    text = _env.get_template(name).render(
        user_request=user, task=TASKS[cat], constraints=constraints, has_mask=has_mask,
        has_reference=has_reference, outlined=False, retry=retry,
    )
    return BuiltPrompt(text=text.strip(), category=cat, template=name)
