"""Applies messages to recipient memory.

This is the bridge between rounds: a message sent in round N
becomes a memory event the recipient PERCEIVES in round N+1.
The visible round-to-round mind change goes through here.
"""

from __future__ import annotations

from .agent import Agent
from .types import MemoryEvent, Message


def apply(
    messages: list[Message],
    population: list[Agent],
    round_idx: int,
) -> None:
    """Write each message into its recipient's memory.

    Important: messages sent in round N are written here at the
    END of round N. The recipient first sees them in their
    perceive() call in round N+1, which is exactly what we want —
    asynchronous social influence rather than instant telepathy.
    """
    by_id = {a.seed.id: a for a in population}
    for msg in messages:
        recipient = by_id.get(msg.to_id)
        if recipient is None:
            continue
        if msg.to_community:
            label = (
                f"agent#{msg.from_id} broadcast to "
                f"{msg.to_community}"
            )
        else:
            label = f"agent#{msg.from_id}"
        recipient.memory.append(MemoryEvent(
            round=round_idx,
            kind="received_message",
            content=f"heard from {label}: \"{msg.content}\"",
        ))
