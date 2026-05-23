"""LAYER 1 — Population Architect (decision -> full recipe).

This is the genericity hinge. The architect takes ONE plain-English
business decision and produces EVERYTHING the engine needs to
simulate it:

  • communities + axes + correlations + backstory_hooks (population
    structure)
  • decision_type (free tag the economics dispatcher reads)
  • position_space (the OUTCOME vocabulary for this decision)
  • fate_buckets (universal labels for cross-variant comparison)
  • position_to_fate (mapping from positions to fates)
  • loss_fate (which fate means "we lost the user")
  • variants (the natural treatments to A/B against each other,
    each with its own world_params and available_choices)

There is NO scenario file per use case. The architect designs
the whole thing in one Gemini call. New decision → new
vocabulary → coherent run, with zero code changes downstream.
"""

from __future__ import annotations

from typing import Any

from .types import (
    AxisSpec, CommunitySpec, CorrelationSpec, PopulationRecipe,
    VariantSpec,
)


ARCHITECT_PROMPT = """You are the POPULATION ARCHITECT for a \
synthetic A/B testbed. A user has typed a business decision they \
want to test. Your job: produce a single JSON document that fully \
configures a simulation of that decision, so code downstream can \
sample distinct agents, run multiple variants against the same \
population, and produce a delta report.

THE USER'S DECISION:
{decision}

Reason briefly (in your head) about:
  • WHO is affected by this decision — the actual market structure.
  • WHAT they could realistically DO in response (the outcome \
vocabulary). This is decision-specific. For a pricing change, \
outcomes look like {{stays_on_paid, downgrades, churns}}. For a \
feature-default-on, outcomes look like {{welcomes, tolerates, \
disables, complains_publicly, switches_tools}}. INVENT THE \
VOCABULARY THAT FITS THIS DECISION — do not assume pricing.
  • WHAT FATES this rolls up to — the universal labels we use to \
compare variants. Usually 2-4 buckets like \
{{retained, lost, neutral}} or {{adopts, exits, neutral}}.
  • WHAT NATURAL VARIANTS the company should compare (typically \
the status-quo + the proposed change + one alternative). Each \
variant gets its own world parameters — the parametric facts the \
agent will reason about.

Then output ONLY this JSON, nothing else:

{{
  "decision_type": "<short snake_case tag — e.g. pricing_change, \
feature_default, policy_change, tier_restructure, ux_change. New \
tags are fine; unknown tags fall back to generic economics.>",

  "communities": [
    {{"name": "<snake_case>", "rough_share": <0..1>,
      "ideology": "<one line: who they are, what they value>"}}
  ],

  "axes": [
    {{"name": "<snake_case>",
      "type": "continuous" | "ordinal" | "categorical" | "boolean",
      "dist": "lognormal" | "normal" | "beta" | "uniform" \
| "categorical" | "bernoulli",
      "params": {{...defaults...}},
      "by_community": {{"<community>": {{...overrides...}}}},
      "rationale": "<why this axis matters here>"}}
  ],

  "correlations": [
    {{"a": "<axis>", "b": "<axis>", "rho": <-1..1>,
      "rationale": "<why>"}}
  ],

  "backstory_hooks": [
    "<short specific evocative seed phrase, 6-12 words>"
  ],

  "position_space": [
    "<snake_case outcome name>", "..."
  ],

  "fate_buckets": [
    "<universal label for cross-variant comparison>", "..."
  ],

  "position_to_fate": {{
    "<position>": "<fate>", "..."
  }},

  "loss_fate": "<the single fate name that means 'we lost the user'>",

  "variants": [
    {{
      "name": "<snake_case>",
      "decision_text": "<full sentence: what's actually being done \
in this variant. agents see this verbatim>",
      "world_params": {{
        ...whatever parametric facts the agent needs to reason \
about this variant...
      }},
      "available_choices": [
        "<subset of position_space available in THIS variant>"
      ]
    }}
  ]
}}

RULES:
  • PRICING decisions: ALWAYS include axes named EXACTLY \
"monthly_budget_usd" and "monthly_token_demand_M" so the pricing \
deriver can compute bills. Variants' world_params SHOULD include \
"plans" {{name -> {{price_usd_per_mo, cap_M_tokens}}}} and \
"available_plans".
  • FEATURE / POLICY decisions: design axes that capture the \
relevant user characteristics for this decision (e.g. \
meetings_per_week, privacy_sensitivity, team_size). variant's \
world_params capture the rule change (e.g. "default_state": \
"on", "data_uploaded_to_cloud": true).
  • AXES TYPED CORRECTLY:
      - Continuous numeric (budget, hours, sensitivity): \
type="continuous", dist="lognormal"/"normal"/"beta"/"uniform" \
with the appropriate params (mu/sigma, mean/stddev, alpha/beta/scale, \
low/high).
      - Boolean / yes-no facts (is_student, has_corporate_email, \
uses_competitor, will_renew): type="boolean", dist="bernoulli", \
params={{"p": <0..1 base rate>}}. Use by_community to vary the \
rate per community (e.g. is_student → {{"p": 0.05}} default but \
{{"p": 0.9}} for community "verified_students"). DO NOT use \
"categorical" with empty levels for booleans — it will produce \
null values. ALWAYS use type="boolean" + dist="bernoulli".
      - Multi-level categorical (tier_used, region): \
type="categorical", dist="categorical", \
params={{"levels": [...], "weights": [...]}}. Levels MUST be a \
non-empty list of strings.
      - Whenever you name an axis with is_*/has_*/can_*/will_*/\
should_*/uses_*/owns_*/wants_*/needs_* — it MUST be type="boolean".
  • If the decision hinges on a specific user property (e.g. \
"student plan" → is_student, "enterprise plan" → has_company_card, \
"family plan" → has_family_size>1), make that property an axis. \
Don't bury it inside community ideology.
  • position_space must contain ONE option per realistic agent \
response. Cover the full range — including the "complain but \
don't leave" middle and the "happily adopt" upside, not just \
churn vs stay.
  • fate_buckets should be smaller than position_space (typically \
3-4). Multiple positions can map to the same fate.
  • Variants: design 2-4 of them. Include the STATUS QUO (no \
change) as the baseline — this is critical for delta math.
  • backstory_hooks: 30-50, specific and distinct. Examples: \
"team just bought a competitor", "still on a 2-year hardware \
budget cycle", "burned by a price hike last year". Do NOT use \
generic placeholders.
"""


