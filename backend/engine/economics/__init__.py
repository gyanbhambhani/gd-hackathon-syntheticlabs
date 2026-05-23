"""Pluggable ground-truth derivers.

The engine is GENERIC. Different business decisions have different
notions of "ground truth" — a pricing change has bills, a feature
launch has workflow fit, a policy change has eligibility, etc.
Each decision_type dispatches to its own deriver here. Unknown
decision types fall back to the generic deriver, which simply
exposes the sampled axis values + the architect-declared world
parameters as structured facts.

Rule (unchanged from v1): if a number appears in an agent's
prompt, it must trace back to a function in this package OR
to the sampler. The agent never invents numbers.
"""

from __future__ import annotations

from typing import Any, Callable

from . import generic, pricing

# Registry of derivers keyed by decision_type tag. The architect
# picks the tag; new tags are added here as new domains appear.
# Unknown tags fall through to `generic.derive`.
_DERIVERS: dict[str, Callable] = {
    "pricing_change": pricing.derive,
    "pricing_removal": pricing.derive,
    "tier_restructure": pricing.derive,
    "price_increase": pricing.derive,
}


def derive_facts(
    decision_type: str,
    community: str,
    axis_values: dict[str, Any],
    world_params: dict[str, Any],
) -> dict[str, Any]:
    """Compute the ground-truth facts for ONE agent under ONE variant.

    Always includes the generic structure (sampled axes + world
    params) so the agent always has the basics. Decision-type
    derivers ADD computed facts on top (e.g. bills for pricing).
    """
    base = generic.derive(community, axis_values, world_params)
    extra_fn = _DERIVERS.get(decision_type)
    if extra_fn is not None and extra_fn is not generic.derive:
        try:
            extra = extra_fn(community, axis_values, world_params)
            base["derived"] = extra
        except Exception as e:
            base["derived"] = {"error": f"{decision_type} deriver failed: {e}"}
    return base


def get_deriver(decision_type: str) -> Callable:
    """Returns a (community, axes, world) -> facts callable for
    a given decision_type. Used by run.py to bake the deriver
    into the RunConfig."""
    extra = _DERIVERS.get(decision_type)
    if extra is None or extra is generic.derive:
        return generic.derive

    def composed(community, axis_values, world_params):
        return derive_facts(
            decision_type, community, axis_values, world_params,
        )
    return composed
