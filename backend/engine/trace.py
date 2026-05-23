"""Structured event log for a single variant run.

The Trace is the data contract the frontend consumes. It is
fully generic — knows nothing about plans, churn, features.
Position names, fate buckets, world parameters all live inside
the recipe attached to the trace's meta block.
"""

from __future__ import annotations

from typing import Any, Optional

from .agent import Agent
from .types import Action, Message, RunConfig


class Trace:
    def __init__(
        self, run_cfg: RunConfig, n: int, rounds: int,
    ) -> None:
        self.run_cfg = run_cfg
        self.n = n
        self.rounds = rounds
        self._agents: list[dict] = []
        self._rounds: list[dict] = []
        self.verdict: Optional[dict] = None

    def record_population(self, population: list[Agent]) -> None:
        self._agents = [
            {
                "id": a.seed.id,
                "community": a.seed.community,
                "axis_values": a.seed.axis_values,
                "backstory_hook": a.seed.backstory_hook,
                "economics_facts": a.seed.economics_facts,
            }
            for a in population
        ]

    def record_round(
        self,
        round_idx: int,
        decisions: list[tuple[Agent, Action]],
        messages: list[Message],
        population: list[Agent],
    ) -> None:
        decisions_data = [
            {
                "agent_id": agent.seed.id,
                "action": action.type,
                "args": action.args,
                "position": {
                    "choice": action.position.choice,
                    "confidence": action.position.confidence,
                },
                "reasoning": action.reasoning,
            }
            for agent, action in decisions
        ]
        messages_data = [
            {
                "from": m.from_id,
                "to": m.to_id,
                "community": m.to_community,
                "content": m.content,
            }
            for m in messages
        ]
        positions_now = [
            {
                "agent_id": a.seed.id,
                "choice": a.position.choice if a.position else None,
                "confidence": (
                    a.position.confidence if a.position else None
                ),
            }
            for a in population
        ]
        self._rounds.append({
            "index": round_idx,
            "decisions": decisions_data,
            "messages": messages_data,
            "positions_by_id": positions_now,
        })

    def final_positions(self) -> list[dict]:
        if not self._rounds:
            return []
        return self._rounds[-1]["positions_by_id"]

    def positions_by_round(self) -> list[list[dict]]:
        return [r["positions_by_id"] for r in self._rounds]

    def to_dict(self) -> dict[str, Any]:
        cfg = self.run_cfg
        return {
            "meta": {
                "variant": cfg.variant.name,
                "decision_text": cfg.variant.decision_text,
                "world_params": cfg.variant.world_params,
                "available_choices": cfg.variant.available_choices,
                "position_space": cfg.recipe.position_space,
                "fate_buckets": cfg.recipe.fate_buckets,
                "position_to_fate": cfg.recipe.position_to_fate,
                "loss_fate": cfg.recipe.loss_fate,
                "decision_type": cfg.recipe.decision_type,
                "decision": cfg.recipe.decision,
                "n": self.n,
                "rounds": self.rounds,
            },
            "agents": self._agents,
            "rounds": self._rounds,
            "positions_by_round": [
                r["positions_by_id"] for r in self._rounds
            ],
            "verdict": self.verdict,
        }
