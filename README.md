# Synthetic Labs

**Synthetic Labs is an A/B testing platform for business decisions you can't actually test in the real world** — pricing changes, plan launches, policy shifts, anything irreversible. From a single plain-English sentence, it uses Gemini 2.5 Flash to generate a diverse population of agent archetypes who each have their own background and reasoning, then lets them argue, persuade each other, and decide, so you can watch how a real customer base would react before you ship.

It solves the core problem that real A/B tests cost months, can't evaluate one-time decisions, and surface failure modes too late, whereas Synthetic Labs returns a defensible recommendation in minutes. In our demo it not only recommended a student plan for Anthropic but flagged a competitor-style free trial as **do-not-ship**, catching agents coordinating to redeem and cancel before renewal — a failure mode no spreadsheet would surface.

---

## What you get back

Every run produces:

- An **executive recommendation** — `ship`, `hold`, or `kill` — with the variant pick, a defended rationale, accepted trade-offs, accepted risks, a `do_not_ship` flag for actively harmful alternatives, and a killer quote from the population.
- A **headline delta** vs baseline phrased in the recipe's own outcome vocabulary (e.g. "+8 retained_premium vs status quo").
- **Named movers** — the specific synthetic agents whose fate changed between the baseline and the variant, with their backstories and axis values, so you can point at one on stage.
- A **population swarm view** that animates the round-by-round cascade, drawing message lines between agents and highlighting which agents flipped because of which messages.
- **Per-variant verdicts** with segments, risk levels, and a non-obvious "emergent insight" surfaced from agent-to-agent messaging.
- A **diversity self-check** that catches its own broken inputs (collapsed communities, dead axes, duplicate backstories) before you trust the output.

---

## Architecture

Five layers, each generic to the decision being tested:

1. **Architect** — one Gemini call turns the plain-English decision into a `PopulationRecipe`: communities, axes (continuous/boolean/categorical), correlations, position space, fate buckets, loss fate, and 2–4 variants with world parameters. Everything downstream reads from this recipe; no decision-specific code anywhere.
2. **Sampler** — pure code, no LLM. Draws `n` distinct agent seeds against the recipe's distributions. First-class boolean axes (`is_student`, `has_corporate_email`) sample via Bernoulli with per-community overrides.
3. **Diversity self-check** — measures spread on every axis, community count, backstory uniqueness. Flags problems (`axes with no spread`, `only one community populated`) so a bad recipe never silently produces a bogus result.
4. **Comparator** — runs every variant against the same population. Each round: agents perceive their world, decide on an action (`persuade`, `broadcast`, `research`, `reconsider`, `hold`), generate messages, and update positions. Cross-variant deltas, segment movements, and named movers are computed in code.
5. **Synthesizer + Judge** — one Gemini call per variant produces a verdict (segments, risk, emergent insight, killlist, fate breakdown). Then a final cross-variant **judge** call sees every variant side-by-side and is forced — by prompt — to commit to a single opinionated `ship` / `hold` / `kill` recommendation. No toss-ups.

```
backend/
  run.py                 CLI entrypoint
  server.py              FastAPI server (streams ndjson, persists history)
  engine/
    architect.py         decision → PopulationRecipe (1 Gemini call)
    sampler.py           recipe → AgentSeeds (no LLM)
    diversity.py         population self-check (no LLM)
    comparator.py        run every variant on the same seeds, compute deltas
    orchestrator.py      round loop: perceive · decide · message · update
    agent.py             per-agent prompt + memory
    actions.py           the 5 action types
    reducer.py           message → memory mutation
    synthesizer.py       per-variant verdict (1 Gemini call per variant)
    judge.py             cross-variant executive recommendation (1 call)
    gemini.py            async Gemini client + offline MockGemini

src/
  app/page.tsx           composition: hero · runner · loader · trace
  components/
    Hero.tsx             full-viewport title slide
    RunForm.tsx          decision input · live streaming progress UI
    TraceLoader.tsx      past runs + bundled samples + file drop
    TraceActions.tsx     save-to-disk · download JSON rescue actions
    Header.tsx           variant pills · headline delta · fate bars
    Recommendation.tsx   AI judge verdict (or algorithmic fallback)
    Swarm.tsx            SVG cascade · round scrubber · message lines
    AgentInspector.tsx   per-agent panel: axes · economics · backstory
    DiversityBadge.tsx   population self-check display
    Verdict.tsx          per-variant synthesizer output
  lib/
    types.ts             TS interfaces translated from FRONTEND_CONTRACT.md
    adapter.ts           ALL label resolution — humanize, deltas, joins
    runApi.ts            backend streaming + history client
    data.ts              bundled sample traces
    colors.ts            deterministic category color map
  data/
    sample_a.json        bundled trace · tier_restructure
    sample_b.json        bundled trace · feature_default
    sample_c.json        flagship "$10 student tier" demo trace
```

