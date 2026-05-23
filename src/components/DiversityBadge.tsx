"use client";

import { humanize } from "@/lib/adapter";
import type { PopulationDiversity } from "@/lib/types";

interface Props {
  diversity: PopulationDiversity;
  recipeIssues: string[];
}

export function DiversityBadge({ diversity, recipeIssues }: Props) {
  const ratio = diversity.unique_backstory_ratio;
  const ratioPct = (ratio * 100).toFixed(0);
  const flags = diversity.flags ?? [];

  return (
    <section className="panel-soft p-4 space-y-3">
      <header className="flex items-baseline justify-between">
        <h3 className="text-xs uppercase tracking-wider text-zinc-400">
          Population diversity
        </h3>
        <span className="text-[11px] text-zinc-500">
          self-check (&ldquo;are they all the same person?&rdquo;)
        </span>
      </header>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
        <Stat label="n" value={String(diversity.n)} />
        <Stat
          label="Communities populated"
          value={String(diversity.communities_populated)}
        />
        <Stat
          label="Unique backstories"
          value={`${diversity.unique_backstory_hooks} (${ratioPct}%)`}
          warn={ratio < 0.7}
        />
        <Stat
          label="Axes spread"
          value={
            Object.values(diversity.axis_stats).filter(
              (s) => "spread" in s && s.spread,
            ).length +
            "/" +
            Object.keys(diversity.axis_stats).length
          }
        />
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-400">
        {Object.entries(diversity.community_counts).map(([c, n]) => (
          <span key={c} className="mono">
            {humanize(c)} ·{" "}
            <span className="text-zinc-200">{n}</span>
          </span>
        ))}
      </div>
      {(flags.length > 0 || recipeIssues.length > 0) && (
        <div className="flex flex-wrap gap-2 pt-2 border-t border-zinc-800">
          {flags.map((f, i) => (
            <span
              key={`f-${i}`}
              className="text-[10px] mono px-2 py-1 rounded"
              style={{
                background: "rgba(245, 158, 11, 0.14)",
                color: "var(--color-warn)",
              }}
            >
              {f}
            </span>
          ))}
          {recipeIssues.map((f, i) => (
            <span
              key={`r-${i}`}
              className="text-[10px] mono px-2 py-1 rounded"
              style={{
                background: "var(--color-danger-soft)",
                color: "var(--color-danger)",
              }}
            >
              recipe: {f}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

function Stat({
  label,
  value,
  warn,
}: {
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <div className="space-y-0.5">
      <div className="text-[10px] uppercase tracking-wider text-zinc-500">
        {label}
      </div>
      <div
        className="text-xl font-medium mono"
        style={{ color: warn ? "var(--color-warn)" : undefined }}
      >
        {value}
      </div>
    </div>
  );
}
