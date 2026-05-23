"use client";

import { fateCount, fateTotal, humanize } from "@/lib/adapter";

interface Props {
  label: string;
  fates: Record<string, number>;
  buckets: string[];
  colorFor: (bucket: string) => string;
  lossFate: string | null;
  total?: number;
}

export function FateBar({
  label,
  fates,
  buckets,
  colorFor,
  lossFate,
  total,
}: Props) {
  const tot = total ?? Math.max(fateTotal(fates), 1);
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-xs text-zinc-400">
        <span className="uppercase tracking-wider">{label}</span>
        <span className="mono">n = {fateTotal(fates)}</span>
      </div>
      <div className="flex w-full h-7 rounded-md overflow-hidden border border-zinc-800">
        {buckets.map((b) => {
          const c = fateCount(fates, b);
          if (c <= 0) return null;
          const pct = (c / tot) * 100;
          return (
            <div
              key={b}
              className="h-full flex items-center justify-center text-[10px] font-medium text-black/90"
              style={{
                width: `${pct}%`,
                background: colorFor(b),
              }}
              title={`${humanize(b)}: ${c}`}
            >
              {pct >= 9 ? c : ""}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-zinc-400">
        {buckets.map((b) => {
          const c = fateCount(fates, b);
          return (
            <span key={b} className="inline-flex items-center gap-1.5">
              <span
                className="inline-block w-2.5 h-2.5 rounded-sm"
                style={{ background: colorFor(b) }}
              />
              <span
                className={
                  lossFate && b === lossFate
                    ? "text-zinc-200 font-medium"
                    : "text-zinc-400"
                }
              >
                {humanize(b)}
              </span>
              <span className="mono text-zinc-500">{c}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}