The genericity hinge is the architect: the same engine ran the pricing trace, the feature-default trace, and the student-tier trace with **zero per-decision code**. Every community, axis, position, fate, and world parameter on the screen flows from `recipe.*`.

---

## Quick start

### Prerequisites

- Node 18+
- Python 3.11+
- A Gemini API key (free tier works; paid is faster)

### Install + run

```bash
# Frontend
npm install
npm run dev                    # http://localhost:3000

# Backend (separate terminal)
cd backend
python -m venv .venv
.venv/bin/pip install -r requirements.txt
echo "GEMINI_API_KEY=your_key_here"      >  .env
echo "GEMINI_MODEL=gemini-flash-latest"  >> .env
.venv/bin/python server.py --port 8000   # http://127.0.0.1:8000
```

Open <http://localhost:3000>, type a decision in "Run a new decision", hit **Run live**. Progress streams in real time; the recommendation card lands when the run finishes.

### Try it without an API key

`backend/.env` not set? Run with `--mock` to use the offline `MockGemini`, or skip the backend entirely and use the bundled samples — the "Student plan (flagship)", "Tier restructure", and "Feature default" pills in the loader all render fully without any backend running.

### Standalone CLI

If you'd rather not run the server:

```bash
cd backend
.venv/bin/python run.py \
  --decision "Should we make AI note-taking on by default?" \
  --n 15 --rounds 3 --concurrency 8 \
  --out-dir runs/test_feature
```

Result lands in `runs/test_feature/comparison.json`. Drag the file onto the frontend's loader to render it.

---

## Knobs

| Flag | Default | Effect |
|---|---|---|
| `--n` | 15 | Population size. Linear cost. |
| `--rounds` | 3 | Cascade rounds. Each round = `n` decide calls per variant. |
| `--concurrency` | 8 | In-flight Gemini calls per round. Higher = faster within rate limits. |
| `--no-synth` | off | Skip per-variant synth + executive judge. Faster, less narrative. |
| `--mock` | off | No API; instant; canned recipe + default-hold agents. |
| `--seed` | 7 | Deterministic axis sampling. |

Cost for a default run (n=15, rounds=3, 3 variants, synth on): ~140 Gemini calls, 60–120 seconds on a paid tier.

---

## Data contract

The complete `comparison.json` shape — what the architect produces, what the comparator emits, what the synthesizer and judge return — lives in [`FRONTEND_CONTRACT.md`](FRONTEND_CONTRACT.md). The frontend reads it; it never assumes pricing-shaped or feature-shaped vocabulary. The only hardcodable domain strings in the entire frontend are the five action types (`persuade`/`broadcast`/`research`/`reconsider`/`hold`) and the three risk levels (`high`/`med`/`low`).

---

## Persistence

Every run completed by the backend writes its trace to `backend/runs/_history/<timestamp>_<id>_<slug>.json` before the `complete` event is emitted. The frontend hydrates from this directory on mount and lazy-loads each trace on click, so runs survive page refreshes and server restarts. The `Save to disk` button rescues any in-memory trace that wasn't auto-saved (bundled samples, drag-dropped JSON).

---

## Built for the Gemini Hackathon

Synthetic Labs ships generic out of the box. Type any decision, get a rehearsal, get a verdict, get the named people who'd flip. The engine doesn't know what you're testing until you press Run.
