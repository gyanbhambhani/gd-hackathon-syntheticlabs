"use client";

import {
  fateCount,
  fateTotal,
  humanize,
} from "@/lib/adapter";
import { makeFateColorMap } from "@/lib/colors";
import {
  isVerdictError,
  isVerdictFull,
  type RiskLevel,
  type Trace,
  type VariantVerdict,
} from "@/lib/types";
import { FateBar } from "./FateBar";

// One of THREE hardcodable risk strings (per spec).
const RISK_STYLE: Record<
  RiskLevel,
  { ring: string; bg: string; label: string }
> = {
  high: {
    ring: "var(--color-danger)",
    bg: "var(--color-danger-soft)",
    label: "high risk",
  },
  med: {
    ring: "var(--color-warn)",
    bg: "rgba(245, 158, 11, 0.14)",
    label: "med risk",
  },
  low: {
    ring: "var(--color-ok)",
    bg: "rgba(16, 185, 129, 0.14)",
    label: "low risk",
  },
};

function riskStyle(risk: string) {
  if (risk === "high" || risk === "med" || risk === "low") {
    return RISK_STYLE[risk];
  }
  return {
    ring: "#52525b",
    bg: "rgba(82, 82, 91, 0.16)",
    label: humanize(risk),
  };
}

interface Props {
  trace: Trace;
  verdict: VariantVerdict;
  variantName: string;
}

export function Verdict({ trace, verdict, variantName }: Props) {
  if (verdict === null) {
    return (
      <section className="panel p-5 space-y-1">
        <h2 className="text-lg font-medium">Verdict</h2>
        <p className="text-sm text-zinc-400">
          Synthesis skipped{" "}
          <span className="text-zinc-500">(--no-synth)</span> for{" "}
          <span className="text-zinc-300">{humanize(variantName)}</span>. Run
          again without that flag to get a model-authored verdict.
        </p>
      </section>
    );
  }

  if (isVerdictError(verdict)) {
    return (
      <section className="panel p-5 space-y-2">
        <h2 className="text-lg font-medium">Verdict</h2>
        <p
          className="text-sm font-mono"
          style={{ color: "var(--color-danger)" }}
        >
          {verdict.error}
        </p>
      </section>
    );
  }

  if (!isVerdictFull(verdict)) {
    return null;
  }

  const lossFate =
    trace.recipe.loss_fate && trace.recipe.loss_fate.length > 0
      ? trace.recipe.loss_fate
      : null;

  const breakdownBuckets = Array.from(
    new Set([
      ...trace.recipe.fate_buckets,
      ...Object.keys(verdict.fate_breakdown ?? {}),
    ]),
  );
  const fateColors = makeFateColorMap(breakdownBuckets, lossFate);
  const colorForFate = (b: string) => fateColors.get(b) ?? "var(--cat-0)";

  const segByName = new Map(verdict.segments.map((s) => [s.name, s]));
  const totalBreakdown = fateTotal(verdict.fate_breakdown);

  return (
    <section className="panel p-5 space-y-5">
      <header className="space-y-1">
        <div className="text-[11px] uppercase tracking-wider text-zinc-500">
          Verdict · {humanize(variantName)}
        </div>
        <h2 className="text-lg font-medium">Synthesizer output</h2>
      </header>

      {verdict.emergent_insight && (
        <blockquote className="border-l-2 pl-4 py-1 text-base md:text-lg leading-snug text-zinc-100 italic"
          style={{ borderColor: "var(--color-danger)" }}
        >
          {verdict.emergent_insight}
        </blockquote>
      )}

      {verdict.segments?.length > 0 && (
        <div className="space-y-3">
          <div className="text-[11px] uppercase tracking-wider text-zinc-500">
            Segments
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {verdict.segments.map((s) => {
              const r = riskStyle(s.risk);
              return (
                <article
                  key={s.name}
                  className="rounded-lg p-3 space-y-2"
                  style={{
                    background: r.bg,
                    border: `1px solid ${r.ring}`,
                  }}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="text-sm font-medium text-zinc-100">
                      {s.name}
                    </h3>
                    <span
                      className="text-[10px] uppercase tracking-wider mono"
                      style={{ color: r.ring }}
                    >
                      {r.label}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-300 leading-snug">
                    {s.summary}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {verdict.killlist?.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] uppercase tracking-wider text-zinc-500">
            Kill list
          </div>
          <ol className="space-y-1">
            {verdict.killlist.map((name, i) => {
              const seg = segByName.get(name);
              const r = seg ? riskStyle(seg.risk) : null;
              return (
                <li
                  key={`${name}-${i}`}
                  className="flex items-baseline gap-3 text-sm"
                >
                  <span className="mono text-zinc-500 w-5">{i + 1}.</span>
                  <span className="text-zinc-100">{name}</span>
                  {r && (
                    <span
                      className="text-[10px] uppercase tracking-wider mono"
                      style={{ color: r.ring }}
                    >
                      {r.label}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </div>
      )}

      {verdict.fate_breakdown && totalBreakdown > 0 && (
        <FateBar
          label="Synthesizer fate breakdown"
          fates={verdict.fate_breakdown}
          buckets={breakdownBuckets}
          colorFor={colorForFate}
          lossFate={lossFate}
        />
      )}
    </section>
  );
}

// re-export to keep imports tidy
export { fateCount };
