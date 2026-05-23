"""The round loop. Concurrent decide calls, then action execution,
then message reduction into memory.

Engine is fully generic — it receives a RunConfig and runs it.
Nothing here knows what the decision is about.
"""

from __future__ import annotations

import asyncio
import sys
from typing import Optional

from . import actions as actions_mod
from . import reducer as reducer_mod
from .agent import Agent
from .trace import Trace
from .types import AgentSeed, RunConfig


async def run_engine(
    seeds: list[AgentSeed],
    run_cfg: RunConfig,
    brain,
    *,
    rounds: int = 3,
    concurrency: int = 4,
    verbose: bool = False,
) -> tuple[Trace, list[Agent]]:
    population = [Agent(seed=s) for s in seeds]
    trace = Trace(run_cfg=run_cfg, n=len(seeds), rounds=rounds)
    trace.record_population(population)

    others_brief = [
        {"id": s.id, "community": s.community} for s in seeds
    ]

    for r in range(rounds):
        round_idx = r + 1
        sem = asyncio.Semaphore(concurrency)

        async def run_one(agent: Agent) -> tuple[Agent, object]:
            async with sem:
                ctx = agent.perceive(run_cfg, round_idx, others_brief)
                action = await agent.decide(ctx, brain)
                return agent, action

        decisions = await asyncio.gather(
            *(run_one(a) for a in population)
        )
        messages = await actions_mod.execute(
            decisions, population, brain, round_idx,
        )
        reducer_mod.apply(messages, population, round_idx)
        trace.record_round(round_idx, decisions, messages, population)

        if verbose:
            action_counts: dict[str, int] = {}
            for _, action in decisions:
                action_counts[action.type] = (
                    action_counts.get(action.type, 0) + 1
                )
            print(
                f"  [round {round_idx}] {len(messages)} messages, "
                f"actions={action_counts}",
                file=sys.stderr,
            )

    return trace, population
