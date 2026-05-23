"""Final cross-variant Gemini pass: the executive verdict.

One call that sees EVERY variant's results side-by-side and is forced
to make a clear, opinionated recommendation. Toss-ups are explicitly
disallowed by the prompt — the judge picks one variant (or "hold the
baseline") and defends it.

Decoupled from `synthesize` because that pass is per-variant and
focuses on segment risk; this pass is cross-variant and focuses on
the executive decision.

Fully generic — uses recipe.position_space, fate_buckets, variants,
and the live deltas. No hardcoded labels.
"""

from __future__ import annotations

import json
from typing import Any

from .trace import Trace
from .types import PopulationRecipe


def _variant_summary(
    trace: Trace,
    recipe: PopulationRecipe,
) -> dict[str, Any]:
    """Compact, judge-friendly per-variant summary."""
    cfg = trace.run_cfg
    finals = trace.final_positions()
    choice_counts: dict[str, int] = {}
    for p in finals:
        c = p.get("choice") or "unknown"
        choice_counts[c] = choice_counts.get(c, 0) + 1

    fate_counts: dict[str, int] = {}
    for p in finals:
        c = p.get("choice")
        f = (
            recipe.position_to_fate.get(c, "unknown")
            if c else "unknown"
        )
        fate_counts[f] = fate_counts.get(f, 0) + 1

    verdict_payload = None
    if trace.verdict and isinstance(trace.verdict, dict):
        if "error" in trace.verdict:
            verdict_payload = {"error": trace.verdict["error"]}
        else:
            v = trace.verdict
            verdict_payload = {
                "emergent_insight": v.get("emergent_insight"),
                "segments": [
                    {
                        "name": s.get("name"),
                        "risk": s.get("risk"),
                        "summary": s.get("summary", "")[:200],
                    }
                    for s in (v.get("segments") or [])
                ],
                "killlist": v.get("killlist"),
            }

    return {
        "name": cfg.variant.name,
        "decision_text": cfg.variant.decision_text,
        "available_choices": list(cfg.variant.available_choices),
        "world_params": cfg.variant.world_params,
        "choice_counts": choice_counts,
        "fate_counts": fate_counts,
        "verdict": verdict_payload,
    }


JUDGE_PROMPT = """You are the CEO's executive advisor. You have a \
synthetic population's full reaction to a real decision and you MUST \
deliver a clear, unhedged recommendation. The team will act on what \
you write.

THE DECISION ON THE TABLE:
{decision}

UNIVERSAL OUTCOME VOCABULARY (use these verbatim, never invent):
  • position_space (choices agents could make): {position_space}
  • fate_buckets (universal labels for cross-variant comparison): \
{fate_buckets}
  • position -> fate map: {position_to_fate}
  • the fate that means "we lost this user": {loss_fate!r}

VARIANTS THE COMPARATOR RAN ON THE SAME POPULATION (n={n} agents):
{variant_summaries}

CROSS-VARIANT DELTAS (baseline -> variant, raw counts out of n={n}):
{deltas}

NAMED MOVERS (specific synthetic agents whose fate changed between \
baseline and the variant — these are the people who flipped):
{named_movers}

YOUR JOB:
Pick ONE option from this set: {pick_options}.
"{baseline_name}" means "do not change anything; keep the baseline".

HARD RULES:
1. NO toss-ups. NO "either could work". NO "it depends". You MUST \
commit to one option.
2. Use ONLY the recipe's vocabulary above for any label.
3. Justify in the numbers — cite specific fate counts, named-mover \
agent IDs, or message-driven insights.
4. Confidence is "high" when the gap is unambiguous; "medium" when \
the gap is real but the population is small or the cohorts are \
divided. NEVER "low" — if you'd say low, switch to "medium" and \
explain the risk in `risks_accepted`.
5. If a variant is actively harmful (more {loss_fate!r} than \
baseline AND no offsetting upside), name it in `do_not_ship`. \
Otherwise leave that field empty.
6. `headline` must be a single sentence ≤14 words, in the form of a \
command ("Ship X.", "Hold the line.", "Kill the Y proposal.").

Output ONLY this JSON object (no prose, no markdown):
{{
  "pick": "<one of {pick_options}>",
  "action": "ship|hold|kill",
  "headline": "<≤14-word imperative>",
  "rationale": "<2-4 sentence paragraph defending the pick with \
specific numbers, named mover agent IDs if relevant, and the \
mechanism, not vibes>",
  "tradeoffs_accepted": [
    "<short bullet, what we're knowingly giving up>",
    "..."
  ],
  "risks_accepted": [
    "<short bullet, what could go wrong even with this pick>",
    "..."
  ],
  "do_not_ship": "<variant name to actively avoid, or empty string>",
  "killer_quote": "<one direct quote from an agent message or a \
1-sentence summary that makes the case>",
  "confidence": "high|medium",
  "expected_fate_breakdown": {{ {fate_breakdown_template} }}
}}
"""


