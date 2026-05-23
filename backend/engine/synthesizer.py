"""Final Gemini pass: read the trace, return a verdict.

Fully generic. The synthesizer uses the recipe's position_space
and fate_buckets — no hardcoded labels. Different decisions get
different vocabularies, the prompt adapts.
"""

from __future__ import annotations

import json

from .trace import Trace


def _final_rows(trace: Trace) -> list[dict]:
    final = {r["agent_id"]: r for r in trace.final_positions()}
    rows = []
    for agent in trace._agents:
        aid = agent["id"]
        pos = final.get(aid, {})
        rows.append({
            "id": aid,
            "community": agent["community"],
            "backstory": agent.get("backstory_hook", "")[:80],
            "axes": agent.get("axis_values", {}),
            "final_choice": pos.get("choice"),
            "final_confidence": pos.get("confidence"),
        })
    return rows


def _key_exchanges(trace: Trace, limit: int = 40) -> list[dict]:
    all_msgs: list[dict] = []
    for r in trace._rounds:
        for m in r["messages"]:
            all_msgs.append({
                "round": r["index"],
                "from": m["from"],
                "to": m["to"],
                "community": m["community"],
                "content": m["content"][:240],
            })
    return all_msgs[:limit]


def _per_agent_arc(trace: Trace) -> list[dict]:
    arc: dict[int, list[dict]] = {}
    for r in trace._rounds:
        for p in r["positions_by_id"]:
            arc.setdefault(p["agent_id"], []).append({
                "round": r["index"],
                "choice": p["choice"],
                "confidence": p["confidence"],
            })
    return [
        {"agent_id": aid, "arc": rounds}
        for aid, rounds in arc.items()
    ]


SYNTH_PROMPT = """You are reading the FULL trace of a synthetic \
population experiment. {n} agents reacted to a decision.

THE OVERALL DECISION:
{decision}

THE SPECIFIC VARIANT YOU ARE READING:
{variant_decision}

VOCABULARY YOU MUST USE (do not invent labels):
  • position_space (the outcome choices agents could pick): \
{position_space}
  • fate_buckets (universal labels for cross-variant comparison): \
{fate_buckets}
  • position -> fate map: {position_to_fate}

PER-AGENT FINAL STATE:
{final_rows}

PER-AGENT ARC (round-by-round choice + confidence):
{arcs}

MESSAGES EXCHANGED (a slice of round/from/to/content):
{messages}

YOUR JOB:
1. Cluster these agents into 3-5 segments. Name each segment in \
plain language. Rank each by risk-of-{loss_fate} (high/med/low). \
Do not invent numbers.
2. Surface ONE non-obvious pattern that emerges from the \
MESSAGES — something a single survey would not reveal. This is \
the headline. Cite specific agent IDs or messages if possible.
3. Output a fate breakdown using the fate_buckets above. Sum \
the counts of agents whose final_choice maps to each fate.

Do NOT restate the decision. Do NOT use vocabulary outside what \
this recipe declared.

Output ONLY this JSON:
{{
  "segments": [
    {{"name": "...", "risk": "high|med|low", "summary": "..."}}
  ],
  "emergent_insight": "<one paragraph, max 60 words>",
  "killlist": ["<top risk segment>", "<2nd>", "<3rd>"],
  "fate_breakdown": {{
    {fate_breakdown_template}
  }}
}}
"""


async def synthesize(trace: Trace, brain) -> dict:
    cfg = trace.run_cfg
    rows = _final_rows(trace)
    arcs = _per_agent_arc(trace)
    msgs = _key_exchanges(trace, limit=40)
    fate_template = ", ".join(
        f'"{f}": <int>' for f in cfg.recipe.fate_buckets
    ) or '"<fate>": <int>'
    prompt = SYNTH_PROMPT.format(
        n=trace.n,
        decision=cfg.recipe.decision,
        variant_decision=cfg.variant.decision_text,
        position_space=", ".join(cfg.recipe.position_space),
        fate_buckets=", ".join(cfg.recipe.fate_buckets),
        position_to_fate=json.dumps(cfg.recipe.position_to_fate),
        loss_fate=cfg.recipe.loss_fate or "loss",
        final_rows=json.dumps(rows),
        arcs=json.dumps(arcs),
        messages=json.dumps(msgs),
        fate_breakdown_template=fate_template,
    )
    return await brain.decide(prompt)
