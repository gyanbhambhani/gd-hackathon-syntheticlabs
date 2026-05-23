// All label resolution lives here. No component touches raw decision-
// specific keys; every selector returns view-model data with humanized
// strings and safe fallbacks.

import type {
  Agent,
  AxisValue,
  Delta,
  Message,
  NamedMover,
  Position,
  Round,
  Trace,
  Variant,
} from "./types";

// snake_case / kebab-case → "Sentence case" for DISPLAY ONLY.
// Never mutates the underlying key; only used at render time.
export function humanize(label: string | null | undefined): string {
  if (label === null || label === undefined) return "";
  const s = String(label).trim();
  if (!s) return "";
  const spaced = s
    .replace(/[_\-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function getLossFate(trace: Trace): string | null {
  const lf = trace.recipe?.loss_fate;
  return lf && lf.length > 0 ? lf : null;
}

export function fateOf(trace: Trace, choice: string): string {
  return trace.recipe?.position_to_fate?.[choice] ?? "unknown";
}

// THE headline number. baseline → variant.
// If loss_fate is set, use net_loss_delta. Otherwise, fall back to
// half the total absolute movement across fate buckets — a generic
// "how much did fates rearrange" magnitude.
export function headlineDelta(
  trace: Trace,
  delta: Delta,
): { value: number | null; fateKey: string | null; fallback: boolean } {
  const lossFate = getLossFate(trace);
  if (lossFate && delta.loss_fate) {
    const v =
      delta.net_loss_delta !== null && delta.net_loss_delta !== undefined
        ? delta.net_loss_delta
        : (delta.fate_delta?.[lossFate] ?? 0);
    return { value: v, fateKey: lossFate, fallback: false };
  }
  // fallback: total absolute movement / 2 (every move counts on both sides)
  const moves = Object.values(delta.fate_delta ?? {}).reduce(
    (acc, n) => acc + Math.abs(n),
    0,
  );
  return { value: Math.round(moves / 2), fateKey: null, fallback: true };
}

export function positionsByRound(variant: Variant): Position[][] {
  return variant.positions_by_round ?? [];
}

export function agentsById(variant: Variant): Map<number, Agent> {
  const m = new Map<number, Agent>();
  for (const a of variant.agents ?? []) m.set(a.id, a);
  return m;
}

export function messagesForRound(variant: Variant, roundIdx: number): Message[] {
  // roundIdx is 1-based to match the contract; rounds[] is 0-indexed
  const r = (variant.rounds ?? []).find((x) => x.index === roundIdx);
  return r?.messages ?? [];
}

// Contract §4.2.2 join: agents whose choice changed between r-1 → r
// were influenced by senders of rounds[r-1].messages targeting them.
// Uses messages[].to (int), NOT args.target_id (which may be malformed).
export function flipInfluencers(
  variant: Variant,
  agentId: number,
  roundIdx: number,
): number[] {
  if (roundIdx <= 1) return [];
  const positions = positionsByRound(variant);
  const prev = positions[roundIdx - 2]?.find((p) => p.agent_id === agentId);
  const curr = positions[roundIdx - 1]?.find((p) => p.agent_id === agentId);
  if (!prev || !curr) return [];
  if (prev.choice === curr.choice) return [];
  const priorRound = (variant.rounds ?? []).find(
    (r) => r.index === roundIdx - 1,
  );
  if (!priorRound) return [];
  const senders: number[] = [];
  for (const m of priorRound.messages ?? []) {
    if (m.to === agentId) senders.push(m.from);
  }
  return Array.from(new Set(senders));
}

// Round positions array, padded to all agents (for animation safety).
export function positionsAtRound(
  variant: Variant,
  roundIdx: number,
): Map<number, Position> {
  const out = new Map<number, Position>();
  const arr = positionsByRound(variant)[roundIdx - 1] ?? [];
  for (const p of arr) out.set(p.agent_id, p);
  return out;
}

// Distinct community names actually appearing in this variant's agents.
export function communitiesInVariant(variant: Variant): string[] {
  const seen = new Set<string>();
  for (const a of variant.agents ?? []) seen.add(a.community);
  return Array.from(seen);
}

// Format an axis value for display.
//   boolean  → "yes" / "no"
//   number   → fixed-precision string scaled by magnitude
//   string   → humanized (snake_case → "Sentence case")
//   null     → "—"
// Display only; never mutates the raw value used for joins.
export function fmtAxisValue(v: AxisValue): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "number") {
    if (Number.isInteger(v)) return String(v);
    return v.toFixed(Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2);
  }
  return humanize(String(v));
}

// fate_buckets ∪ baseline_fates ∪ variant_fates, preserving recipe order.
export function allFateBucketsForDelta(
  trace: Trace,
  delta: Delta,
): string[] {
  const ordered = trace.recipe?.fate_buckets ?? [];
  const seen = new Set<string>(ordered);
  const out = [...ordered];
  for (const k of Object.keys(delta.baseline_fates ?? {})) {
    if (!seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  }
  for (const k of Object.keys(delta.variant_fates ?? {})) {
    if (!seen.has(k)) {
      seen.add(k);
      out.push(k);
    }
  }
  return out;
}

// Total count for a fates map (missing keys = 0 per §6).
export function fateTotal(m: Record<string, number> | undefined): number {
  if (!m) return 0;
  let t = 0;
  for (const v of Object.values(m)) t += v ?? 0;
  return t;
}

export function fateCount(
  m: Record<string, number> | undefined,
  key: string,
): number {
  if (!m) return 0;
  return m[key] ?? 0;
}

// Map distinct strings → stable indices for category color ramps.
export function categoryIndex(values: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const v of values) {
    if (!m.has(v)) m.set(v, m.size);
  }
  return m;
}

export interface MoverSummary {
  mover: NamedMover;
  beforeFateLabel: string;
  afterFateLabel: string;
  beforeChoiceLabel: string;
  afterChoiceLabel: string;
}

export function summarizeMover(m: NamedMover): MoverSummary {
  return {
    mover: m,
    beforeFateLabel: humanize(m.before_fate),
    afterFateLabel: humanize(m.after_fate),
    beforeChoiceLabel: humanize(m.before_choice),
    afterChoiceLabel: humanize(m.after_choice),
  };
}

export function variantByName(trace: Trace, name: string): Variant | null {
  return (trace.variants ?? []).find((v) => v.meta.variant === name) ?? null;
}

export function baselineVariant(trace: Trace): Variant | null {
  return trace.variants?.[0] ?? null;
}

export function deltaTo(trace: Trace, variantName: string): Delta | null {
  return (
    (trace.deltas ?? []).find((d) => d.to === variantName) ?? null
  );
}

export function safeRounds(variant: Variant): Round[] {
  return variant.rounds ?? [];
}

// ---------------------------------------------------------------------
// Recommendation: "what should the company actually do?"
//
// Derived purely from the deltas + recipe so it works even when the
// synthesizer was skipped (--no-synth). The synthesizer's
// emergent_insight, if present, is surfaced as supporting reasoning.
// ---------------------------------------------------------------------

export type Verdict_t = "ship" | "hold" | "tie" | "needs_more_data";

export interface VariantScore {
  variant: string;
  score: number; // lower = better. 0 for baseline.
  scoreLabel: string; // e.g. "+2 churned"
  net_loss_delta: number | null;
  totalMovement: number; // |fate_delta| sum, for tiebreak
  namedMoverCount: number;
  fallback: boolean; // true if we had to use total movement (no loss_fate)
}

export interface Recommendation {
  verdict: Verdict_t;
  pick: string; // the variant name to act on (baseline = hold)
  baseline: string;
  isBaseline: boolean;
  headline: string; // human one-liner
  rationale: string; // longer sentence with the numbers
  confidence: "high" | "med" | "low";
  ranked: VariantScore[];
  insight?: string; // verdict.emergent_insight if available
}

export function rankVariants(trace: Trace): VariantScore[] {
  const baseline = baselineVariant(trace);
  if (!baseline) return [];
  const baselineName = baseline.meta.variant;
  const lossFate = getLossFate(trace);

  const rows: VariantScore[] = [];

  // Baseline row — zero by construction.
  rows.push({
    variant: baselineName,
    score: 0,
    scoreLabel: "baseline",
    net_loss_delta: 0,
    totalMovement: 0,
    namedMoverCount: 0,
    fallback: lossFate === null,
  });

  for (const d of trace.deltas ?? []) {
    const h = headlineDelta(trace, d);
    // score: smaller loss is better. If no loss_fate, fall back to
    // total movement magnitude (more churn = worse).
    const score = h.fallback
      ? Math.abs(h.value ?? 0)
      : (h.value ?? 0);
    const totalMovement = Object.values(d.fate_delta ?? {}).reduce(
      (acc, n) => acc + Math.abs(n),
      0,
    );
    const label = h.fallback
      ? `${score} movements`
      : `${(h.value ?? 0) >= 0 ? "+" : ""}${h.value} ${humanize(
          h.fateKey ?? "",
        )}`;
    rows.push({
      variant: d.to,
      score,
      scoreLabel: label,
      net_loss_delta: d.net_loss_delta,
      totalMovement,
      namedMoverCount: (d.named_movers ?? []).length,
      fallback: h.fallback,
    });
  }

  // Stable sort: lower score wins, then less total movement, then
  // recipe variant order.
  const order = new Map<string, number>();
  (trace.recipe.variants ?? []).forEach((v, i) => order.set(v.name, i));
  rows.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    if (a.totalMovement !== b.totalMovement)
      return a.totalMovement - b.totalMovement;
    return (order.get(a.variant) ?? 0) - (order.get(b.variant) ?? 0);
  });
  return rows;
}

