"""Real edits through a running server. Costs money (about $0.04-0.07 per edit).

    uv run uvicorn precision_editor.api:app --port 8000
    uv run python scripts/smoke.py <env file with the keys> <provider> <photo> <selection.png> "<instruction>"
"""

import io
import sys
import time
from pathlib import Path

import httpx
import numpy as np
from PIL import Image

from precision_editor import imaging

env, provider, photo, sel, text = sys.argv[1:6]
keys = dict(line.split("=", 1) for line in Path(env).read_text().splitlines() if "=" in line and not line.startswith("#"))
key = keys[f"{provider.upper()}_API_KEY"].strip().strip("\"'")
img, selection = Path(photo).read_bytes(), Path(sel).read_bytes()
with httpx.Client(base_url="http://127.0.0.1:8000", headers={"X-Provider-Key": key}, timeout=60) as c:
    print("key test:", c.post("/api/keys/test", data={"provider": provider}).json())
    t0 = time.perf_counter()
    job = c.post("/api/edits", data={"instruction": text, "provider": provider},
                 files={"image": ("photo", img), "selection": ("s.png", selection)}).json()
    while job.get("status") in ("queued", "running"):
        time.sleep(1)
        job = c.get(f"/api/edits/{job['id']}").json()
    print({k: v for k, v in job.items() if k != "id"}, f"{time.perf_counter() - t0:.1f}s")
    if job.get("status") != "done":
        sys.exit(1)
    png = c.get(job["result_url"]).content
    c.delete(f"/api/edits/{job['id']}")
before = imaging.load_original(img).pixels
after = np.asarray(Image.open(io.BytesIO(png)))
m = imaging.load_selection(selection, (before.shape[1], before.shape[0]))
print("same size:", after.shape == before.shape, "| pixels changed outside:", int((after[~m] != before[~m]).any(-1).sum()),
      "| changed inside:", f"{(after[m] != before[m]).any(-1).mean():.0%}")
out = Path("smoke_out")
out.mkdir(exist_ok=True)
(out / f"{Path(photo).stem}_{provider}.png").write_bytes(png)
