"""Shared dataclasses for the agentic engine.

The engine is generic — NOTHING in this file mentions plans, prices,
churn, or any specific business domain. All domain vocabulary
(position names, fate buckets, world parameters) lives inside a
PopulationRecipe that the architect produces from the user's
decision string at runtime.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal, Optional

# ============================================================
#  Architect output — population structure + decision vocabulary
# ============================================================


@dataclass
class CommunitySpec:
    name: str
    rough_share: float
    ideology: str


@dataclass
class AxisSpec:
    name: str
    # "boolean" is a first-class type for is_*/has_*/can_* style axes.
    # It is sampled with the "bernoulli" dist (single param p in 0..1)
    # and yields a Python bool in axis_values.
    type: Literal["continuous", "ordinal", "categorical", "boolean"]
    dist: Literal[
        "lognormal", "normal", "beta", "categorical", "uniform",
        "bernoulli",
    ]
    params: dict[str, Any]
    by_community: dict[str, dict[str, Any]] = field(default_factory=dict)
    rationale: str = ""


@dataclass
class CorrelationSpec:
    a: str
    b: str
    rho: float
    rationale: str = ""


@dataclass
class VariantSpec:
    """One variant the architect proposes for this decision.

    `world_params` is opaque to the engine — it's whatever the
    architect declares the world looks like under THIS treatment.
    The economics deriver and the decide prompt both receive it
    verbatim; the agent reasons about it as ground truth.

    `available_choices` is a subset of recipe.position_space. The
    decide prompt presents only these to the agent (e.g. if a
    variant removes the Pro plan, "stays_on_pro" is unavailable).
    """
    name: str
    decision_text: str
    world_params: dict[str, Any]
    available_choices: list[str] = field(default_factory=list)


@dataclass
class PopulationRecipe:
    """The architect's full output. Contains EVERYTHING the engine
    needs to run any number of variants for this decision.

    decision_type is a free-text tag the architect picks (e.g.
    "pricing_change", "feature_default", "policy_change"). The
    economics dispatcher uses it to choose a deriver; unknown
    tags fall back to the generic deriver.

    position_space is the universal outcome vocabulary across
    all variants of this decision. Different VARIANTS may make
    different subsets available (via available_choices) but
    cross-variant comparison happens in this shared vocabulary,
    further normalized to fate_buckets for delta reports.

    loss_fate names the one fate bucket that means "we lost this
    user" — the comparator uses it for the headline "net loss
    delta" output, so a judge can ask one universal question
    across any decision: did this treatment cost us users?
    """
    decision: str
    decision_type: str
    communities: list[CommunitySpec]
    axes: list[AxisSpec]
    correlations: list[CorrelationSpec] = field(default_factory=list)
    backstory_hooks: list[str] = field(default_factory=list)
    position_space: list[str] = field(default_factory=list)
    fate_buckets: list[str] = field(default_factory=list)
    position_to_fate: dict[str, str] = field(default_factory=dict)
    loss_fate: str = ""
    variants: list[VariantSpec] = field(default_factory=list)


# ============================================================
#  Per-agent: seed (sampler output) + runtime state
# ============================================================


@dataclass
class AgentSeed:
    id: int
    community: str
    axis_values: dict[str, Any]
    backstory_hook: str
    economics_facts: dict[str, Any]   # set per-variant by the economics deriver


@dataclass
class Position:
    """Discrete commitment + confidence. NOT a softmax."""
    choice: str
    confidence: float


@dataclass
class MemoryEvent:
    round: int
    kind: Literal[
        "own_position", "received_message",
        "research_result", "research_failed", "system",
    ]
    content: str


# ============================================================
#  Per-round: actions and messages
# ============================================================


ActionType = Literal[
    "persuade", "broadcast", "research", "reconsider", "hold",
]


@dataclass
class Action:
    type: ActionType
    args: dict[str, Any]
    position: Position
    reasoning: str


@dataclass
class Message:
    round: int
    from_id: int
    to_id: Optional[int]
    to_community: Optional[str]
    content: str


# ============================================================
#  Runtime: the engine works against this, not a Scenario class
# ============================================================


@dataclass
class RunConfig:
    """Bundles the recipe + the variant being run + the per-decision
    economics deriver. Passed everywhere the orchestrator/agent
    /synthesizer need scenario-level context.

    derive_facts(community, axis_values, world_params) -> dict
    """
    recipe: PopulationRecipe
    variant: VariantSpec
    derive_facts: Any   # Callable; typing-light to avoid import cycles
