# synthetic labs — backend

Agentic population engine for a decision A/B testbed.

```
backend/
  engine/
    architect.py     # LAYER 1 — Gemini designs the population recipe
    sampler.py       # LAYER 2 — code samples distinct AgentSeeds
    diversity.py     # LAYER 2 self-check: variance per axis, hook uniqueness
    economics.py     # PURE CODE. ground-truth numbers per agent. no LLM.
    agent.py         # stateful Agent: perceive() + decide() + memory
    actions.py       # executes actions -> messages + side effects
    reducer.py       # writes messages into recipient memory across rounds
    orchestrator.py  # the round loop (asyncio.gather + concurrency cap)
    synthesizer.py   # final Gemini pass over the trace
    comparator.py    # LAYER 3 — run variants on SAME seeds, emit deltas
    gemini.py        # async Gemini client (decide + google_search tool)
    trace.py         # structured trace writer
    types.py         # all shared dataclasses
  scenarios/
    pro_removal.py   # 3 variants in the anthropic_pricing family
  tests/
    test_memory_landing.py  # the spec's make-or-break check
  run.py             # entrypoint
  runs/              # output: comparison.json, etc.
```

## the core invariant

> Did an AGENT decide this, or did CODE decide it?

If code decided a position, confidence, or argument — it's wrong.
The ONLY thing code owns is `engine/economics.py`. Every position,
every flip, every argument comes from a Gemini `decide` call.

## run it

```bash
# offline smoke (no API):
python run.py --mock --n 12 --rounds 2 --no-synth

# live, small:
python run.py --n 10 --rounds 2 --variants keep_pro remove_pro

# the demo:
python run.py --n 20 --rounds 3 \
  --variants keep_pro remove_pro raise_pro_to_40 \
  --concurrency 6 --verbose
```

Output: `runs/comparison.json` with the full trace.

## what the agents can do each round

The decide call returns one of these actions:

- `persuade(target_id, argument)` — directed message to a peer
- `broadcast(argument)` — to whole community
- `research(question)` — separate `google_search`-grounded call;
  the result lands in the agent's own memory for next round
- `reconsider()` — internal mind-change with no outward effect
- `hold()` — no action; position can still shift on confidence

Plus the agent reports `{choice, confidence}` each round —
that's the position, code reads it, never overwrites it.

## the make-or-break test

```bash
python tests/test_memory_landing.py
```

Verifies: a message sent in round 1 visibly lands in the
recipient's round-2 decide prompt. If this fails, nothing else
matters.
