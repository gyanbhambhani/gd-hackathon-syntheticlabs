"use client";

import { useEffect, useMemo, useState } from "react";
import { BUNDLED_TRACES } from "@/lib/data";
import { baselineVariant, headlineDelta } from "@/lib/adapter";
import {
  clearAllHistory,
  deleteHistoryItem,
  fetchHistoryItem,
  fetchHistoryList,
} from "@/lib/runApi";
import type { Trace } from "@/lib/types";
import { Header } from "@/components/Header";
import { Swarm } from "@/components/Swarm";
import { Verdict } from "@/components/Verdict";
import { DiversityBadge } from "@/components/DiversityBadge";
import { TraceLoader, type HistoryItem } from "@/components/TraceLoader";
import { RunForm } from "@/components/RunForm";
import { Recommendation } from "@/components/Recommendation";
import { TraceActions } from "@/components/TraceActions";
import { Hero } from "@/components/Hero";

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
  id: string; // bundle id, or backend-issued history id
  label: string;
  trace: Trace;
}

function localFallbackId(): string {
  return `local_${Date.now().toString(36)}_${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

export default function Page() {
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [loadingHistoryId, setLoadingHistoryId] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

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

  // Hydrate persisted runs from the backend on first load so a refresh
  // never loses the user's history.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const items = await fetchHistoryList();
        if (cancelled) return;
        const mapped: HistoryItem[] = items.map((m) => ({
          id: m.id,
          label:
            m.decision.length > 60
              ? m.decision.slice(0, 60) + "…"
              : m.decision,
          decision: m.decision,
          decisionType: m.decision_type,
          source: "live",
          ranAt: m.ran_at_ms,
          trace: null, // lazy — fetched on first click
          headline: m.headline ?? null,
          pick: m.pick ?? null,
          action: m.action ?? null,
        }));
        setHistory(mapped);
      } catch {
        // backend offline → just show bundled samples, no error UI
      } finally {
        if (!cancelled) setHydrated(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const trace = active.trace;
  const variant = useMemo(
    () =>
      trace.variants.find((v) => v.meta.variant === selectedVariant) ??
      trace.variants[0],
    [trace, selectedVariant],
  );
  const recipeIssues = trace.recipe_validation_issues ?? [];

  // Called when a new run completes (live or drag-dropped). For live
  // runs the backend has already persisted the trace and returned its
  // id via the `complete` event's `saved` field; we adopt that id so
  // the pill round-trips with the disk file.
  function ingestNewTrace(
    sourceLabel: string,
    newTrace: Trace,
    kind: "live" | "custom",
    savedId?: string,
  ) {
    const id = savedId ?? localFallbackId();
    const item: HistoryItem = {
      id,
      label: sourceLabel,
      decision: newTrace.decision,
      decisionType: newTrace.recipe?.decision_type ?? "",
      source: kind,
      ranAt: Date.now(),
      trace: newTrace,
      headline:
        newTrace.final_recommendation &&
        typeof newTrace.final_recommendation === "object" &&
        "headline" in newTrace.final_recommendation
          ? (newTrace.final_recommendation as { headline?: string })
              .headline ?? null
          : null,
    };
    setHistory((h) => [item, ...h.filter((x) => x.id !== id)]);
    setActive({ source: "history", id, label: sourceLabel, trace: newTrace });
  }

  async function activateHistory(id: string) {
    const item = history.find((h) => h.id === id);
    if (!item) return;
    if (item.trace) {
      setActive({
        source: "history",
        id,
        label: item.label,
        trace: item.trace,
      });
      return;
    }
    setLoadingHistoryId(id);
    try {
      const trace = await fetchHistoryItem(id);
      setHistory((h) =>
        h.map((x) => (x.id === id ? { ...x, trace } : x)),
      );
      setActive({ source: "history", id, label: item.label, trace });
    } catch (e) {
      console.error("history fetch failed", e);
    } finally {
      setLoadingHistoryId(null);
    }
  }

  async function removeHistory(id: string) {
    try {
      await deleteHistoryItem(id);
    } catch {
      // tolerate — UI removal still proceeds so the user isn't stuck
    }
    setHistory((h) => h.filter((x) => x.id !== id));
    if (active.id === id) {
      setActive({
        source: "bundle",
        id: BUNDLED_TRACES[0].id,
        label: BUNDLED_TRACES[0].label,
        trace: BUNDLED_TRACES[0].trace,
      });
    }
  }

  async function wipeHistory() {
    if (!window.confirm("Delete every saved run on disk?")) return;
    try {
      await clearAllHistory();
    } catch {
      // tolerate
    }
    setHistory([]);
    setActive({
      source: "bundle",
      id: BUNDLED_TRACES[0].id,
      label: BUNDLED_TRACES[0].label,
      trace: BUNDLED_TRACES[0].trace,
    });
  }

  return (
    <main className="min-h-screen pb-16">
      <Hero />
      <div
        id="run"
        className="max-w-[1400px] mx-auto px-5 md:px-8 pt-10 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-white" />
            <span className="text-sm font-medium tracking-tight">
              Live runner
            </span>
            <span className="text-[11px] text-zinc-500 mono">
              type a decision · stream the cascade · get a verdict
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
        </div>

        <RunForm
          onLoadCustom={(label, t, savedId) =>
            ingestNewTrace(label, t, "live", savedId)
          }
        />

        <TraceLoader
          currentSourceId={active.id}
          history={history}
          loadingHistoryId={loadingHistoryId}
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
          onSelectHistory={(id) => void activateHistory(id)}
          onLoadCustom={(label, t) => ingestNewTrace(label, t, "custom")}
          onDeleteHistory={(id) => void removeHistory(id)}
          onClearHistory={() => void wipeHistory()}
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

        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="text-[11px] text-zinc-500">
            Viewing{" "}
            <span className="text-zinc-300">{active.label}</span>
          </div>
          <TraceActions
            trace={trace}
            source={active.source}
            activeId={active.id}
            onSaved={(id) => {
              // Adopt the new disk id so the pill round-trips with
              // the saved file and the "Save to disk" button
              // collapses to "✓ saved on disk" without a refresh.
              setActive((a) => ({
                ...a,
                source: "history",
                id,
              }));
              setHistory((h) => {
                const exists = h.some((x) => x.id === id);
                if (exists) return h;
                return [
                  {
                    id,
                    label: active.label,
                    decision: trace.decision,
                    decisionType: trace.recipe?.decision_type ?? "",
                    source: "live",
                    ranAt: Date.now(),
                    trace,
                    headline:
                      trace.final_recommendation &&
                      typeof trace.final_recommendation === "object" &&
                      "headline" in trace.final_recommendation
                        ? (
                            trace.final_recommendation as {
                              headline?: string;
                            }
                          ).headline ?? null
                        : null,
                  },
                  ...h,
                ];
              });
            }}
          />
        </div>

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
