"use client";

import {
  allFateBucketsForDelta,
  baselineVariant,
  deltaTo,
  headlineDelta,
  humanize,
} from "@/lib/adapter";
import { makeColorMap, makeFateColorMap } from "@/lib/colors";
import type { Trace } from "@/lib/types";
import { FateBar } from "./FateBar";
import { NamedMovers } from "./NamedMovers";

interface Props {
  trace: Trace;
  selectedVariant: string;
  onSelectVariant: (name: string) => void;
}

export function Header({ trace, selectedVariant, onSelectVariant }: Props) {
  const baseline = baselineVariant(trace);
  const variants = trace.variants;
  const baselineName = baseline?.meta.variant ?? "";
  const lossFate =
    trace.recipe.loss_fate && trace.recipe.loss_fate.length > 0
      ? trace.recipe.loss_fate
      : null;

  const isBaselineSelected = selectedVariant === baselineName;
  const delta = isBaselineSelected ? null : deltaTo(trace, selectedVariant);

  const buckets = delta
    ? allFateBucketsForDelta(trace, delta)
    : trace.recipe.fate_buckets;
  const fateColors = makeFateColorMap(buckets, lossFate);
  const colorForFate = (b: string) =>
    fateColors.get(b) ?? "var(--cat-0)";

  const communityNames = Array.from(
    new Set(
      variants.flatMap((v) => v.agents.map((a) => a.community)),
    ),
  );
  const communityColors = makeColorMap(communityNames);
  const communityColor = (c: string) =>
    communityColors.get(c) ?? "var(--cat-0)";

  const h = delta ? headlineDelta(trace, delta) : null;
  const headlineSign =
    h && h.value !== null ? (h.value >= 0 ? "+" : "") : "";
  const headlineValueText =
    h && h.value !== null ? `${headlineSign}${h.value}` : "—";
  const headlineFateLabel =
    h && !h.fallback && h.fateKey
      ? humanize(h.fateKey)
      : h?.fallback
        ? "net movements between fates"
        : "";
  const headlineCompareText = delta
    ? `vs ${humanize(delta.from)}`
    : "";

  return (
    <section className="space-y-6">
      <div>
        <div className="text-[11px] uppercase tracking-wider text-zinc-500 mb-2">
          Decision under test
        </div>
        <h1 className="text-2xl md:text-3xl font-semibold leading-tight">
          {trace.decision}
        </h1>
        <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-zinc-500">
          <span className="mono">
            type: {humanize(trace.recipe.decision_type)}
          </span>
          {trace.elapsed_seconds !== undefined && (
            <span className="mono">
              {trace.elapsed_seconds.toFixed(1)}s elapsed
            </span>
          )}
          {trace.gemini_calls !== undefined && (
            <span className="mono">{trace.gemini_calls} model calls</span>
          )}
          <span className="mono">
            n = {baseline?.meta.n ?? 0} ·{" "}
            {baseline?.meta.rounds ?? 0} rounds
          </span>
        </div>
      </div>

      <div className="panel p-5 space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] uppercase tracking-wider text-zinc-500 mr-1">
            Variant
          </span>
          {variants.map((v) => {
            const name = v.meta.variant;
            const isSel = name === selectedVariant;
            const isBase = name === baselineName;
            return (
              <button
                key={name}
                onClick={() => onSelectVariant(name)}
                className={`px-3 py-1.5 rounded-md border text-sm transition-colors ${
                  isSel
                    ? "bg-white text-black border-white"
                    : "border-zinc-700 text-zinc-300 hover:border-zinc-500"
                }`}
              >
                {humanize(name)}
                {isBase && (
                  <span
                    className={`ml-1.5 text-[10px] uppercase tracking-wider ${
                      isSel ? "text-zinc-500" : "text-zinc-500"
                    }`}
                  >
                    baseline
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {isBaselineSelected ? (
          <div className="space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-zinc-500">
              Baseline reference
            </div>
            <div className="text-lg text-zinc-300">
              Select a non-baseline variant to see its delta vs{" "}
              <span className="text-white font-medium">
                {humanize(baselineName)}
              </span>
              .
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            <div className="text-[11px] uppercase tracking-wider text-zinc-500">
              Headline delta
            </div>
            <div className="flex items-baseline gap-3 flex-wrap">
              <span
                className="text-6xl md:text-7xl font-semibold tracking-tight"
                style={{
                  color:
                    h && h.value !== null && h.value > 0
                      ? "var(--color-danger)"
                      : h && h.value !== null && h.value < 0
                        ? "var(--color-ok)"
                        : "var(--foreground)",
                }}
              >
                {headlineValueText}
              </span>
              <div className="space-y-0.5">
                <div className="text-lg md:text-xl text-zinc-200">
                  {headlineFateLabel}
                </div>
                <div className="text-sm text-zinc-500">
                  {headlineCompareText}
                </div>
              </div>
            </div>
            {h?.fallback && (
              <div className="text-[11px] text-zinc-500 italic mt-1">
                Loss fate unset on recipe — showing total movement magnitude.
              </div>
            )}
          </div>
        )}

        {delta && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-3 border-t border-zinc-800">
            <FateBar
              label={`Baseline · ${humanize(delta.from)}`}
              fates={delta.baseline_fates}
              buckets={buckets}
              colorFor={colorForFate}
              lossFate={lossFate}
            />
            <FateBar
              label={`Variant · ${humanize(delta.to)}`}
              fates={delta.variant_fates}
              buckets={buckets}
              colorFor={colorForFate}
              lossFate={lossFate}
            />
          </div>
        )}

        {delta && (
          <NamedMovers
            movers={delta.named_movers ?? []}
            communityColor={communityColor}
          />
        )}
      </div>
    </section>
  );
}
