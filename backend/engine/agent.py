"""The Agent: a stateful entity with bounded memory.

Each round: perceive (read memory + ground-truth facts) -> decide
(ONE Gemini call returning a JSON action + current_position).
Code reads position; code NEVER overwrites it.

The decide prompt template lives here and is UNIVERSAL — it knows
nothing about plans, churn, features, or any specific domain. All
decision-specific vocabulary (the decision text, the available
choices, the world parameters, the ground-truth facts) is
injected at format time from the RunConfig.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any, Optional

from .types import (
    Action, AgentSeed, MemoryEvent, Position, RunConfig,
)

MEMORY_WINDOW = 8
VALID_ACTIONS = {
    "persuade", "broadcast", "research", "reconsider", "hold",
}


# ============================================================
#  Universal decide prompt — no domain copy anywhere
# ============================================================


DECIDE_PROMPT = """You are agent #{id}, a {community} user in a \
synthetic population. You exist to react in character to a \
specific business decision someone is testing.

YOUR BACKSTORY HOOK: {backstory_hook}

YOUR CHARACTERISTICS (sampled from this population's distribution):
{axis_values_table}

THE BUSINESS DECISION BEING TESTED (the overall context):
{recipe_decision}

THE SPECIFIC VARIANT YOU ARE LIVING IN (one of several being \
compared against the same population):
{variant_decision}

GROUND TRUTH FOR YOUR SPECIFIC SITUATION (computed by code; you \
must reason about THESE NUMBERS, do not invent your own):
{economics_facts_pretty}

YOUR CURRENT POSITION: {current_position_str}

WHAT YOU REMEMBER (most recent first):
{memory_block}

OTHER AGENTS YOU CAN INTERACT WITH:
{other_agents_brief}

THE OUTCOMES AVAILABLE TO YOU (you must pick exactly one as \
your current_position.choice — others outside this list are NOT \
available in this variant):
{available_choices}

YOUR JOB this round: choose EXACTLY ONE action from the menu \
below, and report what you currently intend to do (your \
position).

ACTION MENU:
  • persuade — send a directed argument to ONE specific peer.
      args: {{"target_id": <agent id>, "argument": "<your line>"}}
  • broadcast — argue to your whole community at once.
      args: {{"argument": "<your line>"}}
  • research — look up a real fact about the outside world \
(competitors, alternatives, similar past events). The result \
lands in your memory for next round.
      args: {{"question": "<what to look up>"}}
  • reconsider — re-evaluate your own position without acting \
outward.
      args: {{}}
  • hold — no action this round; you can still update your \
position's confidence.
      args: {{}}

Be specific. Be in character. Speak like a real person, no \
corporate jargon. If memory has made you LESS sure, lower \
confidence. If your situation genuinely calls for changing your \
mind, change your choice — but only when the facts and what \
peers have said actually justify it.

Output ONLY this JSON, nothing else:
{{
  "action": "persuade" | "broadcast" | "research" | "reconsider" | "hold",
  "args": {{...action-specific args, may be empty {{}}...}},
  "current_position": {{
    "choice": "<one of: {available_choices}>",
    "confidence": <float 0..1>
  }},
  "reasoning": "<one short sentence in your own voice, max 24 words>"
}}
"""


# ============================================================
#  Agent + perceive/decide
# ============================================================


@dataclass
class Agent:
    seed: AgentSeed
    position: Optional[Position] = None
    memory: list[MemoryEvent] = field(default_factory=list)

    def perceive(
        self,
        run_cfg: RunConfig,
        round_idx: int,
        others_brief: list[dict],
    ) -> dict:
        return {
            "id": self.seed.id,
            "community": self.seed.community,
            "axis_values": self.seed.axis_values,
            "backstory_hook": self.seed.backstory_hook,
            "economics_facts": self.seed.economics_facts,
            "current_position": self.position,
            "memory": self.memory[-MEMORY_WINDOW:],
            "run_cfg": run_cfg,
            "round": round_idx,
            "others_brief": others_brief,
        }

    async def decide(self, ctx: dict, brain) -> Action:
        prompt = build_decide_prompt(ctx)
        try:
            data = await brain.decide(prompt)
            return parse_action(data, ctx)
        except Exception:
            return Action(
                type="hold",
                args={},
                position=self.position or Position(
                    choice=_safe_default_choice(ctx),
                    confidence=0.5,
                ),
                reasoning="(decide failed, holding)",
            )


# ============================================================
#  Prompt construction + parsing helpers
# ============================================================


def _format_axis_table(axis_values: dict[str, Any]) -> str:
    lines = []
    for k, v in axis_values.items():
        if isinstance(v, float):
            lines.append(f"  • {k}: {v:.3f}")
        else:
            lines.append(f"  • {k}: {v}")
    return "\n".join(lines) if lines else "  (no axes)"


def _format_economics(econ: dict[str, Any]) -> str:
    if not econ:
        return "(no facts computed)"
    return json.dumps(econ, indent=2)


def _format_memory(memory: list[MemoryEvent]) -> str:
    if not memory:
        return "  (no memory — this is round 1)"
    lines = []
    for e in reversed(memory):
        lines.append(f"  [round {e.round} {e.kind}] {e.content}")
    return "\n".join(lines)


def _format_others_brief(
    others_brief: list[dict], self_id: int, limit: int = 14
) -> str:
    rows = [o for o in others_brief if o["id"] != self_id][:limit]
    if not rows:
        return "  (no other agents)"
    return "\n".join(
        f"  • agent#{o['id']} ({o['community']})" for o in rows
    )


def _safe_default_choice(ctx: dict) -> str:
    cfg: RunConfig = ctx["run_cfg"]
    if cfg.variant.available_choices:
        return cfg.variant.available_choices[0]
    if cfg.recipe.position_space:
        return cfg.recipe.position_space[0]
    return "no_action"


def build_decide_prompt(ctx: dict) -> str:
    cfg: RunConfig = ctx["run_cfg"]
    pos = ctx["current_position"]
    if pos is None:
        pos_str = (
            "(none — this is round 1; establish your initial "
            "position from the ground-truth facts)"
        )
    else:
        pos_str = (
            f"choice={pos.choice}, confidence={pos.confidence:.2f}"
        )
    available = (
        cfg.variant.available_choices
        or cfg.recipe.position_space
    )
    return DECIDE_PROMPT.format(
        id=ctx["id"],
        community=ctx["community"],
        backstory_hook=ctx["backstory_hook"],
        axis_values_table=_format_axis_table(ctx["axis_values"]),
        recipe_decision=cfg.recipe.decision,
        variant_decision=cfg.variant.decision_text,
        economics_facts_pretty=_format_economics(
            ctx["economics_facts"]
        ),
        current_position_str=pos_str,
        memory_block=_format_memory(ctx["memory"]),
        other_agents_brief=_format_others_brief(
            ctx["others_brief"], ctx["id"]
        ),
        available_choices=", ".join(available),
    )


def parse_action(data: dict, ctx: dict) -> Action:
    """Defensive parser. Out-of-vocabulary choice falls back to
    the agent's prior choice (or first available); bad confidence
    clamps to [0,1]; unknown action type holds."""
    cfg: RunConfig = ctx["run_cfg"]
    available = (
        cfg.variant.available_choices
        or cfg.recipe.position_space
    )

    action_type = data.get("action", "hold")
    if action_type not in VALID_ACTIONS:
        action_type = "hold"

    args = data.get("args") or {}
    if not isinstance(args, dict):
        args = {}

    pos_data = data.get("current_position") or {}
    if not isinstance(pos_data, dict):
        pos_data = {}
    choice = pos_data.get("choice")
    if choice not in available:
        prior = ctx.get("current_position")
        if prior is not None and prior.choice in available:
            choice = prior.choice
        elif available:
            choice = available[0]
        else:
            choice = "no_action"

    try:
        confidence = float(pos_data.get("confidence", 0.5))
        confidence = max(0.0, min(1.0, confidence))
    except (TypeError, ValueError):
        confidence = 0.5

    reasoning = str(data.get("reasoning", ""))[:400]

    return Action(
        type=action_type,
        args=args,
        position=Position(choice=choice, confidence=confidence),
        reasoning=reasoning,
    )
