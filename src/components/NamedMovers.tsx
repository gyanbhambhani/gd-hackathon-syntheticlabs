"use client";

import { fmtAxisValue, humanize, summarizeMover } from "@/lib/adapter";
import type { NamedMover } from "@/lib/types";

interface Props {
  movers: NamedMover[];
  communityColor: (community: string) => string;
}

export function NamedMovers({ movers, communityColor }: Props) {
  if (!movers || movers.length === 0) return null;
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <h3 className="text-xs uppercase tracking-wider text-zinc-400">
          Named movers
        </h3>
        <span className="text-[11px] text-zinc-500 mono">
          {movers.length} {movers.length === 1 ? "agent" : "agents"} flipped
        </span>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {movers.map((m) => {
          const s = summarizeMover(m);
          return (
            <article
              key={m.agent_id}
              className="panel-soft p-4 space-y-3"
            >
              <header className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className="inline-block w-2.5 h-2.5 rounded-full"
                    style={{ background: communityColor(m.community) }}
                  />
                  <span className="text-sm font-medium">
                    {humanize(m.community)}
                  </span>
                </div>
                <span className="text-[11px] text-zinc-500 mono">
                  agent #{m.agent_id}
                </span>
              </header>
              <div className="text-xs text-zinc-300 leading-snug italic">
                &ldquo;{m.backstory}&rdquo;
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="px-2 py-1 rounded panel-soft text-zinc-300">
                  {s.beforeChoiceLabel}
                </span>
                <span className="text-zinc-500">→</span>
                <span
                  className="px-2 py-1 rounded font-medium"
                  style={{
                    background: "var(--color-danger-soft)",
                    color: "var(--color-danger)",
                  }}
                >
                  {s.afterChoiceLabel}
                </span>
              </div>
              <div className="text-[10px] text-zinc-500 mono">
                {s.beforeFateLabel} → {s.afterFateLabel}
              </div>
              <dl className="grid grid-cols-1 gap-1 pt-1 border-t border-zinc-800">
                {Object.entries(m.axes_summary).map(([k, v]) => (
                  <div
                    key={k}
                    className="flex items-baseline justify-between text-[11px]"
                  >
                    <dt className="text-zinc-500 truncate pr-2">
                      {humanize(k)}
                    </dt>
                    <dd className="mono text-zinc-300">{fmtAxisValue(v)}</dd>
                  </div>
                ))}
              </dl>
            </article>
          );
        })}
      </div>
    </div>
  );
}
