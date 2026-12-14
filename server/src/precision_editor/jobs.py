"""In-memory jobs. Nothing is written to disk and everything expires."""

from __future__ import annotations

import asyncio
import logging
import secrets
import time
from collections import defaultdict, deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

from .errors import EditError
from .pipeline import EditOutcome

log = logging.getLogger("precision_editor")


@dataclass
class Job:
    id: str
    status: str = "queued"  # queued | running | done | failed
    stage: str = "queued"  # queued | preparing | editing | retrying | checking
    outcome: EditOutcome | None = None
    error: EditError | None = None
    finished_at: float | None = None
    task: asyncio.Task | None = field(default=None, repr=False)


class JobStore:
    def __init__(self, ttl_s: float = 600, max_active: int = 8, max_kept: int = 40, clock=time.monotonic):
        self.ttl_s, self.max_active, self.max_kept, self._clock = ttl_s, max_active, max_kept, clock
        self._jobs: dict[str, Job] = {}

    def start(self, work: Callable[[Callable[[str], None]], Awaitable[EditOutcome]]) -> Job:
        self.sweep()
        if sum(j.finished_at is None for j in self._jobs.values()) >= self.max_active:
            raise EditError("busy")
        finished = sorted((j for j in self._jobs.values() if j.finished_at is not None), key=lambda j: j.finished_at)
        for j in finished[: max(0, len(self._jobs) - self.max_kept + 1)]:
            del self._jobs[j.id]
        job = Job(secrets.token_urlsafe(18))  # unguessable: the id is what grants access to the result
        self._jobs[job.id] = job
        job.task = asyncio.create_task(self._run(job, work))
        return job

    async def _run(self, job: Job, work) -> None:
        def stage(s: str) -> None:
            job.status, job.stage = "running", s
        try:
            job.outcome = await work(stage)
            job.status = "done"
        except EditError as e:
            job.error, job.status = e, "failed"
        except Exception as e:  # noqa: BLE001
            # Type only: a message or traceback could carry request data.
            log.error("job failed: %s", type(e).__name__)
            job.error, job.status = EditError("internal"), "failed"
        finally:
            job.finished_at = self._clock()
            job.task = None  # releases the closure, and with it the key and the photo

    def get(self, job_id: str) -> Job:
        self.sweep()
        if job_id not in self._jobs:
            raise EditError("not_found")
        return self._jobs[job_id]

    def delete(self, job_id: str) -> None:
        job = self.get(job_id)
        if job.task:
            job.task.cancel()
        self._jobs.pop(job_id, None)

    def sweep(self) -> None:
        cutoff = self._clock() - self.ttl_s
        for jid in [j.id for j in self._jobs.values() if j.finished_at is not None and j.finished_at <= cutoff]:
            del self._jobs[jid]


class RateLimiter:
    def __init__(self, limit: int, window_s: float = 60, clock=time.monotonic):
        self.limit, self.window_s, self._clock = limit, window_s, clock
        self._hits: dict[str, deque] = defaultdict(deque)

    def check(self, who: str) -> None:
        now = self._clock()
        for k in [k for k, q in self._hits.items() if q and q[-1] <= now - self.window_s]:
            del self._hits[k]
        q = self._hits[who]
        while q and q[0] <= now - self.window_s:
            q.popleft()
        if len(q) >= self.limit:
            raise EditError("rate_limited")
        q.append(now)