def parse_recipe(data: dict, decision: str) -> PopulationRecipe:
    """Defensive parsing — any malformed field falls back to a
    sensible default so a partial architect output still runs."""
    communities: list[CommunitySpec] = []
    for c in data.get("communities", []) or []:
        try:
            communities.append(CommunitySpec(
                name=str(c["name"]),
                rough_share=float(c.get("rough_share", 0)),
                ideology=str(c.get("ideology", "")),
            ))
        except (KeyError, TypeError, ValueError):
            continue

    axes: list[AxisSpec] = []
    for a in data.get("axes", []) or []:
        try:
            axes.append(AxisSpec(
                name=str(a["name"]),
                type=str(a.get("type", "continuous")),
                dist=str(a.get("dist", "normal")),
                params=dict(a.get("params", {})),
                by_community=dict(a.get("by_community", {})),
                rationale=str(a.get("rationale", "")),
            ))
        except (KeyError, TypeError, ValueError):
            continue

    correlations: list[CorrelationSpec] = []
    for c in data.get("correlations", []) or []:
        try:
            correlations.append(CorrelationSpec(
                a=str(c["a"]), b=str(c["b"]),
                rho=float(c.get("rho", 0)),
                rationale=str(c.get("rationale", "")),
            ))
        except (KeyError, TypeError, ValueError):
            continue

    hooks = [
        str(h) for h in (data.get("backstory_hooks", []) or [])
        if isinstance(h, str) and h.strip()
    ]

    position_space = [
        str(p) for p in (data.get("position_space", []) or [])
        if isinstance(p, str) and p.strip()
    ]
    fate_buckets = [
        str(f) for f in (data.get("fate_buckets", []) or [])
        if isinstance(f, str) and f.strip()
    ]

    raw_p2f = data.get("position_to_fate", {}) or {}
    position_to_fate: dict[str, str] = {}
    if isinstance(raw_p2f, dict):
        for p, f in raw_p2f.items():
            if not isinstance(p, str) or not isinstance(f, str):
                continue
            position_to_fate[p] = f

    loss_fate = str(data.get("loss_fate", "") or "")
    if loss_fate and loss_fate not in fate_buckets:
        # tolerant: accept the loss fate even if missing from list
        fate_buckets.append(loss_fate)

    variants: list[VariantSpec] = []
    for v in data.get("variants", []) or []:
        if not isinstance(v, dict):
            continue
        try:
            available = v.get("available_choices") or position_space
            available = [
                c for c in available
                if isinstance(c, str) and c in position_space
            ]
            if not available:
                available = list(position_space)
            variants.append(VariantSpec(
                name=str(v["name"]),
                decision_text=str(v.get("decision_text", decision)),
                world_params=dict(v.get("world_params", {})),
                available_choices=available,
            ))
        except (KeyError, TypeError, ValueError):
            continue

    decision_type = str(data.get("decision_type", "generic"))

    return PopulationRecipe(
        decision=decision,
        decision_type=decision_type,
        communities=communities,
        axes=axes,
        correlations=correlations,
        backstory_hooks=hooks,
        position_space=position_space,
        fate_buckets=fate_buckets,
        position_to_fate=position_to_fate,
        loss_fate=loss_fate,
        variants=variants,
    )


