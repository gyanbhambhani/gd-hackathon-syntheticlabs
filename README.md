# Synthetic Lab — frontend

A Next.js app that renders the `comparison.json` produced by the Python
backend (`backend/run.py`) for **any** decision. Same layout, same code,
every domain label flips with the trace — the genericity is the demo.

The full data contract lives in [`FRONTEND_CONTRACT.md`](FRONTEND_CONTRACT.md).
The frontend reads it; it never assumes pricing-shaped or feature-shaped
vocabulary. If the word `"churn"`, `"Pro"`, `"free"`, `"max"`, or any
pricing term appears as a string literal in the codebase, it's a bug.
The only hardcodable domain strings are the five action types
(`persuade`/`broadcast`/`research`/`reconsider`/`hold`) and the three
risk levels (`high`/`med`/`low`).

## Run it

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. Two sample traces are bundled — toggle
between them and the entire UI relabels itself (communities, axes,
positions, fates, world params). There is no backend dependency at
runtime: the page is a static render of a bundled JSON file. Drop a
freshly-generated `comparison.json` onto the loader strip to render it
live without rebuilding.

## Generating a fresh trace

From the `backend/` directory:

```bash
python run.py \
  --decision "Should we make AI note-taking ON by default?" \
  --n 10 --rounds 2 --concurrency 6 --no-synth \
  --out-dir runs/test_feature
```

Then drop `backend/runs/test_feature/comparison.json` onto the page.

## Architecture

```
src/
  app/
    page.tsx              composition: loader · header · diversity · swarm · verdict
    layout.tsx            dark theme + brand
    globals.css           design tokens (--color-danger, category ramp)
  lib/
    types.ts              TS interfaces translated verbatim from FRONTEND_CONTRACT
    adapter.ts            ALL label resolution — humanize, headlineDelta,
                          flipInfluencers, fate/position joins, etc.
    data.ts               bundled-trace loader + drag-drop JSON parser
    colors.ts             deterministic category color map (loss_fate → danger)
  data/
    sample_a.json         bundled trace #1
    sample_b.json         bundled trace #2
  components/
    TraceLoader.tsx       bundle toggle + drag-drop / file input
    Header.tsx            decision · variant pills · headline delta · fate bars
    FateBar.tsx           stacked fate-bucket bar with loss segment in danger
    NamedMovers.tsx       "name a specific person" cards from delta.named_movers
    DiversityBadge.tsx    population_diversity self-check + warning chips
    Swarm.tsx             SVG cascade w/ round scrubber, message lines,
                          flip-influencer highlights, click-to-inspect
    AgentInspector.tsx    per-agent panel: axes + economics (generic or pricing)
    Verdict.tsx           null / { error } / full synthesizer output
```

The adapter is the contract boundary: every decision-specific label
(community names, axis names, position names, fate names, variant names,
world_params keys) is read out of the trace and humanized for display
only. No component touches a raw decision-specific key directly.

## Definition of done (per spec)

- Both bundled traces render correctly with no domain string literals
  in the code (`grep "churn" src/{app,components,lib} → nothing`).
- Headline reads as a delta vs baseline, null-safe.
- Swarm animates positions across rounds and draws message lines.
- Named movers display real agents from the delta.
- Toggling sample-A ↔ sample-B relabels the entire UI, no reload.
- Null, error, and full verdict states all degrade cleanly.
