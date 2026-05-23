# FRONTEND_CONTRACT.md

The single source of truth for what the frontend will JSON.parse, and what
it must never hardcode. Everything in this document was pulled from
`backend/engine/*.py`, `backend/run.py`, and from two real trace files
produced by live Gemini runs:

- `backend/runs/test_pricing/comparison.json` — decision: removing the
  Pro plan (a pricing decision)
- `backend/runs/test_feature/comparison.json` — decision: AI note-taking
  on by default (a feature-default decision)

The same `python run.py --decision "..."` invocation produced both.
**No backend code differs between them.** The architect designs the
entire domain vocabulary (positions, fates, variants, axes, communities)
from the decision string. The frontend must render whatever the
architect produced; it must never assume pricing-shaped or
feature-shaped vocabulary.

The contract is organized:

1. File locations
2. Top-level shape of `comparison.json`
3. The `recipe` block (also stored standalone in `last_recipe.json`)
4. Per-variant block: `variants[]`
5. Per-round / animation data
6. `deltas[]`
7. `verdict` (per-variant; may be null)
8. Dynamic vocabulary — what is structural vs decision-specific
9. Side-by-side example: pricing vs note-taking
10. How to produce a fresh trace
11. Things the frontend must NOT assume

---

## 1. File locations

Trace files written by `backend/run.py`:

```
backend/runs/comparison.json          # last completed run (full pipeline)
backend/runs/last_recipe.json         # last completed architect-only call
                                      # (subset of comparison.json's "recipe")
backend/runs/_debug_last_bad_json.txt # raw response if a JSON parse failed
backend/runs/<custom>/comparison.json # if --out-dir <custom> was used
```

When a fresh run starts it overwrites `runs/comparison.json`. To keep
runs around, pass `--out-dir runs/something_distinct`.

For the frontend integration, point at a specific path or copy the
file to a stable location.

---

## 2. Top-level shape of `comparison.json`

The whole document is a single JSON object with these top-level keys.
**Field order in this document follows the actual key order from
`json.dumps`. All keys are always present** (except where noted as
optional).

```jsonc
{
  "decision": "Anthropic is removing the Pro plan ($20/mo). Only Free and Max remain available.",
  //   string — verbatim from --decision flag

  "elapsed_seconds": 208.86,
  //   number — wall clock for the whole run

  "gemini_calls": 72,
  //   integer — total calls (decide + search). 0 if --mock.

  "gemini_decide_calls": 61,
  //   integer — JSON-mode decide calls (architect + agents + synth)

  "gemini_search_calls": 11,
  //   integer — google_search-grounded calls (research actions)

  "recipe": { ... },
  //   the full PopulationRecipe — see section 3

  "recipe_validation_issues": [],
  //   array<string> — warnings about the recipe (e.g. "loss_fate is
  //   unset"). Frontend should surface these as a warning banner if
  //   non-empty. Empty array if everything is well-formed.

  "population_diversity": { ... },
  //   diversity self-check metrics — see section 2.1

  "variants": [ ... ],
  //   array of per-variant traces — see section 4
  //   Always at least 1 (typically 2-4). variants[0] is the baseline
  //   used in delta math.

  "deltas": [ ... ]
  //   array of variant-vs-baseline comparisons — see section 6
  //   Length is `variants.length - 1` (each non-baseline variant
  //   produces one delta). Empty array if only 1 variant ran.
}
```

### 2.1 `population_diversity`

The diversity self-check. Shape:

```jsonc
{
  "n": 10,
  "communities_populated": 2,
  //   how many distinct community names appeared in the sample
  //   (often less than recipe.communities.length at small n)

  "community_counts": {
    "casual_writers": 6,
    "software_engineers": 4
    //   keys are DECISION-SPECIFIC community names (see section 8)
  },

  "unique_backstory_hooks": 10,
  "unique_backstory_ratio": 1.0,
  //   number 0..1; below 0.7 the run gets flagged

  "axis_stats": {
    "monthly_budget_usd": {
      "n": 10,
      "mean": 1.077,
      "stdev": 0.348,
      "min": 0.587,
      "max": 1.701,
      "coef_of_variation": 0.323,
      "spread": true
    },
    "monthly_token_demand_M": { /* same shape */ },
    "competitor_lock_in": { /* same shape */ }
    //   keys are DECISION-SPECIFIC axis names. Categorical axes have
    //   {"distinct": int, "top": [{value, count}], "spread": bool}
    //   instead of mean/stdev.
  },

  "flags": []
  //   array<string> — diversity health warnings, e.g.
  //   ["only one community populated", "backstory uniqueness < 70%"]
  //   Frontend can render these as small inline badges if non-empty.
}
```

---

## 3. The `recipe` block

This is the architect's output. It defines the **entire vocabulary** the
rest of the trace uses. **A frontend that doesn't read these arrays
will break the moment the decision changes.**

