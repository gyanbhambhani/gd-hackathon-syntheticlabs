"""The spec's make-or-break check: a message sent by agent A in
round 1 must be visible in agent B's decide prompt in round 2.

Uses MockGemini with a responder that scripts:
  • round 1: agent A persuades agent B with a unique tracer.
  • round 2: BEFORE answering, we capture B's full prompt and
    assert the tracer appears.

The recipe is built inline — no scenarios package needed.
"""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from engine import economics                     # noqa: E402
from engine.gemini import MockGemini             # noqa: E402
from engine.orchestrator import run_engine       # noqa: E402
from engine.types import (                       # noqa: E402
    AgentSeed, AxisSpec, CommunitySpec,
    PopulationRecipe, RunConfig, VariantSpec,
)

TRACER = "**TRACER-7H3X**: my agency burns 200M tokens monthly"


def make_seed(i: int, community: str, demand: float, budget: int) -> AgentSeed:
    axes = {
        "monthly_token_demand_M": demand,
        "monthly_budget_usd": budget,
        "loyalty": 0.5,
    }
    plans_world = {
        "plans": {
            "free": {"price_usd_per_mo": 0, "cap_M_tokens": 1.0},
            "max":  {"price_usd_per_mo": 200, "cap_M_tokens": 250.0},
        },
        "available_plans": ["free", "max"],
    }
    return AgentSeed(
        id=i,
        community=community,
        axis_values=axes,
        backstory_hook=f"seed{i}",
        economics_facts=economics.derive_facts(
            "pricing_change", community, axes, plans_world,
        ),
    )


def make_recipe() -> PopulationRecipe:
    return PopulationRecipe(
        decision="Test: remove the Pro plan",
        decision_type="pricing_change",
        communities=[CommunitySpec("vibe_coders", 1.0, "test")],
        axes=[
            AxisSpec("monthly_token_demand_M", "continuous", "lognormal",
                     {"mu": 2.0, "sigma": 1.0}, {}, ""),
            AxisSpec("monthly_budget_usd", "continuous", "lognormal",
                     {"mu": 3.0, "sigma": 1.0}, {}, ""),
            AxisSpec("loyalty", "continuous", "beta",
                     {"alpha": 2.5, "beta": 2.5, "scale": 1.0}, {}, ""),
        ],
        correlations=[],
        backstory_hooks=[f"hook{i}" for i in range(20)],
        position_space=["free", "max", "churn"],
        fate_buckets=["retained", "lost"],
        position_to_fate={
            "free": "retained", "max": "retained", "churn": "lost",
        },
        loss_fate="lost",
        variants=[
            VariantSpec(
                name="remove_pro",
                decision_text="Pro plan is gone. Free or Max only.",
                world_params={
                    "plans": {
                        "free": {"price_usd_per_mo": 0, "cap_M_tokens": 1.0},
                        "max": {"price_usd_per_mo": 200, "cap_M_tokens": 250.0},
                    },
                    "available_plans": ["free", "max"],
                },
                available_choices=["free", "max", "churn"],
            ),
        ],
    )


async def main() -> None:
    recipe = make_recipe()
    variant = recipe.variants[0]
    run_cfg = RunConfig(
        recipe=recipe,
        variant=variant,
        derive_facts=economics.get_deriver(recipe.decision_type),
    )

    seeds = [
        make_seed(0, "vibe_coders", 5.0, 20),
        make_seed(1, "vibe_coders", 10.0, 20),
        make_seed(2, "vibe_coders", 50.0, 20),
    ]

    captured_b_prompts: list[str] = []

    def responder(prompt: str):
        # Round 1: A persuades B with the tracer. B holds. C holds.
        # Round 2: capture B's prompt; everyone holds.
        if "agent #0" in prompt:
            if "agent#0 broadcast" not in prompt and \
               "I chose" not in prompt:
                return {
                    "action": "persuade",
                    "args": {"target_id": 1, "argument": TRACER},
                    "current_position": {
                        "choice": "free", "confidence": 0.5,
                    },
                    "reasoning": "test: send tracer to B",
                }
        if "agent #1" in prompt:
            captured_b_prompts.append(prompt)
        return {
            "action": "hold",
            "args": {},
            "current_position": {
                "choice": "free", "confidence": 0.5,
            },
            "reasoning": "(test hold)",
        }

    brain = MockGemini()
    brain.register_responder(responder)

    trace, _ = await run_engine(
        seeds, run_cfg, brain,
        rounds=2, concurrency=3, verbose=True,
    )

    # ASSERTIONS
    assert len(captured_b_prompts) == 2, (
        f"expected 2 prompts for agent#1, got {len(captured_b_prompts)}"
    )
    assert TRACER not in captured_b_prompts[0], (
        "round 1 prompt for B contained tracer — that means the "
        "message was applied to memory BEFORE B's first decide call, "
        "which violates the round contract."
    )
    assert TRACER in captured_b_prompts[1], (
        "ROUND 2 PROMPT FOR B DOES NOT CONTAIN THE TRACER. "
        "Messages are not landing in downstream prompts.\n\n"
        f"Round 2 prompt for B was:\n{captured_b_prompts[1][:1500]}"
    )

    r1 = trace.to_dict()["rounds"][0]
    assert any(
        m["from"] == 0 and m["to"] == 1 and TRACER in m["content"]
        for m in r1["messages"]
    ), "no persuade message from A to B with tracer was recorded"

    print()
    print("=" * 60)
    print("PASS — message from agent A landed in agent B's round-2 prompt.")
    print("=" * 60)
    print()
    print("Round 2 B-prompt excerpt (the tracer):")
    idx = captured_b_prompts[1].find(TRACER)
    print(captured_b_prompts[1][max(0, idx - 80):idx + 120])


if __name__ == "__main__":
    asyncio.run(main())
