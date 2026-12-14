# C. Technology Comparison

Each section ends in an explicit **pick** (✅).

## Frontend framework
| Option | Pros | Cons |
|---|---|---|
| ✅ **React + TypeScript + Vite** | Largest ecosystem; easy state for tools, history and jobs; fast dev server | Its features add nothing to canvas work itself |
| Svelte / SvelteKit | Less boilerplate, small bundle | Smaller ecosystem for editor components |
| Vanilla TS | Zero dependencies | UI state (tools, dialogs, jobs) gets messy quickly |

The pick is React because most of the UI is ordinary form and state work, and the canvas core is framework-agnostic TypeScript anyway. **No Next.js:** we need no server-side rendering and have a separate backend.

## Canvas / editor layer
| Option | Pros | Cons |
|---|---|---|
| ✅ **Plain Canvas 2D + our own small module** (offscreen mask canvas, CSS-transform zoom and pan, vector stroke stack) | Full control over mask resolution and pixel exactness; about 400 lines of code; no fight with a library's object model | Hand-written zoom, pan and pointer handling |
| Konva / react-konva | Ready-made pan, zoom and layers | Its scene graph isn't built for raster masks; the hit canvas and pixel ratio get in the way at 40 MP |
| Fabric.js | Rich free-drawing | Heavy and object-oriented; exporting the mask at native resolution is awkward |
| tldraw / Excalidraw | Polished | Vector whiteboards, not raster editors |

Details:
- **Selection (as built):** an ordered list of ops (rectangle, ellipse, freehand stroke; each add or subtract) in image pixels, turned into a one-byte-per-pixel mask by plain TypeScript (pixel-centre rule, no canvas anti-aliasing). Only the changed region is recomputed while dragging, and undo/redo replay the list. The on-screen highlight and the uploaded PNG come from the same bytes.
- **Pointer Events** cover mouse, pen and touch.
- **The overlay** draws the mask canvas tinted at 45% opacity above the image.

## Backend language & framework
| Option | Pros | Cons |
|---|---|---|
| ✅ **Python 3.12 + FastAPI** | NumPy, SciPy and Pillow give exact array maths and `distance_transform_edt`; hypothesis gives property tests; every AI SDK is first-class; async support | A second language beside TypeScript |
| Node + sharp | One language | sharp (libvips) is excellent for resizing but awkward for per-pixel masked maths and exact assertions; array maths in JS is weaker |
| Go | Single binary, fast | Weak image-maths ecosystem |
| No backend (call the AI from the browser) | Simplest | **Exposes the API key**; compositing in the canvas isn't exact. Rejected. |

## Image processing
| Need | Pick | Notes |
|---|---|---|
| Decode, encode, EXIF, ICC | **Pillow** (+ `pillow-heif` later for HEIC) | `ImageOps.exif_transpose`; `Image.MAX_IMAGE_PIXELS` for bomb protection; keep `info["icc_profile"]` |
| Pixel maths & compositing | **NumPy** + **SciPy** (`ndimage.distance_transform_edt`, `binary_dilation`) | Deterministic. opencv-python-headless is an alternative but too large a dependency for these few needs. |
| Resizing | Pillow `LANCZOS` | Applies only to crop and model I/O, never to preserved pixels |

| Geometric validation (rev 2) | **scikit-image** (`phase_cross_correlation`, `structural_similarity`) + **opencv-python-headless** (ORB/AKAZE, `estimateAffinePartial2D`/RANSAC, `findHomography`, `warpAffine`) | OpenCV is now justified by the feature matching. It replaces nothing else. |

## AI integration, prompts, credentials (rev 2)
| Need | Pick | Alternatives considered |
|---|---|---|
| Provider SDKs | Official `openai` and `google-genai` Python SDKs, with a client built per request from the user's key | Raw HTTP: rejected (more code, no benefit); LiteLLM: rejected (its image-edit coverage is weaker and it adds a layer) |
| Prompt management | **Jinja2 templates in `prompts/`**, versioned in git, plus snapshot tests | A prompt-management SaaS (overkill); hard-coded f-strings (untestable variants) |
| Account connection | **BYOK header**, key in browser memory or opt-in localStorage | OAuth with a consumer subscription: not available for image editing (see [J](J-account-connection.md)); server-side encrypted key storage: needs accounts and a DB, rejected |

## Mask representation
| Option | Verdict |
|---|---|
| ✅ **8-bit greyscale PNG at native resolution** (0 or 255, thresholded at 128 on the server) | Unambiguous, lossless, small (masks compress about 100:1) |
| Vector strokes sent to the server | Rasterisation on the server could differ from the overlay the user saw. Rejected for the MVP. |
| RLE / COCO polygons | Unnecessary |

## Storage & temporary files
✅ **No persistent storage.** Uploads stay in memory (temp files only if more than 25 MB), and results stay in the in-memory job store with a 10-minute TTL. The browser keeps version history (IndexedDB persistence is a Should). If we ever need multiple instances, the result store moves to Redis or S3 with a 1-hour lifecycle rule, but only then.

## Async processing
| Option | Verdict |
|---|---|
| ✅ **In-process asyncio tasks + polling** | Fits one instance with zero infrastructure |
| Celery/RQ + Redis | Needed only for multiple instances or long queues |
| SSE/WebSocket push | Polling every 1.5 s is good enough for jobs that take 10–60 s |

## Deployment
| Option | Pros | Cons |
|---|---|---|
| ✅ **Fly.io or Render: one always-on small instance, Docker** | One container serves the SPA and the API; in-memory jobs are safe; ~$5–10/month | No scale-to-zero (fine) |
| Google Cloud Run | Scale-to-zero | Multiple instances and CPU throttling after the response break in-memory jobs unless max-instances=1 and CPU is always allocated, which removes most of its benefit |
| Vercel/Netlify (frontend) + serverless functions | Free tier | Function time limits and payload limits (about 4.5–6 MB) are too small for photos |
| VPS (Hetzner etc.) | Cheapest | You maintain the OS and TLS yourself |

## Dev & test tooling
- **Python:** `uv` (environments and lockfile), `ruff` (lint and format), `mypy`, `pytest`, `hypothesis`, `respx` (HTTP mocking for providers).
- **Web:** `pnpm`, ESLint + Prettier, **Vitest** (stroke and mask logic), **Playwright** (E2E with a fake provider).
- **CI:** GitHub Actions runs lint, tests and the Docker build. Docker Compose is used for local dev.
- **Security of secrets:** the provider key lives only in a server environment variable or the platform's secret store; `.env` is git-ignored.