`runs/last_recipe.json` contains exactly this block as a standalone file
(useful for the `inspect_architect.py` workflow without running variants).

```jsonc
{
  "decision": "Anthropic is removing the Pro plan ($20/mo). Only Free and Max remain available.",
  //   string — the user's plain-English decision (same as top-level)

  "decision_type": "tier_restructure",
  //   string — architect-picked tag. Frontend should NOT hardcode the
  //   list of possible values. Useful as a hint for UI styling but
  //   never required. Examples seen: "tier_restructure",
  //   "feature_default", "generic", "pricing_change".

  "communities": [
    {
      "name": "casual_writers",
      "rough_share": 0.4,
      "ideology": "Uses AI for creative writing and brainstorming, has low budget, and is highly price-sensitive."
    }
    // ... typically 3-6 communities; shares sum ~ 1.0
  ],

  "axes": [
    {
      "name": "monthly_budget_usd",
      "type": "continuous",      // "continuous" | "ordinal" | "categorical"
      "dist": "lognormal",       // "lognormal" | "normal" | "beta" | "categorical" | "uniform"
      "params": { "mean": 3.2, "sigma": 0.8 },
      //   params shape DEPENDS on dist. For lognormal: {mu, sigma}.
      //   For normal: {mean, stddev}. For beta: {alpha, beta, scale}.
      //   For categorical: {levels: [...], weights: [...]}.

      "by_community": {
        "casual_writers": { "mu": 1.5, "sigma": 0.5 }
        // each community can override the params
      },

      "rationale": "Directly determines the user's willingness and ability to pay for premium subscription tiers."
    }
    // ... typically 3-7 axes
  ],

  "correlations": [
    {
      "a": "monthly_budget_usd",
      "b": "monthly_token_demand_M",
      "rho": 0.65,
      "rationale": "Users with higher operational token demand generally have a higher budget."
    }
    // ... 0-4 correlations
  ],

  "backstory_hooks": [
    "Startup CTO evaluating LLMs for automated customer support routing",
    "Frequent user of the mobile app during long train commutes",
    // ... 20-50 distinct strings
  ],

  // ===== THE DECISION VOCABULARY — render-critical =====
  "position_space": [
    "stay_on_free", "stay_on_pro", "stay_on_pro_plus",
    "upgrade_to_max", "downgrade_to_free", "churn_to_competitor"
  ],
  //   array<string> — the FULL outcome vocabulary for this decision.
  //   Every position appearing in any agent's "choice" field is in
  //   this array. DECISION-SPECIFIC; never hardcode.

  "fate_buckets": ["retained_premium", "retained_free", "churned"],
  //   array<string> — universal labels for cross-variant comparison.
  //   Used by deltas.fate_delta keys and synthesizer fate_breakdown
  //   keys. DECISION-SPECIFIC.

  "position_to_fate": {
    "stay_on_free":        "retained_free",
    "stay_on_pro":         "retained_premium",
    "stay_on_pro_plus":    "retained_premium",
    "upgrade_to_max":      "retained_premium",
    "downgrade_to_free":   "retained_free",
    "churn_to_competitor": "churned"
  },
  //   object<position -> fate>. Keys are positions; values are fates.
  //   Every key in position_space SHOULD appear here (if a position
  //   is missing, frontend should map it to "unknown" and consider
  //   surfacing recipe_validation_issues).

  "loss_fate": "churned",
  //   string — the single fate bucket meaning "we lost this user".
  //   Used by delta.net_loss_delta and as the universal headline
  //   regardless of decision type. May be "" (empty string) if the
  //   architect failed to set it; frontend should fall back to
  //   showing fate_delta in full.

  "variants": [
    {
      "name": "status_quo",
      "decision_text": "We are keeping our current pricing tiers: Free ($0/mo), Pro ($20/mo), and Max ($50/mo).",
      //   The exact text the agent is shown for this variant.

      "world_params": {
        "plans": {
          "free": { "price_usd_per_mo": 0, "cap_M_tokens": 1.0 },
          "max":  { "price_usd_per_mo": 50, "cap_M_tokens": 40.0 }
        },
        "available_plans": ["free", "max"]
      },
      //   object — completely DECISION-SPECIFIC structure. The shape
      //   of world_params differs PER decision_type (see section 9).
      //   Frontend should render world_params as a flexible
      //   key/value tree, NOT assume "plans" or similar keys.

      "available_choices": [
        "stay_on_free", "stay_on_pro", "upgrade_to_max", "churn_to_competitor"
      ]
      //   array<string> — subset of position_space available in
      //   THIS variant. Different variants may restrict choices
      //   (e.g. removing Pro removes "stay_on_pro" from the menu).
      //   Frontend uses this to render variant-specific outcome lists.
    }
    // ... typically 2-4 variants. variants[0] is the baseline.
  ]
}
```

---

## 4. Per-variant traces: `variants[]`