def _named_movers_summary(deltas: list[dict]) -> list[dict]:
    """Trim named_movers to what the judge actually needs."""
    out = []
    for d in deltas:
        for m in (d.get("named_movers") or [])[:6]:
            out.append({
                "variant": d.get("to"),
                "agent_id": m.get("agent_id"),
                "community": m.get("community"),
                "before_choice": m.get("before_choice"),
                "after_choice": m.get("after_choice"),
                "before_fate": m.get("before_fate"),
                "after_fate": m.get("after_fate"),
                "backstory": m.get("backstory"),
            })
    return out


async def judge_decision(
    recipe: PopulationRecipe,
    variant_traces: list[Trace],
    deltas: list[dict],
    brain,
) -> dict[str, Any]:
    """Run the executive judge. Returns the structured recommendation
    or `{"error": "..."}` if the model misbehaved."""
    if not variant_traces:
        return {"error": "no variants to judge"}

    baseline_name = variant_traces[0].run_cfg.variant.name
    pick_options = [t.run_cfg.variant.name for t in variant_traces]

    summaries = [_variant_summary(t, recipe) for t in variant_traces]
    n = variant_traces[0].n

    fate_template = ", ".join(
        f'"{f}": <int>' for f in recipe.fate_buckets
    ) or '"<fate>": <int>'

    # Slim deltas to what the judge needs (drop redundant fields).
    slim_deltas = [
        {
            "from": d.get("from"),
            "to": d.get("to"),
            "baseline_fates": d.get("baseline_fates"),
            "variant_fates": d.get("variant_fates"),
            "fate_delta": d.get("fate_delta"),
            "net_loss_delta": d.get("net_loss_delta"),
            "loss_fate": d.get("loss_fate"),
            "segment_movements": d.get("segment_movements"),
        }
        for d in deltas
    ]

    prompt = JUDGE_PROMPT.format(
        decision=recipe.decision,
        position_space=", ".join(recipe.position_space),
        fate_buckets=", ".join(recipe.fate_buckets),
        position_to_fate=json.dumps(recipe.position_to_fate),
        loss_fate=recipe.loss_fate or "loss",
        n=n,
        variant_summaries=json.dumps(summaries, indent=2),
        deltas=json.dumps(slim_deltas, indent=2),
        named_movers=json.dumps(_named_movers_summary(deltas)),
        pick_options=json.dumps(pick_options),
        baseline_name=baseline_name,
        fate_breakdown_template=fate_template,
    )

    try:
        raw = await brain.decide(prompt)
    except Exception as e:
        return {"error": f"judge call failed: {e}"}

    # Hard-validate the pick against the actual options so a
    # hallucinated variant name never reaches the frontend.
    pick = raw.get("pick")
    if pick not in pick_options:
        return {
            "error": (
                f"judge returned pick={pick!r} which is not one of "
                f"{pick_options}"
            ),
            "raw": raw,
        }
    if raw.get("action") not in {"ship", "hold", "kill"}:
        raw["action"] = "hold" if pick == baseline_name else "ship"
    if raw.get("confidence") not in {"high", "medium"}:
        raw["confidence"] = "medium"
    do_not_ship = raw.get("do_not_ship") or ""
    if do_not_ship and do_not_ship not in pick_options:
        # Silently drop a bogus do_not_ship — never crash the demo.
        raw["do_not_ship"] = ""
    raw["baseline"] = baseline_name
    raw["is_baseline"] = pick == baseline_name
    return raw
