"""Gemini async client wrapper + a Mock for offline development.

Two surfaces:
  • decide(prompt) -> dict   (JSON-mode, the agent's decision call)
  • search(question) -> str  (google_search-grounded, real fact lookup)

The two are separate because JSON-mode and tool use cannot be
combined in one call: when the model uses google_search it
returns text + grounding metadata, not strict JSON. The agent's
decide call therefore selects `research(question)` as its action;
the orchestrator then runs a separate `search` call and writes the
result into the agent's memory for the NEXT round.

MockGemini mirrors the interface so the engine can be tested
offline. Scripted actions can be queued per-agent-per-round.
"""

from __future__ import annotations

import asyncio
import json
import re
import sys
from typing import Any, Optional


def _strip_json_fences(text: str) -> str:
    return re.sub(r"```json|```", "", text).strip()


class Gemini:
    """Real Gemini client. Async. Retries on transient failure."""

    def __init__(
        self,
        api_key: str,
        model: str = "gemini-3.5-flash",
        verbose: bool = False,
    ) -> None:
        from google import genai

        self._genai = genai
        from google.genai import types

        self._types = types
        self.client = genai.Client(api_key=api_key)
        self.model = model
        self.verbose = verbose
        self.calls = 0
        self.decide_calls = 0
        self.search_calls = 0

    async def decide(
        self,
        prompt: str,
        *,
        max_tries: int = 3,
        max_output_tokens: int = 16384,
    ) -> dict:
        """JSON-mode call. Returns the parsed dict.

        max_output_tokens defaults high because the architect's
        recipe can be ~10KB of JSON (communities, axes, hooks,
        variants, world_params). Agent decide calls produce a
        few hundred bytes so the high cap is free for them.
        """
        cfg = self._types.GenerateContentConfig(
            response_mime_type="application/json",
            temperature=0.7,
            max_output_tokens=max_output_tokens,
        )
        text = await self._call(prompt, cfg, max_tries=max_tries)
        self.decide_calls += 1
        try:
            return json.loads(_strip_json_fences(text))
        except Exception as e:
            # Dump the full raw response to a debug file so the
            # caller can diagnose schema/truncation issues without
            # rerunning the call and burning more API.
            try:
                from pathlib import Path

                dbg = Path("runs/_debug_last_bad_json.txt")
                dbg.parent.mkdir(parents=True, exist_ok=True)
                dbg.write_text(text)
                hint = f" (full raw saved to {dbg})"
            except Exception:
                hint = ""
            raise RuntimeError(
                f"Gemini decide returned non-JSON: {e}{hint}\n"
                f"raw_head: {text[:300]}\n"
                f"raw_tail: {text[-300:]}"
            ) from e

    async def search(self, question: str, *, max_tries: int = 2) -> str:
        """Grounded web search via google_search tool. Returns the
        model's text answer; grounding metadata is discarded for
        now (we treat the answer as a researched fact)."""
        cfg = self._types.GenerateContentConfig(
            tools=[
                self._types.Tool(
                    google_search=self._types.GoogleSearch()
                )
            ],
            temperature=0.5,
        )
        prompt = (
            f"Look up this question and give a SHORT factual answer "
            f"(1-3 sentences), citing specific numbers or names "
            f"if you find them.\nQuestion: {question}"
        )
        text = await self._call(prompt, cfg, max_tries=max_tries)
        self.search_calls += 1
        return text.strip()

    async def _call(
        self,
        prompt: str,
        cfg: Any,
        *,
        max_tries: int,
    ) -> str:
        # Tight backoff — start at 0.4s and cap at 4s. Paid tiers
        # almost never hit rate limits at typical concurrency; if you
        # do start hitting them, bump these back up.
        delay = 0.4
        last_err: Optional[Exception] = None
        for attempt in range(max_tries):
            try:
                resp = await self.client.aio.models.generate_content(
                    model=self.model,
                    contents=prompt,
                    config=cfg,
                )
                self.calls += 1
                text = (resp.text or "").strip()
                if not text:
                    raise ValueError("empty response")
                return text
            except Exception as e:
                last_err = e
                if self.verbose:
                    print(
                        f"  [gemini retry {attempt + 1}/{max_tries}]"
                        f" {type(e).__name__}: {e}",
                        file=sys.stderr,
                    )
                await asyncio.sleep(delay)
                delay = min(delay * 2, 4.0)
        raise RuntimeError(f"Gemini call failed: {last_err}")


class MockGemini:
    """Deterministic, offline brain. Two ways to drive it:

    1) Pass `scripted` = list of {agent_id, round, action_dict} so a
       given (agent, round) returns a specific action. Useful for
       the memory-landing test.
    2) Otherwise, returns a default-hold action so the engine runs
       without crashing.

    For `search`, always returns a canned string keyed on the
    question — deterministic and obviously-mock so tests stay
    legible.
    """

    def __init__(
        self,
        scripted: Optional[list[dict]] = None,
        default_choice: str = "free",
    ) -> None:
        self.scripted = list(scripted or [])
        self.default_choice = default_choice
        self.calls = 0
        self.decide_calls = 0
        self.search_calls = 0
        # State for the test harness to read which agent/round
        # called decide, in order.
        self.decide_log: list[dict] = []
        # When the harness wants to script a specific reply by
        # matching against the prompt content, it can register
        # responders here.
        self.responders: list = []

    def register_responder(self, fn) -> None:
        """fn(prompt: str) -> dict | None. Return None to defer."""
        self.responders.append(fn)

    async def decide(self, prompt: str, *, max_tries: int = 3) -> dict:
        self.calls += 1
        self.decide_calls += 1
        self.decide_log.append({"prompt_head": prompt[:200]})
        for r in self.responders:
            ans = r(prompt)
            if ans is not None:
                return ans
        if self.scripted:
            return self.scripted.pop(0)
        return {
            "action": "hold",
            "args": {},
            "current_position": {
                "choice": self.default_choice,
                "confidence": 0.5,
            },
            "reasoning": "(mock default hold)",
        }

    async def search(self, question: str, *, max_tries: int = 2) -> str:
        self.calls += 1
        self.search_calls += 1
        return f"(mock search result for: {question[:80]})"