Each variant the comparator ran produces one of these. Length matches
`recipe.variants.length`. **`variants[0]` is the baseline** the deltas
compare against.

```jsonc
{
  "meta": {
    "variant": "remove_pro",
    "decision_text": "We are removing the Pro plan...",
    "world_params": { ... },                // same shape as recipe.variants[i].world_params
    "available_choices": [...],             // same as recipe.variants[i].available_choices
    "position_space": [...],                // duplicate of recipe.position_space (convenience)
    "fate_buckets": [...],                  // duplicate of recipe.fate_buckets
    "position_to_fate": { ... },            // duplicate of recipe.position_to_fate
    "loss_fate": "churned",                 // duplicate of recipe.loss_fate
    "decision_type": "tier_restructure",
    "decision": "Anthropic is removing...", // duplicate of recipe.decision
    "n": 10,                                // population size
    "rounds": 2                             // round count
  },

  "agents": [ /* see 4.1 */ ],
  "rounds":  [ /* see 4.2 */ ],
  "positions_by_round": [ /* see 4.3 — animation-ready */ ],
  "verdict": null  /* or object — see section 7 */
}
```

Each top-level field of `meta` duplicates a recipe field — convenience
so the frontend can render a variant in isolation without re-joining to
the top-level recipe. They are NOT independently mutable; they always
match the recipe.

### 4.1 `variants[i].agents[]`

The sampled population for this variant. **Same n agents across all
variants** (the comparator deep-copies seeds), so `agents[k].id` is
stable across variants for join purposes (cross-variant fate
comparison).

```jsonc
{
  "id": 0,
  //   integer — stable across variants, dense from 0 to n-1

  "community": "casual_writers",
  //   string — DECISION-SPECIFIC (from recipe.communities[].name)

  "axis_values": {
    "monthly_budget_usd": 1.045,
    "monthly_token_demand_M": 0.703,
    "competitor_lock_in": 0.347
    //   keys are DECISION-SPECIFIC axis names from recipe.axes[].name
    //   values are number | string | null (categorical axes give strings)
  },

  "backstory_hook": "Startup CTO evaluating LLMs for automated customer support routing",
  //   string — picked from recipe.backstory_hooks, no two agents
  //   share the same hook (unless n > pool size)

  "economics_facts": { /* see 4.1.1 */ }
}
```

### 4.1.1 `economics_facts` — the agent's ground-truth view

The shape **differs by decision_type**. Two cases:

**Generic mode** (any decision_type not in the pricing registry — e.g.
`feature_default`, `policy_change`, `generic`):

```jsonc
{
  "your_community": "productivity_maximizers",
  "your_characteristics": {
    "privacy_sensitivity": 0.397,
    "weekly_meeting_hours": 1.31,
    "regulatory_compliance_burden": null
    //   keys match axis_values; null possible for axes that
    //   sampled non-numerically
  },
  "world_under_this_variant": {
    "default_state": "on",
    "transcription_notice": "prominent_ui_badge",
    "opt_out_friction": "low",
    "data_sharing_default": "anonymized"
    //   same shape as the variant's world_params (DECISION-SPECIFIC)
  }
}
```

**Pricing mode** (decision_type in `{pricing_change, pricing_removal,
tier_restructure, price_increase}`): the three generic keys PLUS a
`derived` key with computed bill math:

```jsonc
{
  "your_community": "casual_writers",
  "your_characteristics": { /* axis values */ },
  "world_under_this_variant": { /* world_params */ },
  "derived": {
    "your_demand_M_tokens": 0.7,
    "your_budget_usd": 1.04,
    "plans_compared": {
      "free": {
        "price_usd_per_mo": 0.0,
        "cap_M_tokens": 1.0,
        "available_in_this_variant": true,
        "fits_your_demand": true,
        "utilization_pct": 70.3,
        "monthly_overage_M": 0.0,
        "fits_your_budget": true,
        "stretches_budget_x": 0.0
      },
      "max": {
        "price_usd_per_mo": 50.0,
        "cap_M_tokens": 40.0,
        "available_in_this_variant": true,
        "fits_your_demand": true,
        "utilization_pct": 1.8,
        "monthly_overage_M": 0.0,
        "fits_your_budget": false,
        "stretches_budget_x": 47.85
      }
      //   keys here are plan names from world_params.plans
    }
  }
}
```

**Frontend rule**: render `economics_facts.derived` if present
(decision-specific summary), otherwise show
`your_characteristics` + `world_under_this_variant` as a key/value tree.

### 4.2 `variants[i].rounds[]`

One entry per round. Round indices start at 1.

```jsonc
{
  "index": 1,
  //   integer — 1-based round number

  "decisions": [ /* per-agent decide outputs — see 4.2.1 */ ],
  "messages":  [ /* outward effects — see 4.2.2 */ ],
  "positions_by_id": [ /* per-agent end-of-round position — see 4.2.3 */ ]
}
```

