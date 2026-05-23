"""LAYER 3 — Comparator. Same population, multiple variants, deltas.

FULLY GENERIC. Uses recipe.position_to_fate and recipe.loss_fate
to compute universal-vocabulary deltas. No hardcoded fate names.
"""

from __future__ import annotations

import copy
from collections import Counter
from typing import Any

from .orchestrator import run_engine
from .trace import Trace
from .types import AgentSeed, PopulationRecipe, RunConfig, VariantSpec


def _fate_of(choice: str | None, recipe: PopulationRecipe) -> str:
    """Project a position onto the recipe's universal fate
    vocabulary. Unknown / None choices fall back to a synthetic
    'unknown' so they don't silently collapse into a real bucket."""
    if choice is None:
        return "unknown"
    return recipe.position_to_fate.get(choice, "unknown")


def _fate_counts(
    trace: Trace, recipe: PopulationRecipe
) -> Counter:
    return Counter(
        _fate_of(p["choice"], recipe)
        for p in trace.final_positions()
    )


def _segment_movements(
    baseline: Trace,
    variant: Trace,
    recipe: PopulationRecipe,
) -> list[dict]:
    base_by_id = {
        p["agent_id"]: p for p in baseline.final_positions()
    }
    var_by_id = {
        p["agent_id"]: p for p in variant.final_positions()
    }
    by_community: dict[str, dict[str, int]] = {}
    for agent in baseline._agents:
        aid = agent["id"]
        community = agent["community"]
        before = _fate_of(base_by_id.get(aid, {}).get("choice"), recipe)
        after = _fate_of(var_by_id.get(aid, {}).get("choice"), recipe)
        if before == after:
            continue
        bucket = by_community.setdefault(community, {})
        key = f"{before}__to__{after}"
        bucket[key] = bucket.get(key, 0) + 1
    return [
        {"community": c, "movements": m}
        for c, m in by_community.items()
    ]


def _named_movers(
    baseline: Trace,
    variant: Trace,
    recipe: PopulationRecipe,
) -> list[dict]:
    """Specific agents whose fate changed between variants. Demo
    gold — point at one on stage."""
    base_by_id = {
        p["agent_id"]: p for p in baseline.final_positions()
    }
    var_by_id = {
        p["agent_id"]: p for p in variant.final_positions()
    }
    movers = []
    for agent in baseline._agents:
        aid = agent["id"]
        before_pos = base_by_id.get(aid, {})
        after_pos = var_by_id.get(aid, {})
        before = _fate_of(before_pos.get("choice"), recipe)
        after = _fate_of(after_pos.get("choice"), recipe)
        if before == after:
            continue
        movers.append({
            "agent_id": aid,
            "community": agent["community"],
            "axes_summary": agent.get("axis_values", {}),
            "backstory": agent.get("backstory_hook", "")[:120],
            "before_choice": before_pos.get("choice"),
            "after_choice": after_pos.get("choice"),
            "before_fate": before,
            "after_fate": after,
        })
    return movers


def _compute_delta(
    baseline: Trace,
    variant: Trace,
    recipe: PopulationRecipe,
) -> dict[str, Any]:
    base_fates = _fate_counts(baseline, recipe)
    var_fates = _fate_counts(variant, recipe)
    all_fates = (
        set(recipe.fate_buckets)
        | set(base_fates) | set(var_fates)
    )
    fate_delta = {
        k: var_fates.get(k, 0) - base_fates.get(k, 0)
        for k in all_fates
    }
    headline_delta = None
    if recipe.loss_fate:
        headline_delta = fate_delta.get(recipe.loss_fate, 0)
    return {
        "from": baseline.run_cfg.variant.name,
        "to": variant.run_cfg.variant.name,
        "baseline_fates": dict(base_fates),
        "variant_fates": dict(var_fates),
        "fate_delta": fate_delta,
        "loss_fate": recipe.loss_fate,
        "net_loss_delta": headline_delta,
        "segment_movements": _segment_movements(
            baseline, variant, recipe,
        ),
        "named_movers": _named_movers(
            baseline, variant, recipe,
        ),
    }


async def run_variants(
    recipe: PopulationRecipe,
    seeds: list[AgentSeed],
    derive_facts,
    brain,
    *,
    rounds: int = 3,
    concurrency: int = 4,
    synthesize: bool = True,
    verbose: bool = False,
) -> dict[str, Any]:
    """Run each variant in the recipe against the SAME seeds.
    First variant is baseline; subsequent are compared to it.

    derive_facts(community, axis_values, world_params) -> dict —
    the economics deriver chosen for this recipe's decision_type.
    """
    variant_traces: list[Trace] = []
    for v in recipe.variants:
        if verbose:
            print(f"[comparator] running variant: {v.name}")
        run_cfg = RunConfig(
            recipe=recipe,
            variant=v,
            derive_facts=derive_facts,
        )
        run_seeds: list[AgentSeed] = []
        for s in seeds:
            sc = copy.deepcopy(s)
            sc.economics_facts = derive_facts(
                sc.community, sc.axis_values, v.world_params,
            )
            run_seeds.append(sc)

        trace, _ = await run_engine(
            run_seeds, run_cfg, brain,
            rounds=rounds, concurrency=concurrency, verbose=verbose,
        )
        if synthesize:
            from .synthesizer import synthesize as synth
            try:
                trace.verdict = await synth(trace, brain)
            except Exception as e:
                trace.verdict = {"error": f"synth failed: {e}"}
        variant_traces.append(trace)

    deltas: list[dict] = []
    if len(variant_traces) >= 2:
        baseline = variant_traces[0]
        for vt in variant_traces[1:]:
            deltas.append(_compute_delta(baseline, vt, recipe))

    final_recommendation: dict | None = None
    if synthesize and len(variant_traces) >= 2:
        # One opinionated cross-variant call. The judge sees every
        # variant's results side-by-side and MUST commit to one pick.
        from .judge import judge_decision
        try:
            final_recommendation = await judge_decision(
                recipe, variant_traces, deltas, brain,
            )
        except Exception as e:
            final_recommendation = {"error": f"judge raised: {e}"}

    return {
        "variants": variant_traces,
        "deltas": deltas,
        "final_recommendation": final_recommendation,
    }
