"""The universal fallback deriver.

For any decision_type without a specialized deriver, this is what
agents see as "ground truth": the values that were SAMPLED for
them (axis_values) and the world parameters the architect
DECLARED for this variant. No domain-specific math.

The credibility anchor still holds: every number in the agent's
prompt came from either (a) the sampler, which drew from a
declared distribution, or (b) the architect, which made the
world parameters explicit. The agent never invents numbers; it
reasons about them.

For a feature-default decision, this is exactly what you want:
the agent sees its own characteristics + what the world looks
like under this variant + does simple arithmetic in its head.
"""

from __future__ import annotations

from typing import Any


def derive(
    community: str,
    axis_values: dict[str, Any],
    world_params: dict[str, Any],
) -> dict[str, Any]:
    return {
        "your_community": community,
        "your_characteristics": axis_values,
        "world_under_this_variant": world_params,
    }