export function recommend(trace: Trace): Recommendation {
  const baseline = baselineVariant(trace);
  const baselineName = baseline?.meta.variant ?? "";
  const ranked = rankVariants(trace);

  if (ranked.length === 0) {
    return {
      verdict: "needs_more_data",
      pick: baselineName,
      baseline: baselineName,
      isBaseline: true,
      headline: "No data yet.",
      rationale: "No variants ran.",
      confidence: "low",
      ranked: [],
    };
  }
  if (ranked.length === 1) {
    return {
      verdict: "needs_more_data",
      pick: baselineName,
      baseline: baselineName,
      isBaseline: true,
      headline: "Only the baseline ran.",
      rationale:
        "Need at least one alternative variant to make a recommendation.",
      confidence: "low",
      ranked,
    };
  }

  const lossFate = getLossFate(trace);
  const lossLabel = lossFate ? humanize(lossFate) : "movement";
  const best = ranked[0];
  const second = ranked[1];
  const isBaselineBest = best.variant === baselineName;
  const gap = Math.abs(second.score - best.score);

  // Confidence: how clearly does the winner separate from #2?
  // Use a population-normalised threshold so n=10 and n=30 feel right.
  const n = baseline?.meta.n ?? 10;
  const gapPct = gap / Math.max(n, 1);
  const confidence: "high" | "med" | "low" =
    gapPct >= 0.2 ? "high" : gapPct >= 0.05 ? "med" : "low";

  // Find the synth insight for the winning variant if present.
  const winningVariant = trace.variants.find(
    (v) => v.meta.variant === best.variant,
  );
  const v = winningVariant?.verdict;
  let insight: string | undefined;
  if (v && typeof v === "object" && "emergent_insight" in v) {
    insight = (v as { emergent_insight: string }).emergent_insight;
  }

  if (isBaselineBest) {
    // Baseline ≤ every alternative.
    const worstAlt = ranked[ranked.length - 1];
    const verdict: Verdict_t = gap === 0 ? "tie" : "hold";
    const headline =
      verdict === "tie"
        ? `Toss-up — no variant beats ${humanize(baselineName)}`
        : `Hold — keep ${humanize(baselineName)}`;
    const rationale = best.fallback
      ? `Baseline ties or beats every variant on total population movement. ` +
        `Worst alternative is ${humanize(worstAlt.variant)} (${worstAlt.scoreLabel}).`
      : `Every alternative variant produced ≥0 net ${lossLabel} ` +
        `vs baseline. Worst is ${humanize(worstAlt.variant)} at ` +
        `${worstAlt.scoreLabel} out of n=${n}.`;
    return {
      verdict,
      pick: baselineName,
      baseline: baselineName,
      isBaseline: true,
      headline,
      rationale,
      confidence,
      ranked,
      insight,
    };
  }

  // A variant wins.
  const baselineRow = ranked.find((r) => r.variant === baselineName)!;
  const diffFromBaseline = best.score - baselineRow.score;
  const isWinByBaselineCompare = diffFromBaseline < 0;
  const verdict: Verdict_t = "ship";
  const headline = `Ship — ${humanize(best.variant)}`;
  const winnerNetText = best.fallback
    ? best.scoreLabel
    : `${best.scoreLabel} vs ${humanize(baselineName)}`;

  const rationale = best.fallback
    ? `${humanize(best.variant)} produces the least disruption ` +
      `(${winnerNetText}). Runner-up: ${humanize(second.variant)} ` +
      `(${second.scoreLabel}).`
    : `${humanize(best.variant)} ${
        isWinByBaselineCompare ? "reduces" : "produces"
      } ${lossLabel} the most among the variants (` +
      `${winnerNetText}, out of n=${n}). Runner-up: ` +
      `${humanize(second.variant)} (${second.scoreLabel}).`;

  return {
    verdict,
    pick: best.variant,
    baseline: baselineName,
    isBaseline: false,
    headline,
    rationale,
    confidence,
    ranked,
    insight,
  };
}
