"""Entrypoint: decision -> architect -> sampler -> comparator -> trace.

The whole pipeline is GENERIC. You type a decision; the architect
designs the population structure, the outcome vocabulary, the
fate buckets, and the variants. The sampler instantiates distinct
agents. The comparator runs the variants on the SAME population
and emits deltas. Zero per-decision code required.

Usage:
  python run.py --decision "Anthropic removes the Pro plan"
  python run.py --decision "Make AI note-taking on by default"
  python run.py --decision "Charge for API access we currently give away"
  python run.py --mock --n 12 --no-synth      # offline smoke
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import random
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from engine import architect, comparator, diversity, economics, sampler
from engine.architect import recipe_to_dict, validate
from engine.gemini import Gemini, MockGemini
from engine.types import (
    AxisSpec, CommunitySpec, PopulationRecipe, VariantSpec,
)


DEFAULT_DECISION = (
    "Anthropic is removing the Pro plan ($20/mo). Only Free and Max "
    "remain available."
)


def load_dotenv_safe() -> None:
    try:
        from dotenv import load_dotenv

        load_dotenv(Path(__file__).resolve().parent / ".env")
    except Exception:
        pass


def _mock_recipe(decision: str) -> PopulationRecipe:
    """Canned recipe for --mock so the pipeline runs without API."""
    return PopulationRecipe(
        decision=decision,
        decision_type="generic",
        communities=[
            CommunitySpec("group_a", 0.50, "first group"),
            CommunitySpec("group_b", 0.50, "second group"),
        ],
        axes=[
            AxisSpec(
                "primary_axis", "continuous", "lognormal",
                {"mu": 1.0, "sigma": 1.0}, {}, "main variation",
            ),
            AxisSpec(
                "secondary_axis", "continuous", "beta",
                {"alpha": 2.0, "beta": 2.0, "scale": 1.0}, {}, "personality",
            ),
        ],
        correlations=[],
        backstory_hooks=[f"mock backstory {i}" for i in range(40)],
        position_space=["accept", "neutral", "reject"],
        fate_buckets=["wins_user", "neutral_user", "loses_user"],
        position_to_fate={
            "accept": "wins_user",
            "neutral": "neutral_user",
            "reject": "loses_user",
        },
        loss_fate="loses_user",
        variants=[
            VariantSpec("status_quo", "no change",
                        {"state": "baseline"}, ["accept", "neutral", "reject"]),
            VariantSpec("treatment", "make the change",
                        {"state": "changed"}, ["accept", "neutral", "reject"]),
        ],
    )


async def main(args) -> None:
    load_dotenv_safe()

    if args.mock:
        brain = MockGemini()
        print("[brain] MockGemini (offline)", file=sys.stderr)
    else:
        api_key = os.environ.get("GEMINI_API_KEY", "").strip()
        if not api_key:
            raise SystemExit(
                "GEMINI_API_KEY missing. Put it in backend/.env "
                "or use --mock."
            )
        model = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash")
        brain = Gemini(api_key=api_key, model=model, verbose=args.verbose)
        print(f"[brain] Gemini live ({model})", file=sys.stderr)

    rng = random.Random(args.seed)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    t0 = time.time()

    # ============================================================
    #  PHASE 1 — Architect: decision -> full recipe
    # ============================================================
    print(f"\n=== PHASE 1 — Architect designing recipe ===")
    print(f"DECISION: {args.decision}")
    if args.mock:
        recipe = _mock_recipe(args.decision)
    else:
        recipe = await architect.design(args.decision, brain)

    problems = validate(recipe)
    print(
        f"\n  decision_type:  {recipe.decision_type}\n"
        f"  communities:    {len(recipe.communities)}\n"
        f"  axes:           {len(recipe.axes)}\n"
        f"  position_space: {recipe.position_space}\n"
        f"  fate_buckets:   {recipe.fate_buckets}\n"
        f"  loss_fate:      '{recipe.loss_fate}'\n"
        f"  variants:       {[v.name for v in recipe.variants]}\n"
        f"  backstory_hooks: {len(recipe.backstory_hooks)}"
    )
    if problems:
        print("  ⚠ recipe validation issues:")
        for p in problems:
            print(f"     - {p}")
        if any("no variants" in p or "only 1 variant" in p for p in problems):
            raise SystemExit("Cannot run without at least 2 variants.")
        if not recipe.position_space:
            raise SystemExit("Cannot run without a position_space.")
    else:
        print("  recipe looks complete")

    if args.verbose:
        print("\n  Variants:")
        for v in recipe.variants:
            print(f"    - {v.name}: {v.decision_text}")
            print(f"      available: {v.available_choices}")
            print(f"      world: {v.world_params}")

    # ============================================================
    #  PHASE 2 — Sampler: recipe -> AgentSeeds (CODE, not LLM)
    # ============================================================
    print(f"\n=== PHASE 2 — Sampling {args.n} agents ===")
    derive_facts = economics.get_deriver(recipe.decision_type)
    baseline_world = (
        recipe.variants[0].world_params if recipe.variants else {}
    )
    seeds = sampler.instantiate(
        recipe, args.n, derive_facts, baseline_world, rng,
    )
    print(f"  sampled {len(seeds)} agents")
    if args.verbose:
        for s in seeds[:5]:
            print(
                f"   agent#{s.id:>2} {s.community:<22}"
                f" hook={s.backstory_hook!r}"
            )
            print(f"      axes={s.axis_values}")

    # ============================================================
    #  PHASE 3 — Diversity self-check
    # ============================================================
    print(f"\n=== PHASE 3 — Diversity self-check ===")
    div = diversity.measure(seeds, recipe)
    print(
        f"  communities populated: "
        f"{div['communities_populated']}/{len(recipe.communities)}"
    )
    print(
        f"  unique backstory hooks: {div['unique_backstory_hooks']}"
        f"/{div['n']} (ratio {div['unique_backstory_ratio']})"
    )
    for axis_name, s in div["axis_stats"].items():
        if "mean" in s:
            print(
                f"  axis {axis_name}: mean={s['mean']} "
                f"stdev={s['stdev']} cv={s.get('coef_of_variation')}"
            )
        else:
            print(
                f"  axis {axis_name}: distinct={s.get('distinct')} "
                f"top={s.get('top')}"
            )
    if div["flags"]:
        print(f"  ⚠ FLAGS: {div['flags']}")
    else:
        print("  no diversity flags — population looks healthy")

    # ============================================================
    #  PHASE 4 — Comparator: variants on SAME seeds
    # ============================================================
    print(
        f"\n=== PHASE 4 — Running {len(recipe.variants)} variants "
        f"on the same population ==="
    )
    result = await comparator.run_variants(
        recipe, seeds, derive_facts, brain,
        rounds=args.rounds, concurrency=args.concurrency,
        synthesize=not args.no_synth,
        verbose=args.verbose,
    )

    elapsed = time.time() - t0
    out = {
        "decision": args.decision,
        "elapsed_seconds": round(elapsed, 2),
        "gemini_calls": getattr(brain, "calls", 0),
        "gemini_decide_calls": getattr(brain, "decide_calls", 0),
        "gemini_search_calls": getattr(brain, "search_calls", 0),
        "recipe": recipe_to_dict(recipe),
        "recipe_validation_issues": problems,
        "population_diversity": div,
        "variants": [t.to_dict() for t in result["variants"]],
        "deltas": result["deltas"],
        "final_recommendation": result.get("final_recommendation"),
    }
    out_path = out_dir / "comparison.json"
    out_path.write_text(json.dumps(out, indent=2))
    print(f"\n[saved] {out_path}")
    print(
        f"[elapsed] {elapsed:.1f}s   "
        f"[gemini_calls] {getattr(brain, 'calls', 0)}"
    )

    # Headline deltas — universal output regardless of decision
    print(f"\n=== HEADLINE DELTAS (loss_fate='{recipe.loss_fate}') ===")
    for d in result["deltas"]:
        net = d.get("net_loss_delta", 0) or 0
        sign = "+" if net >= 0 else ""
        print(
            f"  {d['from']} -> {d['to']}:  "
            f"net '{d['loss_fate']}' delta = {sign}{net}"
        )
        print(f"    fate_delta: {d['fate_delta']}")
        for sm in d["segment_movements"][:6]:
            print(f"    {sm['community']}: {sm['movements']}")
        if d["named_movers"]:
            print(f"    {len(d['named_movers'])} named mover(s):")
            for m in d["named_movers"][:5]:
                print(
                    f"      agent#{m['agent_id']} ({m['community']}): "
                    f"{m['before_fate']} -> {m['after_fate']}"
                )
                print(
                    f"        before_choice={m['before_choice']!r}  "
                    f"after_choice={m['after_choice']!r}  "
                    f"hook={m['backstory']!r}"
                )

    rec = result.get("final_recommendation")
    if rec and not rec.get("error"):
        print("\n=== EXECUTIVE RECOMMENDATION ===")
        print(f"  pick:       {rec.get('pick')!r} "
              f"(action={rec.get('action')!r}, "
              f"confidence={rec.get('confidence')!r})")
        print(f"  headline:   {rec.get('headline')}")
        print(f"  rationale:  {rec.get('rationale')}")
        if rec.get("do_not_ship"):
            print(f"  do_not_ship: {rec['do_not_ship']!r}")
        if rec.get("killer_quote"):
            print(f"  quote:      {rec['killer_quote']!r}")
    elif rec and rec.get("error"):
        print(f"\n[judge] {rec['error']}")

    for vt in result["variants"]:
        verdict = vt.verdict
        if not verdict or "error" in verdict:
            continue
        print(f"\n=== VERDICT — variant '{vt.run_cfg.variant.name}' ===")
        print(
            f"  emergent_insight: "
            f"{verdict.get('emergent_insight', '(missing)')}"
        )
        for seg in verdict.get("segments", []) or []:
            print(
                f"  • {seg.get('name')} [{seg.get('risk')}]: "
                f"{seg.get('summary', '')[:160]}"
            )
        if verdict.get("fate_breakdown"):
            print(f"  fate_breakdown: {verdict['fate_breakdown']}")


def cli() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--decision", default=DEFAULT_DECISION)
    p.add_argument("--n", type=int, default=15)
    p.add_argument("--rounds", type=int, default=3)
    p.add_argument("--seed", type=int, default=7)
    p.add_argument("--concurrency", type=int, default=4)
    p.add_argument("--mock", action="store_true")
    p.add_argument(
        "--no-synth", action="store_true",
        help="skip the per-variant synthesizer call",
    )
    p.add_argument("--verbose", action="store_true")
    p.add_argument("--out-dir", default="runs")
    args = p.parse_args()
    asyncio.run(main(args))


if __name__ == "__main__":
    cli()
