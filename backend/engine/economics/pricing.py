"""Pricing-decision deriver.

Activates when the architect tags the decision_type as one of
the pricing tags (see economics/__init__.py registry). Reads
`world_params["plans"]` and `world_params["available_plans"]` to
compute per-plan bills/fit/utilization for the agent.

Expected world_params shape (the architect produces this):
  {
    "plans": {
       "<plan_name>": {"price_usd_per_mo": <float>, "cap_M_tokens": <float>},
       ...
    },
    "available_plans": ["<subset of plan names this variant offers>"],
    ... (variant-specific extras the agent should see)
  }

Expected axis names (the architect should use these for pricing
decisions so the math lines up): monthly_budget_usd,
monthly_token_demand_M. If they're missing, we report 0s rather
than crash — the generic facts still carry the truth.
"""

from __future__ import annotations

from typing import Any


def derive(
    community: str,
    axis_values: dict[str, Any],
    world_params: dict[str, Any],
) -> dict[str, Any]:
    demand_M = float(axis_values.get("monthly_token_demand_M", 0.0) or 0.0)
    budget = float(axis_values.get("monthly_budget_usd", 0.0) or 0.0)

    plans = world_params.get("plans") or {}
    available = world_params.get("available_plans") or list(plans.keys())

    per_plan: dict[str, Any] = {}
    for name, p in plans.items():
        price = float(p.get("price_usd_per_mo", p.get("price", 0)) or 0)
        cap = float(p.get("cap_M_tokens", p.get("cap_M", 0)) or 0)
        utilization = min(demand_M / cap, 5.0) if cap > 0 else 0.0
        overage = max(0.0, demand_M - cap) if cap > 0 else demand_M
        if budget > 0:
            stretch = round(price / budget, 2)
        else:
            stretch = float("inf") if price > 0 else 0.0
        per_plan[name] = {
            "price_usd_per_mo": price,
            "cap_M_tokens": cap,
            "available_in_this_variant": name in available,
            "fits_your_demand": cap > 0 and demand_M <= cap,
            "utilization_pct": round(utilization * 100, 1),
            "monthly_overage_M": round(overage, 2),
            "fits_your_budget": price <= budget,
            "stretches_budget_x": stretch,
        }
    return {
        "your_demand_M_tokens": round(demand_M, 2),
        "your_budget_usd": round(budget, 2),
        "plans_compared": per_plan,
    }
