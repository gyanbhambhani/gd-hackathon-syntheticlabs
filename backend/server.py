"""HTTP server that runs `run.py` live and streams progress.

The frontend POSTs to /api/run with `{decision, n, rounds, mock,
no_synth, seed, concurrency}` and receives an ndjson stream of progress
events terminating in a `complete` event carrying the full
comparison.json. No file is written to disk by the run; the server
deletes its scratch out-dir when finished.

Run with:
    backend/.venv/bin/uvicorn backend.server:app --reload --port 8000

or just:
    backend/.venv/bin/python backend/server.py
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import shutil
import sys
import tempfile
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, AsyncIterator

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field


HERE = Path(__file__).resolve().parent
PROJECT_ROOT = HERE.parent
RUN_PY = HERE / "run.py"
PY_EXE = HERE / ".venv" / "bin" / "python"
if not PY_EXE.exists():
    PY_EXE = Path(sys.executable)

# Persisted run history lives here. Survives server restarts and
# browser refreshes; the frontend hydrates from this directory on
# mount and lazy-loads individual traces on click.
HISTORY_DIR = HERE / "runs" / "_history"
HISTORY_DIR.mkdir(parents=True, exist_ok=True)


def _slug(s: str, maxlen: int = 50) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "_", s).strip("_").lower()
    return s[:maxlen] or "run"


def _summarize_trace(trace: dict) -> dict[str, Any]:
    """Lightweight metadata for the history list (no full trace)."""
    rec = trace.get("final_recommendation") or {}
    headline: str | None = None
    pick: str | None = None
    action: str | None = None
    if isinstance(rec, dict) and "headline" in rec:
        headline = rec.get("headline")
        pick = rec.get("pick")
        action = rec.get("action")
    n_variants = len(trace.get("variants") or [])
    n_agents = 0
    variants = trace.get("variants") or []
    if variants:
        meta = variants[0].get("meta") or {}
        n_agents = int(meta.get("n") or 0)
    return {
        "decision": trace.get("decision", ""),
        "decision_type": (trace.get("recipe") or {}).get(
            "decision_type", ""
        ),
        "n_agents": n_agents,
        "n_variants": n_variants,
        "headline": headline,
        "pick": pick,
        "action": action,
        "elapsed_seconds": trace.get("elapsed_seconds"),
        "gemini_calls": trace.get("gemini_calls"),
    }


def _history_file(id_: str) -> Path:
    # Defensive — never let an id navigate outside HISTORY_DIR.
    if not re.fullmatch(r"[a-zA-Z0-9_.\-]+", id_):
        raise HTTPException(status_code=400, detail="bad id")
    p = (HISTORY_DIR / f"{id_}.json").resolve()
    if HISTORY_DIR.resolve() not in p.parents:
        raise HTTPException(status_code=400, detail="bad id")
    return p


def _save_trace(trace: dict, job_id: str, decision: str) -> dict[str, Any]:
    """Write the comparison.json to HISTORY_DIR and return its
    list-item metadata. Filenames embed the timestamp so they sort
    chronologically in the filesystem too."""
    now = datetime.now(timezone.utc)
    ts = now.strftime("%Y%m%d_%H%M%S")
    saved_id = f"{ts}_{job_id}_{_slug(decision)}"
    path = HISTORY_DIR / f"{saved_id}.json"
    path.write_text(json.dumps(trace, indent=2))
    return {
        "id": saved_id,
        "ran_at_iso": now.isoformat(),
        "ran_at_ms": int(now.timestamp() * 1000),
        "saved_path": str(path),
        **_summarize_trace(trace),
    }


app = FastAPI(title="synthetic-lab backend")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # localhost demo; tighten before public deploy
    allow_methods=["*"],
    allow_headers=["*"],
)


class RunRequest(BaseModel):
    decision: str = Field(..., min_length=4)
    n: int = Field(10, ge=2, le=60)
    rounds: int = Field(2, ge=1, le=6)
    seed: int = 7
    # Concurrency is the number of in-flight Gemini calls within a
    # single round. Higher = faster as long as the model tier allows.
    concurrency: int = Field(8, ge=1, le=24)
    mock: bool = False
    no_synth: bool = True


def _ndjson(event: str, **payload) -> bytes:
    return (json.dumps({"type": event, **payload}) + "\n").encode("utf-8")


async def _run_pipeline(req: RunRequest) -> AsyncIterator[bytes]:
    job_id = uuid.uuid4().hex[:8]
    out_dir = Path(tempfile.mkdtemp(prefix=f"synlab_{job_id}_"))
    try:
        yield _ndjson(
            "start",
            job_id=job_id,
            decision=req.decision,
            n=req.n,
            rounds=req.rounds,
            mock=req.mock,
            no_synth=req.no_synth,
        )

        cmd = [
            str(PY_EXE),
            str(RUN_PY),
            "--decision", req.decision,
            "--n", str(req.n),
            "--rounds", str(req.rounds),
            "--seed", str(req.seed),
            "--concurrency", str(req.concurrency),
            "--out-dir", str(out_dir),
        ]
        if req.mock:
            cmd.append("--mock")
        if req.no_synth:
            cmd.append("--no-synth")

        env = os.environ.copy()
        env.setdefault("PYTHONUNBUFFERED", "1")

        proc = await asyncio.create_subprocess_exec(
            *cmd,
            cwd=str(HERE),
            env=env,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
        assert proc.stdout is not None

        # Heartbeat keeps proxies / browsers from buffering or timing
        # out long quiet windows during Gemini calls. We use
        # asyncio.wait (not wait_for) on a single readline task so that
        # the task survives a heartbeat timeout instead of being
        # cancelled, which would crash the generator.
        loop = asyncio.get_event_loop()
        start = loop.time()
        last_yield = start
        read_task: asyncio.Task[bytes] = asyncio.create_task(
            proc.stdout.readline()
        )

        try:
            while True:
                done, _ = await asyncio.wait(
                    {read_task},
                    timeout=10.0,
                    return_when=asyncio.FIRST_COMPLETED,
                )
                if not done:
                    now = loop.time()
                    yield _ndjson(
                        "heartbeat",
                        elapsed=round(now - last_yield, 1),
                        total=round(now - start, 1),
                    )
                    continue
                try:
                    raw = read_task.result()
                except Exception as e:
                    yield _ndjson(
                        "error",
                        message=f"stdout read failed: {e}",
                    )
                    break
                if not raw:
                    break
                line = raw.decode("utf-8", errors="replace").rstrip("\n")
                if line:
                    yield _ndjson("log", line=line)
                last_yield = loop.time()
                read_task = asyncio.create_task(proc.stdout.readline())
        finally:
            if not read_task.done():
                read_task.cancel()

        rc = await proc.wait()

        comp_path = out_dir / "comparison.json"
        if rc != 0:
            yield _ndjson(
                "error",
                message=(
                    f"run.py exited with code {rc}. "
                    "See the log lines above."
                ),
                exit_code=rc,
            )
            return

        if not comp_path.exists():
            yield _ndjson(
                "error",
                message=(
                    "run.py exited 0 but no comparison.json was written."
                ),
            )
            return

        try:
            trace = json.loads(comp_path.read_text())
        except Exception as e:
            yield _ndjson(
                "error",
                message=f"failed to parse comparison.json: {e}",
            )
            return

        # Persist to history BEFORE emitting `complete` so a client
        # crash between events never loses the result.
        try:
            saved_meta = _save_trace(trace, job_id, req.decision)
            yield _ndjson("saved", **saved_meta)
        except Exception as e:
            yield _ndjson(
                "warning",
                message=f"history save failed: {e}",
            )
            saved_meta = {}

        yield _ndjson("complete", trace=trace, saved=saved_meta)
    finally:
        shutil.rmtree(out_dir, ignore_errors=True)


@app.get("/api/health")
async def health() -> dict:
    return {
        "ok": True,
        "python": str(PY_EXE),
        "run_py": str(RUN_PY),
        "has_gemini_key": bool(os.environ.get("GEMINI_API_KEY", "").strip()),
        "history_dir": str(HISTORY_DIR),
    }


@app.post("/api/run")
async def run(req: RunRequest) -> StreamingResponse:
    return StreamingResponse(
        _run_pipeline(req),
        media_type="application/x-ndjson",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/history")
async def save_history(trace: dict[str, Any]) -> JSONResponse:
    """Persist a trace to disk that the frontend already has in memory.

    Used as a rescue valve for runs that completed BEFORE persistent
    history was wired up — drag the active trace through this endpoint
    and it lands in the history dir like any other run.
    """
    if not isinstance(trace, dict) or "decision" not in trace:
        raise HTTPException(status_code=400, detail="not a trace")
    decision = str(trace.get("decision", "saved_run"))
    job_id = uuid.uuid4().hex[:8]
    meta = _save_trace(trace, job_id, decision)
    return JSONResponse(meta)


@app.get("/api/history")
async def list_history() -> JSONResponse:
    """Lightweight metadata for every persisted run, newest first."""
    items: list[dict[str, Any]] = []
    for path in HISTORY_DIR.glob("*.json"):
        try:
            trace = json.loads(path.read_text())
        except Exception as e:
            items.append({
                "id": path.stem,
                "ran_at_iso": datetime.fromtimestamp(
                    path.stat().st_mtime, tz=timezone.utc,
                ).isoformat(),
                "ran_at_ms": int(path.stat().st_mtime * 1000),
                "saved_path": str(path),
                "error": f"unparseable trace: {e}",
                "decision": path.stem,
                "decision_type": "",
                "n_agents": 0,
                "n_variants": 0,
            })
            continue
        items.append({
            "id": path.stem,
            "ran_at_iso": datetime.fromtimestamp(
                path.stat().st_mtime, tz=timezone.utc,
            ).isoformat(),
            "ran_at_ms": int(path.stat().st_mtime * 1000),
            "saved_path": str(path),
            **_summarize_trace(trace),
        })
    items.sort(key=lambda x: x.get("ran_at_ms", 0), reverse=True)
    return JSONResponse({"items": items})


@app.get("/api/history/{id}")
async def get_history_item(id: str) -> JSONResponse:
    """Full trace JSON for one persisted run."""
    p = _history_file(id)
    if not p.exists():
        raise HTTPException(status_code=404, detail="not found")
    try:
        return JSONResponse(json.loads(p.read_text()))
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"failed to parse {p.name}: {e}",
        ) from e


@app.delete("/api/history/{id}")
async def delete_history_item(id: str) -> dict:
    p = _history_file(id)
    if not p.exists():
        raise HTTPException(status_code=404, detail="not found")
    p.unlink()
    return {"ok": True, "deleted": id}


@app.delete("/api/history")
async def clear_history() -> dict:
    """Delete every persisted run. Bundled samples in src/data/ are
    untouched; this only nukes backend/runs/_history."""
    removed = 0
    for path in HISTORY_DIR.glob("*.json"):
        try:
            path.unlink()
            removed += 1
        except Exception:
            continue
    return {"ok": True, "removed": removed}


def cli() -> None:
    import uvicorn

    p = argparse.ArgumentParser()
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8000)
    p.add_argument("--reload", action="store_true")
    args = p.parse_args()

    # Load .env so GEMINI_API_KEY is picked up automatically.
    try:
        from dotenv import load_dotenv

        load_dotenv(HERE / ".env")
    except Exception:
        pass

    uvicorn.run(
        "backend.server:app" if args.reload else app,
        host=args.host,
        port=args.port,
        reload=args.reload,
    )


if __name__ == "__main__":
    cli()
