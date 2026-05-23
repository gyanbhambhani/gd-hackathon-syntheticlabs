"""Executes the chosen action of every agent in a round.

Inputs:  list of (agent, action) tuples
Outputs: list of Message objects (the round's outward effects)

Side effects:
  • agent.position is updated from action.position
  • agent.memory gets an "own_position" event
  • agent.memory gets a "research_result" event when research fires
  • Message objects are produced for persuade/broadcast

The reducer (reducer.py) takes the returned messages and writes
them into recipient memories. The two-step separation is on
purpose: actions read & emit, the reducer applies. That makes the
round a clean fan-out / fan-in.
"""

from __future__ import annotations

from typing import Optional

from .agent import Agent
from .types import Action, MemoryEvent, Message


async def execute(
    decisions: list[tuple[Agent, Action]],
    population: list[Agent],
    brain,
    round_idx: int,
) -> list[Message]:
    """Run all actions, return the messages they emitted."""
    messages: list[Message] = []
    by_id = {a.seed.id: a for a in population}

    for agent, action in decisions:
        # 1) Adopt the agent's reported position. This is the ONLY
        # place we write position — and we write what the AGENT
        # said, never a computed nudge.
        agent.position = action.position

        # 2) Self-memory: agent records what it just decided.
        agent.memory.append(MemoryEvent(
            round=round_idx,
            kind="own_position",
            content=(
                f"I chose {action.position.choice} "
                f"(confidence {action.position.confidence:.2f}). "
                f"Action: {action.type}. "
                f"Reasoning: {action.reasoning}"
            ),
        ))

        # 3) Emit outward effects.
        if action.type == "persuade":
            msg = _build_persuade(action, agent, by_id, round_idx)
            if msg is not None:
                messages.append(msg)

        elif action.type == "broadcast":
            messages.extend(
                _build_broadcast(action, agent, population, round_idx)
            )

        elif action.type == "research":
            await _execute_research(action, agent, brain, round_idx)

        # reconsider, hold: no outward effect.

    return messages


def _build_persuade(
    action: Action,
    sender: Agent,
    by_id: dict[int, Agent],
    round_idx: int,
) -> Optional[Message]:
    try:
        target_id = int(action.args.get("target_id"))
    except (TypeError, ValueError):
        return None
    argument = str(action.args.get("argument", "")).strip()
    if not argument or target_id == sender.seed.id:
        return None
    if target_id not in by_id:
        return None
    return Message(
        round=round_idx,
        from_id=sender.seed.id,
        to_id=target_id,
        to_community=None,
        content=argument[:400],
    )


def _build_broadcast(
    action: Action,
    sender: Agent,
    population: list[Agent],
    round_idx: int,
) -> list[Message]:
    argument = str(action.args.get("argument", "")).strip()
    if not argument:
        return []
    community = sender.seed.community
    out: list[Message] = []
    for target in population:
        if target.seed.id == sender.seed.id:
            continue
        if target.seed.community != community:
            continue
        out.append(Message(
            round=round_idx,
            from_id=sender.seed.id,
            to_id=target.seed.id,
            to_community=community,
            content=argument[:400],
        ))
    return out


async def _execute_research(
    action: Action,
    agent: Agent,
    brain,
    round_idx: int,
) -> None:
    question = str(action.args.get("question", "")).strip()
    if not question:
        agent.memory.append(MemoryEvent(
            round=round_idx,
            kind="research_failed",
            content="tried to research with no question",
        ))
        return
    try:
        result = await brain.search(question)
    except Exception as e:
        agent.memory.append(MemoryEvent(
            round=round_idx,
            kind="research_failed",
            content=f"could not look up '{question}' ({e})",
        ))
        return
    agent.memory.append(MemoryEvent(
        round=round_idx,
        kind="research_result",
        content=f"researched '{question}': {result[:400]}",
    ))
