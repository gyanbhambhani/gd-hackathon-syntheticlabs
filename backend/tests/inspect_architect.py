"""One-shot architect inspector. Single Gemini call, ~15 seconds.

Run me with:
  python tests/inspect_architect.py "<your decision sentence>"

Prints the full recipe and validation flags so you can judge
whether the architect designed a coherent recipe for ANY
decision, before committing to a multi-minute full run.
"""

from __future__ import annotations

import asyncio
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
except Exception:
    pass

from engine.architect import design, recipe_to_dict, validate  # noqa
from engine.gemini import Gemini                                 # noqa


async def main(decision: str) -> None:
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise SystemExit("GEMINI_API_KEY missing")
    brain = Gemini(
        api_key=api_key,
        model=os.environ.get("GEMINI_MODEL", "gemini-3.5-flash"),
        verbose=False,
    )

    print(f"DECISION: {decision}\n")
    print("Calling architect...", flush=True)
    recipe = await design(decision, brain)

    print(f"\ndecision_type: {recipe.decision_type}")
    print(f"\nCOMMUNITIES ({len(recipe.communities)}):")
    for c in recipe.communities:
        print(f"  • {c.name:<28} share={c.rough_share:.2f}  "
              f"{c.ideology[:90]}")

    print(f"\nAXES ({len(recipe.axes)}):")
    for a in recipe.axes:
        print(f"  • {a.name:<32} {a.type}/{a.dist}")
        print(f"      params: {a.params}")
        if a.by_community:
            print(f"      by_community: {a.by_community}")
        print(f"      rationale: {a.rationale}")

    print(f"\nCORRELATIONS ({len(recipe.correlations)}):")
    for c in recipe.correlations:
        print(f"  • {c.a} <-> {c.b}  rho={c.rho:+.2f}  ({c.rationale})")

    print(f"\nPOSITION SPACE ({len(recipe.position_space)}):")
    for p in recipe.position_space:
        print(f"  • {p}  -> {recipe.position_to_fate.get(p, '?')}")

    print(f"\nFATE BUCKETS ({len(recipe.fate_buckets)}):")
    for f in recipe.fate_buckets:
        marker = " (LOSS)" if f == recipe.loss_fate else ""
        print(f"  • {f}{marker}")

    print(f"\nVARIANTS ({len(recipe.variants)}):")
    for v in recipe.variants:
        print(f"  • {v.name}")
        print(f"      decision: {v.decision_text}")
        print(f"      available: {v.available_choices}")
        print(f"      world: {json.dumps(v.world_params, indent=2)}")

    print(f"\nBACKSTORY HOOKS ({len(recipe.backstory_hooks)}):")
    for i, h in enumerate(recipe.backstory_hooks[:8]):
        print(f"  - {h}")
    if len(recipe.backstory_hooks) > 8:
        print(f"  ... and {len(recipe.backstory_hooks) - 8} more")

    issues = validate(recipe)
    print(f"\nVALIDATION:")
    if issues:
        print("  ⚠ issues:")
        for p in issues:
            print(f"     - {p}")
    else:
        print("  recipe is complete and self-consistent")

    out_dir = Path("runs")
    out_dir.mkdir(exist_ok=True)
    out_path = out_dir / "last_recipe.json"
    out_path.write_text(json.dumps(recipe_to_dict(recipe), indent=2))
    print(f"\n[saved] {out_path}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("usage: python tests/inspect_architect.py "
              "\"<decision sentence>\"")
        raise SystemExit(2)
    asyncio.run(main(" ".join(sys.argv[1:])))
