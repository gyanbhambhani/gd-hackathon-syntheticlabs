"use client";

import { useEffect, useMemo, useState } from "react";
import { BUNDLED_TRACES } from "@/lib/data";
import { baselineVariant, headlineDelta } from "@/lib/adapter";
import type { Trace } from "@/lib/types";
import { Header } from "@/components/Header";
import { Swarm } from "@/components/Swarm";
import { Verdict } from "@/components/Verdict";
import { DiversityBadge } from "@/components/DiversityBadge";
import { TraceLoader, type HistoryItem } from "@/components/TraceLoader";
import { RunForm } from "@/components/RunForm";
import { Recommendation } from "@/components/Recommendation";

// Pick the variant with the largest absolute headline delta so the hero
// number always has visual punch on stage. Falls back to first non-
// baseline, then baseline.
function pickDefaultVariant(trace: Trace): string {
  const variants = trace.variants;
  if (variants.length === 0) return "";
  const base = baselineVariant(trace);
  const baseName = base?.meta.variant ?? "";
  let bestName = variants[1]?.meta.variant ?? baseName;
  let bestAbs = -1;
  for (const d of trace.deltas ?? []) {
    const h = headlineDelta(trace, d);
    const v = h.value === null ? 0 : Math.abs(h.value);
    if (v > bestAbs) {
      bestAbs = v;
      bestName = d.to;
    }
  }
  return bestName;
}

interface ActiveTrace {
  source: "bundle" | "history";
  id: string; // stable id for the active selection (matches bundle id or history id)
  label: string;
  trace: Trace;
}

function makeHistoryId(): string {
  return `run_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export default function Page() {
  const [history, setHistory] = useState<HistoryItem[]>([]);

  const [active, setActive] = useState<ActiveTrace>(() => ({
    source: "bundle",
    id: BUNDLED_TRACES[0].id,
    label: BUNDLED_TRACES[0].label,
    trace: BUNDLED_TRACES[0].trace,
  }));

  const [selectedVariant, setSelectedVariant] = useState<string>(() =>
    pickDefaultVariant(BUNDLED_TRACES[0].trace),
  );

  useEffect(() => {
    setSelectedVariant(pickDefaultVariant(active.trace));
  }, [active]);

  const trace = active.trace;
  const variant = useMemo(
    () =>
      trace.variants.find((v) => v.meta.variant === selectedVariant) ??
      trace.variants[0],
    [trace, selectedVariant],
  );
  const recipeIssues = trace.recipe_validation_issues ?? [];

  function ingestNewTrace(
    sourceLabel: string,
    newTrace: Trace,
    kind: "live" | "custom",
  ) {
    const id = makeHistoryId();
    const item: HistoryItem = {
      id,
      label: sourceLabel,
      decision: newTrace.decision,
      decisionType: newTrace.recipe?.decision_type ?? "",
      source: kind,
      ranAt: Date.now(),
      trace: newTrace,
    };
    setHistory((h) => [item, ...h]);
    setActive({
      source: "history",
      id,
      label: sourceLabel,
      trace: newTrace,
    });
  }

  return (
    <main className="min-h-screen pb-16">
      <div className="max-w-[1400px] mx-auto px-5 md:px-8 pt-6 space-y-6">
        <nav className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-white" />
            <span className="text-sm font-medium tracking-tight">
              Synthetic Lab
            </span>
            <span className="text-[11px] text-zinc-500 mono">
              decision trace renderer
            </span>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-zinc-500">
            <span className="mono">{active.label}</span>
            {history.length > 0 && (
              <span className="mono">
                {history.length} past run{history.length === 1 ? "" : "s"}
              </span>
            )}
          </div>
        </nav>

        <RunForm
          onLoadCustom={(label, t) => ingestNewTrace(label, t, "live")}
        />

        <TraceLoader
          currentSourceId={active.id}
          history={history}
          onSelectBundle={(id) => {
            const b = BUNDLED_TRACES.find((x) => x.id === id);
            if (!b) return;
            setActive({
              source: "bundle",
              id: b.id,
              label: b.label,
              trace: b.trace,
            });
          }}
          onSelectHistory={(id) => {
            const h = history.find((x) => x.id === id);
            if (!h) return;
            setActive({
              source: "history",
              id: h.id,
              label: h.label,
              trace: h.trace,
            });
          }}
          onLoadCustom={(label, t) => ingestNewTrace(label, t, "custom")}
          onClearHistory={() => setHistory([])}
        />

        {recipeIssues.length > 0 && (
          <div
            className="rounded px-4 py-2 text-[12px] mono flex flex-wrap gap-2"
            style={{
              background: "var(--color-danger-soft)",
              color: "var(--color-danger)",
              border: "1px solid var(--color-danger)",
            }}
          >
            <span className="uppercase tracking-wider">recipe warnings:</span>
            {recipeIssues.map((i, k) => (
              <span key={k}>{i}</span>
            ))}
          </div>
        )}

        <Recommendation trace={trace} onSelectVariant={setSelectedVariant} />

        <Header
          trace={trace}
          selectedVariant={selectedVariant}
          onSelectVariant={setSelectedVariant}
        />

        <DiversityBadge
          diversity={trace.population_diversity}
          recipeIssues={recipeIssues}
        />

        {variant && <Swarm trace={trace} variant={variant} />}

        {variant && (
          <Verdict
            trace={trace}
            verdict={variant.verdict}
            variantName={variant.meta.variant}
          />
        )}

        <footer className="pt-6 text-[11px] text-zinc-500 mono">
          rendered from{" "}
          {active.source === "bundle" ? "bundled" : "past run"}{" "}
          comparison.json · same components, every label flows from
          recipe.*
        </footer>
      </div>
    </main>
  );
}
