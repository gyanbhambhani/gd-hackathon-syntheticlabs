"""Diversity self-check — the Q&A armor.

After sampling, compute simple metrics that prove the population
is genuinely heterogeneous. If a judge asks "aren't these all
the same person?", you point at this output. If a metric is
trivially low, that's a real bug — fix the sampler or the
recipe, don't paper over it.
"""

from __future__ import annotations

import statistics
from collections import Counter
from typing import Any

from .types import AgentSeed, PopulationRecipe


def _numeric_stats(values: list[Any]) -> dict[str, Any]:
    nums = [v for v in values if isinstance(v, (int, float))]
    if len(nums) < 2:
        return {"n": len(nums), "spread": False}
    try:
        mean = statistics.mean(nums)
        stdev = statistics.stdev(nums)
        spread_ratio = stdev / abs(mean) if mean else float("inf")
    except statistics.StatisticsError:
        return {"n": len(nums), "spread": False}
    return {
        "n": len(nums),
        "mean": round(mean, 3),
        "stdev": round(stdev, 3),
        "min": round(min(nums), 3),
        "max": round(max(nums), 3),
        "coef_of_variation": (
            round(spread_ratio, 3)
            if spread_ratio != float("inf") else None
        ),
        "spread": stdev > 0,
    }


def _categorical_stats(values: list[Any]) -> dict[str, Any]:
    counts = Counter(values)
    top = counts.most_common(3)
    return {
        "distinct": len(counts),
        "top": [{"value": v, "count": c} for v, c in top],
        "spread": len(counts) > 1,
    }


def measure(
    seeds: list[AgentSeed],
    recipe: PopulationRecipe,
) -> dict[str, Any]:
    n = len(seeds)
    community_counts = Counter(s.community for s in seeds)
    hooks = [s.backstory_hook for s in seeds]
    unique_hooks = len(set(hooks))

    axis_stats: dict[str, Any] = {}
    for axis in recipe.axes:
        values = [s.axis_values.get(axis.name) for s in seeds]
        if axis.type == "continuous":
            axis_stats[axis.name] = _numeric_stats(values)
        else:
            axis_stats[axis.name] = _categorical_stats(values)

    # Health flags — easy for the demo to read
    flags = []
    if len(community_counts) < 2:
        flags.append("only one community populated")
    if unique_hooks < n * 0.7 and n > 1:
        flags.append(
            f"backstory uniqueness < 70% ({unique_hooks}/{n})"
        )
    flat_axes = [
        name for name, s in axis_stats.items()
        if not s.get("spread")
    ]
    if flat_axes:
        flags.append(f"axes with no spread: {flat_axes}")

    return {
        "n": n,
        "communities_populated": len(community_counts),
        "community_counts": dict(community_counts),
        "unique_backstory_hooks": unique_hooks,
        "unique_backstory_ratio": (
            round(unique_hooks / n, 3) if n else 0.0
        ),
        "axis_stats": axis_stats,
        "flags": flags,
    }
