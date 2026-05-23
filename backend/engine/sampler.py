"""LAYER 2 — Sampler. Pure code; no LLM.

Turns a PopulationRecipe into AgentSeeds. The sampler is now
fully generic — no Scenario class, no plans, no domain
knowledge. The economics deriver is passed in by run.py, picked
by the recipe's decision_type.
"""

from __future__ import annotations

import random
import statistics
from typing import Any, Callable

from .types import AgentSeed, AxisSpec, PopulationRecipe


_BOOL_PREFIXES = ("is_", "has_", "can_", "should_", "will_", "does_",
                  "uses_", "owns_", "wants_", "needs_")


def _looks_boolean(name: str) -> bool:
    n = name.lower()
    return n.startswith(_BOOL_PREFIXES)


def _sample_bernoulli(params: dict, rng: random.Random) -> bool:
    # Accept any of {p, prob, probability, true_rate} as the success
    # probability so a sloppy architect output still produces booleans.
    for key in ("p", "prob", "probability", "true_rate"):
        if key in params:
            try:
                p = float(params[key])
                break
            except (TypeError, ValueError):
                continue
    else:
        p = 0.5
    p = max(0.0, min(1.0, p))
    return rng.random() < p


def _sample_axis(
    axis: AxisSpec, community: str, rng: random.Random
) -> Any:
    params = dict(axis.params or {})
    params.update(axis.by_community.get(community, {}) or {})

    dist = axis.dist
    axis_type = (axis.type or "").lower()

    if dist == "lognormal":
        mu = float(params.get("mu", 0.0))
        sigma = float(params.get("sigma", 1.0))
        return round(rng.lognormvariate(mu, sigma), 3)
    if dist == "normal":
        mean = float(params.get("mean", 0.0))
        stddev = float(params.get("stddev", 1.0))
        return round(rng.gauss(mean, stddev), 3)
    if dist == "beta":
        alpha = float(params.get("alpha", 2.0))
        beta = float(params.get("beta", 2.0))
        scale = float(params.get("scale", 1.0))
        return round(rng.betavariate(alpha, beta) * scale, 3)
    if dist == "uniform":
        lo = float(params.get("low", 0.0))
        hi = float(params.get("high", 1.0))
        return round(rng.uniform(lo, hi), 3)
    if dist == "bernoulli" or axis_type == "boolean":
        return _sample_bernoulli(params, rng)
    if dist == "categorical":
        levels = params.get("levels")
        if not levels:
            # Safety net: a categorical axis with no levels is dead
            # weight. If the name looks boolean (is_student, has_team)
            # promote it to a Bernoulli so the demo doesn't render
            # `null` on the one axis the decision hinges on. Otherwise
            # accept whatever defaults the architect implied via
            # "true_rate"/"p" if present, else a coin flip.
            if _looks_boolean(axis.name) or any(
                k in params for k in ("p", "prob", "probability", "true_rate")
            ):
                return _sample_bernoulli(params, rng)
            return None
        weights = params.get("weights")
        return rng.choices(levels, weights=weights, k=1)[0]
    # Unknown dist with a boolean-looking type/name → Bernoulli rather
    # than the silent fallback gaussian that confused everyone.
    if axis_type == "boolean" or _looks_boolean(axis.name):
        return _sample_bernoulli(params, rng)
    return round(rng.gauss(0.0, 1.0), 3)


def _apply_correlations(
    seeds: list[AgentSeed], recipe: PopulationRecipe
) -> None:
    if not recipe.correlations:
        return
    for corr in recipe.correlations:
        a_vals = [
            s.axis_values.get(corr.a) for s in seeds
            if isinstance(s.axis_values.get(corr.a), (int, float))
        ]
        b_vals = [
            s.axis_values.get(corr.b) for s in seeds
            if isinstance(s.axis_values.get(corr.b), (int, float))
        ]
        if len(a_vals) < 4 or len(b_vals) < 4:
            continue
        try:
            a_mean = statistics.mean(a_vals)
            a_std = statistics.pstdev(a_vals) or 1.0
            b_mean = statistics.mean(b_vals)
            b_std = statistics.pstdev(b_vals) or 1.0
        except statistics.StatisticsError:
            continue
        rho = max(-1.0, min(1.0, corr.rho))
        for s in seeds:
            a_v = s.axis_values.get(corr.a)
            b_v = s.axis_values.get(corr.b)
            if not isinstance(a_v, (int, float)):
                continue
            if not isinstance(b_v, (int, float)):
                continue
            z_a = (a_v - a_mean) / a_std
            target = b_mean + rho * z_a * b_std
            blended = (
                (1 - abs(rho) * 0.5) * b_v
                + abs(rho) * 0.5 * target
            )
            s.axis_values[corr.b] = round(blended, 3)


def _draw_communities(
    recipe: PopulationRecipe, n: int, rng: random.Random
) -> list[str]:
    names = [c.name for c in recipe.communities]
    if not names:
        return ["default"] * n
    weights = [max(0.0001, c.rough_share) for c in recipe.communities]
    return rng.choices(names, weights=weights, k=n)


def _draw_hooks(
    recipe: PopulationRecipe, n: int, rng: random.Random
) -> list[str]:
    pool = list(recipe.backstory_hooks or [])
    rng.shuffle(pool)
    out: list[str] = []
    while len(out) < n:
        if not pool:
            pool = list(recipe.backstory_hooks or [])
            rng.shuffle(pool)
            if not pool:
                out.append("(no backstory hooks in recipe)")
                continue
        out.append(pool.pop())
    return out


def instantiate(
    recipe: PopulationRecipe,
    n: int,
    derive_facts: Callable,
    baseline_world_params: dict,
    rng: random.Random,
) -> list[AgentSeed]:
    """Sample n distinct AgentSeeds. economics_facts are computed
    against `baseline_world_params` (usually the first variant)
    — they will be re-derived per variant inside the comparator
    before each variant run."""
    communities = _draw_communities(recipe, n, rng)
    hooks = _draw_hooks(recipe, n, rng)

    seeds: list[AgentSeed] = []
    for i in range(n):
        community = communities[i]
        axis_values: dict[str, Any] = {}
        for axis in recipe.axes:
            axis_values[axis.name] = _sample_axis(axis, community, rng)
        econ = derive_facts(community, axis_values, baseline_world_params)
        seeds.append(AgentSeed(
            id=i,
            community=community,
            axis_values=axis_values,
            backstory_hook=hooks[i],
            economics_facts=econ,
        ))

    _apply_correlations(seeds, recipe)
    for s in seeds:
        s.economics_facts = derive_facts(
            s.community, s.axis_values, baseline_world_params,
        )

    return seeds