async def design(decision: str, brain) -> PopulationRecipe:
    prompt = ARCHITECT_PROMPT.format(decision=decision)
    data = await brain.decide(prompt)
    return parse_recipe(data, decision)


def recipe_to_dict(recipe: PopulationRecipe) -> dict:
    """JSON-safe serialization for the trace output."""
    return {
        "decision": recipe.decision,
        "decision_type": recipe.decision_type,
        "communities": [
            {"name": c.name, "rough_share": c.rough_share,
             "ideology": c.ideology}
            for c in recipe.communities
        ],
        "axes": [
            {"name": a.name, "type": a.type, "dist": a.dist,
             "params": a.params, "by_community": a.by_community,
             "rationale": a.rationale}
            for a in recipe.axes
        ],
        "correlations": [
            {"a": c.a, "b": c.b, "rho": c.rho, "rationale": c.rationale}
            for c in recipe.correlations
        ],
        "backstory_hooks": recipe.backstory_hooks,
        "position_space": recipe.position_space,
        "fate_buckets": recipe.fate_buckets,
        "position_to_fate": recipe.position_to_fate,
        "loss_fate": recipe.loss_fate,
        "variants": [
            {
                "name": v.name,
                "decision_text": v.decision_text,
                "world_params": v.world_params,
                "available_choices": v.available_choices,
            }
            for v in recipe.variants
        ],
    }


def validate(recipe: PopulationRecipe) -> list[str]:
    """Return a list of problems with the recipe. Empty list = OK.
    Run.py prints these as warnings before the run so the user
    can see what the architect did or didn't deliver."""
    problems: list[str] = []
    if not recipe.communities:
        problems.append("no communities defined")
    if not recipe.axes:
        problems.append("no axes defined")
    if not recipe.position_space:
        problems.append("position_space is empty (no outcome vocabulary)")
    if not recipe.fate_buckets:
        problems.append("fate_buckets is empty (no universal labels)")
    if not recipe.variants:
        problems.append("no variants — nothing to compare")
    elif len(recipe.variants) < 2:
        problems.append(
            "only 1 variant — comparator needs at least 2 for deltas"
        )
    if not recipe.loss_fate:
        problems.append("loss_fate is unset (delta headlines will be vague)")
    # check position_to_fate completeness
    missing_maps = [
        p for p in recipe.position_space
        if p not in recipe.position_to_fate
    ]
    if missing_maps:
        problems.append(
            f"position_to_fate missing entries for: {missing_maps}"
        )
    unknown_fates = [
        f for p, f in recipe.position_to_fate.items()
        if f not in recipe.fate_buckets
    ]
    if unknown_fates:
        problems.append(
            f"position_to_fate references unknown fates: {unknown_fates}"
        )
    return problems