### 4.2.1 `rounds[r].decisions[]`

One per agent per round, indexed by order, length = n.

```jsonc
{
  "agent_id": 0,

  "action": "broadcast",
  //   string — one of:
  //   "persuade" | "broadcast" | "research" | "reconsider" | "hold"
  //   These five action names ARE structural constants (see section 8).

  "args": {
    "argument": "Hey everyone, be careful with this new default-on AI notes feature..."
    //   shape depends on action — see below
  },

  "position": {
    "choice": "manually_disables",
    //   string — one of available_choices for this variant
    //   (DECISION-SPECIFIC label)
    "confidence": 0.8
    //   number 0..1
  },

  "reasoning": "I've been burned by transcript vendors before, so I'm manually disabling..."
  //   string — short first-person rationale. May be empty.
}
```

The five action types have these `args` shapes (FROM the model — may be
malformed; engine falls back to "hold" if so, but for actions that
succeeded, this is the shape you'll see):

| action       | args keys                              | example                                          |
|--------------|----------------------------------------|--------------------------------------------------|
| `persuade`   | `target_id` (int or "agent#N"), `argument` (str) | `{"target_id": 4, "argument": "..."}` |
| `broadcast`  | `argument` (str)                       | `{"argument": "Hey everyone..."}`                |
| `research`   | `question` (str)                       | `{"question": "What are the best..."}`           |
| `reconsider` | `{}`                                   | `{}`                                             |
| `hold`       | `{}`                                   | `{}`                                             |

**Defensive note**: the model occasionally sends `target_id` as a string
like `"agent#0"`. The engine's reducer ignores invalid ones; the trace
preserves whatever the model emitted in `args`. Frontend should handle
both `int` and `"agent#N"` forms when rendering persuade arrows, or
just check `messages` for the actual delivered targets.

### 4.2.2 `rounds[r].messages[]`

The outward effects produced this round by `persuade` and `broadcast`
actions. Empty array if nobody persuaded/broadcast.

```jsonc
{
  "from": 0,
  //   integer — sender agent_id

  "to": 4,
  //   integer — recipient agent_id. For broadcasts, expanded into one
  //   message per same-community recipient.

  "community": "productivity_maximizers",
  //   string OR null — if non-null, this was a broadcast message and
  //   `community` is the broadcast's target community. If null, this
  //   was a directed persuade.

  "content": "Hey everyone, be careful with this new default-on AI notes feature..."
  //   string — the actual argument text the model produced
}
```

**Linking messages to flips** (this is what the frontend needs to
animate "agent X changed mind after hearing from Y"):

The trace does NOT pre-link messages to position changes. Compute the
linkage on the frontend:

```text
For each agent A whose positions_by_round[r-1].choice differs from
positions_by_round[r].choice (i.e. changed between rounds r-1 and r),
look at messages where:
  - it lives in rounds[r-1].messages  (round of SENDING; recipient
    sees it next round)
  - to === A.agent_id
The sender(s) of those messages are the candidate influencers of the
flip. If round r is the first round, the flip is from "no position"
to the round-1 choice and there are no prior messages.
```

The deltas section (section 6) precomputes a higher-level
`named_movers` list for the cross-variant case, but for within-variant
round-to-round animation, do the join above on the frontend.

### 4.2.3 `rounds[r].positions_by_id[]`

The end-of-round position for every agent. Length = n.

```jsonc
{
  "agent_id": 0,
  "choice": "stay_on_free",
  //   string — current commitment. One of recipe.position_space.
  //   May appear in this round even if action was "hold" — agents
  //   report position every round regardless of action.
  "confidence": 0.95
  //   number 0..1
}
```

### 4.3 `variants[i].positions_by_round[]`

The frontend-friendly animation array. Shape:

```jsonc
[
  [ // round 1 (index 0)
    { "agent_id": 0, "choice": "stay_on_free", "confidence": 0.95 },
    { "agent_id": 1, "choice": "churn_to_competitor", "confidence": 0.8 },
    // ... n entries
  ],
  [ // round 2 (index 1)
    { "agent_id": 0, "choice": "stay_on_free", "confidence": 0.92 },
    { "agent_id": 1, "choice": "churn_to_competitor", "confidence": 0.9 },
    // ... n entries
  ]
  // ... `rounds` arrays total
]
```

This is **literally `rounds.map(r => r.positions_by_id)`** — duplicated
at the top level for direct array access. There is NO round-0 (initial)
state — the first decide call IS round 1; agents establish their
initial position then.

---

## 5. Animation / per-round summary cheat-sheet

```text
variants[i].positions_by_round  → outer length = #rounds
                                  inner length = n agents
                                  → render time series per agent

variants[i].rounds[r].decisions[k].action   → what each agent did
variants[i].rounds[r].decisions[k].reasoning → quote for tooltip

variants[i].rounds[r].messages  → arrows to draw between agents
                                  (sender → recipient)

variants[i].agents[k]           → static panel for agent (community,
                                  axes, backstory_hook, economics_facts)
```

---

## 6. `deltas[]`

The headline. One entry per non-baseline variant (so length =
`variants.length - 1`). All comparisons are **baseline → variant**.

```jsonc
{
  "from": "status_quo",
  "to": "default_on_hard_opt_out",
  //   variant names from recipe.variants[].name

  "baseline_fates": { "retained_passive": 7, "retained_engaged": 2, "dissatisfied_risk": 1 },
  "variant_fates":  { "retained_engaged": 3, "lost": 3, "retained_passive": 2, "dissatisfied_risk": 2 },
  //   object<fate_bucket -> count>. Keys are DECISION-SPECIFIC fate
  //   names from recipe.fate_buckets. NOTE: some fate keys may be
  //   missing in either side if the count was 0; treat missing as 0.

  "fate_delta": {
    "lost": 3,
    "retained_engaged": 1,
    "retained_passive": -5,
    "dissatisfied_risk": 1
    //   variant_fates[k] - baseline_fates[k] for every fate in
    //   recipe.fate_buckets ∪ baseline_fates ∪ variant_fates
  },

  "loss_fate": "lost",
  //   duplicated from recipe.loss_fate for convenience

  "net_loss_delta": 3,
  //   integer — fate_delta[loss_fate]. The universal headline number:
  //   "this variant cost us +3 lost users vs baseline."
  //   May be null if recipe.loss_fate is empty.

  "segment_movements": [
    {
      "community": "privacy_advocates",
      "movements": { "retained_passive__to__dissatisfied_risk": 3 }
      //   keys are "{before_fate}__to__{after_fate}" pairs.
      //   DECISION-SPECIFIC fate names embedded in the key.
    }
    //   array per community where SOMETHING moved. Empty array if
    //   nothing moved.
  ],

  "named_movers": [
    {
      "agent_id": 0,
      "community": "productivity_maximizers",
      //   DECISION-SPECIFIC

      "axes_summary": {
        "monthly_budget_usd": 1.045,
        "monthly_token_demand_M": 0.703,
        "competitor_lock_in": 0.347
        //   DECISION-SPECIFIC axis names — copied from agent.axis_values
      },

      "backstory": "Hobbyist novelist crafting an interactive fantasy series in their spare time",
      //   first 120 chars of agent.backstory_hook

      "before_choice": "ignores_completely",
      "after_choice":  "complains_and_disables",
      //   DECISION-SPECIFIC position names from recipe.position_space

      "before_fate":   "retained_passive",
      "after_fate":    "dissatisfied_risk"
      //   DECISION-SPECIFIC fate names from recipe.fate_buckets
    }
    //   array of agents whose argmax fate changed between baseline
    //   and this variant. Empty array if nobody moved.
    //   THIS IS THE DEMO GOLD — name a specific agent on stage.
  ]
}
```

---

## 7. `variants[i].verdict`

The synthesizer's output: a final Gemini pass that reads the trace and
produces a verdict. **Can be one of:**

- `null` — when the run was made with `--no-synth`, or when synth was
  skipped by config.
- `{ "error": "synth failed: ..." }` — when the synth call failed.
  Frontend should not assume any other keys exist in this case.
- A full verdict object when synth succeeded.

The success shape is fixed by the prompt template in
`backend/engine/synthesizer.py`. Both trace files currently in the
repo were produced with `--no-synth` so `verdict` is `null` in both;
the shape below is what synth produces when enabled:

```jsonc
{
  "segments": [
    {
      "name": "Squeezed Power Users (Vibe Coders & Professionals)",
      //   plain-language cluster name, model-authored
      "risk": "high",
      //   string — "high" | "med" | "low" (these three are structural)
      "summary": "Users with 7M-25M token demand who are far too large for the 1M Free tier..."
    }
    // ... typically 3-5 segments
  ],

  "emergent_insight": "Social influence acts as a dangerous false-positive indicator for upgrade intent. Peer pressure ('Free is useless') successfully flipped multiple mid-tier users into leaning 'Max'...",
  //   string — the non-obvious pattern; the headline quote.

  "killlist": [
    "Squeezed Power Users (Vibe Coders & Professionals)",
    "Budget Downgraders (Students & Low-Demand)",
    "High-Volume Enterprise"
    //   array<string> — typically 3 segment names, top-risk first.
    //   Strings match segments[i].name when the model is well-behaved.
  ],

  "fate_breakdown": {
    "retained_engaged": 4,
    "retained_passive": 3,
    "dissatisfied_risk": 2,
    "lost": 1
    //   object<fate_bucket -> count>. Keys are DECISION-SPECIFIC fate
    //   names from recipe.fate_buckets. The model is INSTRUCTED to
    //   use exactly the recipe's fate vocabulary; if it deviates,
    //   treat extra keys gracefully and treat missing keys as 0.
  }
}
```

---

## 8. Dynamic vocabulary — structural constants vs decision-specific values

The hard rule: anything in the right column **must be read from data**,
never hardcoded.

### Structural constants (safe to hardcode in UI strings)

| Constant set                | Values                                                                        |
|----------------------------|-------------------------------------------------------------------------------|
| Action types               | `"persuade"`, `"broadcast"`, `"research"`, `"reconsider"`, `"hold"`           |
| Axis types                 | `"continuous"`, `"ordinal"`, `"categorical"`                                  |
| Axis distributions         | `"lognormal"`, `"normal"`, `"beta"`, `"categorical"`, `"uniform"`             |
| Verdict risk levels        | `"high"`, `"med"`, `"low"`                                                    |
| Top-level keys             | `decision`, `recipe`, `variants`, `deltas`, `population_diversity`, etc.      |
| Per-round structural keys  | `index`, `decisions`, `messages`, `positions_by_id`                           |
| Per-decision structural    | `agent_id`, `community`, `axis_values`, `backstory_hook`, `economics_facts`   |
| Per-decision delta keys    | `from`, `to`, `baseline_fates`, `variant_fates`, `fate_delta`, `loss_fate`, `net_loss_delta`, `segment_movements`, `named_movers` |
| Universal economics keys   | `your_community`, `your_characteristics`, `world_under_this_variant`          |
| Pricing-only economics key | `derived` (presence indicates pricing mode)                                   |

### Decision-specific values (NEVER hardcode)

| Value source                       | Example (pricing)         | Example (feature)               |
|-----------------------------------|---------------------------|---------------------------------|
| `recipe.decision_type`            | `"tier_restructure"`      | `"feature_default"`             |
| `recipe.communities[].name`       | `"casual_writers"`        | `"privacy_advocates"`           |
| `recipe.axes[].name`              | `"monthly_budget_usd"`    | `"privacy_sensitivity"`         |
| `recipe.position_space[]`         | `"stay_on_free"`, ...     | `"actively_embraces"`, ...      |
| `recipe.fate_buckets[]`           | `"churned"`, ...          | `"lost"`, `"dissatisfied_risk"` |
| `recipe.loss_fate`                | `"churned"`               | `"lost"`                        |
| `recipe.variants[].name`          | `"status_quo"`            | `"default_on_hard_opt_out"`     |
| `recipe.variants[].world_params`  | `{plans, available_plans}`| `{default_state, transcription_notice, opt_out_friction, data_sharing_default}` |
| `recipe.variants[].available_choices` | subset of position_space | subset of position_space     |
| Any `*_fates` / `fate_delta` keys | DECISION-SPECIFIC         | DECISION-SPECIFIC               |
| Any `axis_values` keys            | DECISION-SPECIFIC         | DECISION-SPECIFIC               |
| Any `economics_facts.world_under_this_variant` keys | DECISION-SPECIFIC | DECISION-SPECIFIC      |
| `economics_facts.derived.plans_compared` keys | DECISION-SPECIFIC plan names | DOES NOT EXIST       |

If you see the word "churn" anywhere in the frontend codebase as a
string literal, it's wrong. Read `recipe.loss_fate` instead. Same for
"free", "pro", "max", and any other pricing-shaped vocabulary.

---

## 9. Side-by-side example: pricing vs feature-default

These are **the actual values** from the two trace files in `runs/`.
Same `python run.py --decision "..."` call; the only difference is the
sentence passed in.

### Pricing run

`runs/test_pricing/comparison.json`

```text
decision:       "Anthropic is removing the Pro plan ($20/mo). Only Free and Max remain available."
decision_type:  "tier_restructure"
communities:    ["casual_writers", "software_engineers", "enterprise_researchers"]
axes:           ["monthly_budget_usd", "monthly_token_demand_M", "competitor_lock_in"]
position_space: ["stay_on_free", "stay_on_pro", "stay_on_pro_plus",
                 "upgrade_to_max", "downgrade_to_free", "churn_to_competitor"]
fate_buckets:   ["retained_premium", "retained_free", "churned"]
loss_fate:      "churned"
variants:       ["status_quo", "remove_pro", "compromise_tier"]
variants[0].world_params keys: ["plans", "available_plans"]
variants[0].available_choices: ["stay_on_free", "stay_on_pro", "upgrade_to_max", "churn_to_competitor"]

economics_facts (agent 0, variant 1):
  has "derived" (decision_type is in pricing registry)
  derived.plans_compared keys: ["free", "max"]
```

Sample named mover:

```text
agent#2 (software_engineers):
  before_choice: "stay_on_free"
  after_choice:  "churn_to_competitor"
  before_fate:   "retained_free"
  after_fate:    "churned"
  backstory:     "Frequent user of the mobile app during long train commutes"
```

### Feature-default run

`runs/test_feature/comparison.json`

```text
decision:       "Should we make AI note-taking ON by default for all users (currently opt-in)?
                 Privacy advocates are likely to push back; productivity-focused users might welcome it."
decision_type:  "feature_default"
communities:    ["privacy_advocates", "productivity_maximizers", "corporate_standard_users"]
axes:           ["privacy_sensitivity", "weekly_meeting_hours", "regulatory_compliance_burden"]
position_space: ["actively_embraces", "passively_accepts", "manually_opts_in",
                 "manually_disables", "complains_and_disables", "churns_over_privacy",
                 "ignores_completely"]
fate_buckets:   ["retained_engaged", "retained_passive", "dissatisfied_risk", "lost"]
loss_fate:      "lost"
variants:       ["status_quo_opt_in", "default_on_soft_opt_out", "default_on_hard_opt_out"]
variants[0].world_params keys: ["default_state", "transcription_notice",
                                 "opt_out_friction", "data_sharing_default"]
variants[0].available_choices: ["manually_opts_in", "ignores_completely"]
                              // status quo only offers passive vs opt-in;
                              // no "complains" or "churns" — nobody is being forced

economics_facts (agent 0, variant 1):
  has NO "derived" (decision_type is not in pricing registry)
  only your_community / your_characteristics / world_under_this_variant
```

Sample named mover (different vocabulary entirely):

```text
agent#1 (privacy_advocates):
  before_choice: "ignores_completely"
  after_choice:  "complains_and_disables"
  before_fate:   "retained_passive"
  after_fate:    "dissatisfied_risk"
```

### What changes between the two

- Every community name is different
- Every axis name is different
- Every position name is different
- Every fate bucket is different
- The loss_fate string is different (`"churned"` vs `"lost"`)
- Variant names are different
- `world_params` is a completely different shape (pricing has `plans`
  with `price_usd_per_mo`+`cap_M_tokens`; feature has `default_state` +
  policy flags)
- `economics_facts` has `derived` in pricing, doesn't in feature
- The natural `available_choices` per variant differs — pricing's
  status_quo has 4 options; feature's status_quo has only 2

**The frontend should look identical in layout for both** — that's the
point. The labels, axis names, bucket counts all flow from the trace.

---

## 10. How to produce a trace

All commands run from the `backend/` directory.

### Full run (architect + sampler + 2-4 variants + diversity + deltas + optional synthesis)

```bash
# Default — Anthropic Pro removal:
python run.py --n 10 --rounds 2 --concurrency 6

# Any decision:
python run.py \
  --decision "Should we make AI note-taking ON by default?" \
  --n 10 --rounds 2 --concurrency 6 --no-synth \
  --out-dir runs/test_feature
```

Typical knobs and runtime (free-tier Gemini):

| Setting           | Value                  | Runtime impact                                    |
|-------------------|------------------------|---------------------------------------------------|
| `--n`             | 8–30 (default 15)      | linear in n; n=10 → ~50–80 Gemini calls           |
| `--rounds`        | 2–5 (default 3)        | each round adds n decide calls per variant        |
| `--concurrency`   | 1–8 (default 4)        | bounds in-flight Gemini calls; higher=faster      |
| `--no-synth`      | flag                   | skip per-variant synth (saves ~1 call per variant)|
| `--mock`          | flag                   | no API; uses a canned recipe (verdict will be null) |
| `--seed`          | integer (default 7)    | reproducibility                                   |
| `--decision`      | string                 | the only required input for a genuinely new domain |

**Expected wall time**: n=10, rounds=2, 3 variants ≈ 3.5 minutes,
~70 Gemini calls. n=20, rounds=3, 3 variants ≈ 10–15 minutes. The
free-tier rate limit is the bottleneck.

### Architect only (~15-20 seconds)

For a fast preview of the architect's recipe without running the full
pipeline:

```bash
python tests/inspect_architect.py "<your decision sentence>"
```

Output: pretty-printed recipe to stdout + `runs/last_recipe.json`.
One Gemini call. Useful to confirm the architect picked a coherent
domain vocabulary before committing to a multi-minute run.

### Engine sanity check (no API, instant)

```bash
python tests/test_memory_landing.py
```

Verifies that a message sent in round 1 lands in the recipient's
round 2 decide prompt. If this fails, the engine is broken and no
trace should be trusted. Mock brain; no API calls.

---

## 11. Things the frontend must NOT assume

### Vocabulary
- **Never hardcode**: any community name, axis name, position name,
  fate name, variant name, world_params key, or `economics_facts.derived`
  plan name. Read everything from `recipe.*` and the per-trace data.
- **Never assume "churn"**, "free", "pro", "max", "subscribers", or
  any pricing-shaped string is present. Two of the three traces
  currently in the repo do not contain the word "churn" at all.
- **Never assume the action menu has only 5 actions in display order**.
  The five action types are structural, but the frontend should be
  prepared to render any of them and degrade gracefully on unknown
  types (the engine itself rewrites unknown action types to "hold",
  but the trace will never contain an unknown type).

### Nullables and optional fields

| Field                                    | Possible values                                        |
|------------------------------------------|--------------------------------------------------------|
| `variants[i].verdict`                    | `null` (if `--no-synth`), `{error: str}`, or full obj  |
| `recipe.loss_fate`                       | possibly empty string `""` (frontend should fall back) |
| `delta.net_loss_delta`                   | `null` if loss_fate is empty                           |
| `delta.named_movers`                     | possibly `[]`                                          |
| `delta.segment_movements`                | possibly `[]`                                          |
| `rounds[r].messages`                     | possibly `[]` (a round with all-hold / all-research actions emits no messages) |
| `population_diversity.flags`             | possibly `[]`                                          |
| `recipe_validation_issues`               | possibly `[]`                                          |
| `recipe.correlations`                    | possibly `[]`                                          |
| `recipe.backstory_hooks`                 | possibly `[]` (mock recipe sometimes ships short)      |
| `axis_values[<axis_name>]`               | `number`, `string` (categorical), or `null`            |
| `economics_facts.derived`                | **absent entirely** when decision_type is not pricing  |
| `economics_facts.your_characteristics.<axis>` | possibly `null` for ill-formed axes               |

### Decision-type-specific surfaces

- `economics_facts.derived` only exists when
  `recipe.decision_type ∈ {pricing_change, pricing_removal,
  tier_restructure, price_increase}`. For all other decision_types,
  fall back to rendering `your_characteristics` + `world_under_this_variant`.
- `world_params.plans` only exists for pricing-shaped decisions. Other
  decisions put completely different keys here. Render `world_params`
  as a generic key/value tree.

### Sampling realities

- `population_diversity.communities_populated` can be **less than**
  `recipe.communities.length` at small n. A community defined in the
  recipe may not appear in the sample. Don't render an empty bucket
  with zero count as an error.
- `population_diversity.unique_backstory_ratio` below 0.7 will be
  flagged in `population_diversity.flags`. Below 0.7 is a real warning
  worth surfacing.
- `agents[k].axis_values[<axis>]` for a categorical axis is a string
  from the axis's `levels`. For continuous axes it's a number. The
  same trace can mix both depending on `recipe.axes[].type`.

### Cross-variant joins

- The same `agent_id` refers to the same sampled agent across all
  variants. Cross-variant joins on `agent_id` are safe and meaningful
  (the comparator deep-copies seeds so axis_values/community/backstory
  are stable per id).
- The same `agent_id` MAY have different `economics_facts.derived`
  across variants if the decision_type is pricing — variants change
  `world_params.plans` so the bill math changes.
- Joining on `community` name across decisions is meaningless — every
  decision has its own community vocabulary. Only join within one
  trace.

### Message linkage

- Messages do not have a `round` field embedded — round is the parent
  array's `index`. The recipient sees the message in their **next**
  round's decide prompt (round-N messages → round-(N+1) memory).
- Persuade `args.target_id` may arrive as `"agent#5"` rather than `5`.
  Don't trust it; use the `messages[].to` integer for authoritative
  recipient ids.

### Verdict robustness

- `verdict.killlist[i]` strings *should* match a `verdict.segments[k].name`,
  but the model occasionally drifts. Treat the killlist as ordered
  segment hints; if a string doesn't match a segment, just render the
  string itself.
- `verdict.fate_breakdown` keys *should* be a subset of
  `recipe.fate_buckets`. If extras appear, treat them gracefully; if
  bucket members are missing, treat them as 0.

### Stability

- `comparison.json` is **overwritten** on every `python run.py`. Snapshot
  it if you care about a specific run.
- Field ordering in JSON output is stable (the Python `json.dumps`
  default + dataclass ordering). Don't rely on order for correctness;
  do use top-level keys to navigate.
- The schema described here is the contract as of the trace files
  currently in `backend/runs/`. Any future field additions will be
  ADDITIVE; the frontend should be tolerant of new top-level or nested
  keys and not crash on them.

---

## TL;DR for the frontend dev

You're rendering `comparison.json`. The shape never changes; the
**labels** inside always do. Anything that looks like a domain term
("churn", "Pro", "privacy") was invented by the architect from the
decision string and lives in `recipe.*`. Read it from there. The
five action types and the high/med/low risk levels are the only
domain strings that are safe to hardcode.

The two most useful arrays to drive UI off:

- `variants[i].positions_by_round` — round-by-round commitment per
  agent (for the swarm-animation view).
- `deltas[i].named_movers` — specific agents whose fate changed
  between baseline and this variant (for the headline "this person
  flipped" callouts on stage).

Render the same layout for any decision. Treat every label as a
string you pulled out of the trace.
