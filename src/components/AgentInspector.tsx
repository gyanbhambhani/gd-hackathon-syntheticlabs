"use client";

import { fmtAxisValue, humanize } from "@/lib/adapter";
import type { Agent, EconomicsFacts } from "@/lib/types";

function KVTree({ value, depth = 0 }: { value: unknown; depth?: number }) {
  if (value === null || value === undefined) {
    return (
      <span
        className="mono text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded"
        style={{
          background: "rgba(245, 158, 11, 0.14)",
          color: "var(--color-warn)",
        }}
        title="Axis was declared but the sampler couldn't populate it (likely categorical with no levels)."
      >
        not sampled
      </span>
    );
  }
  if (typeof value === "number") {
    return <span className="mono text-zinc-200">{fmtAxisValue(value)}</span>;
  }
  if (typeof value === "boolean") {
    return (
      <span
        className="mono text-[11px] px-1.5 py-0.5 rounded"
        style={{
          background: value
            ? "rgba(16, 185, 129, 0.14)"
            : "rgba(113, 113, 122, 0.18)",
          color: value ? "var(--color-ok)" : "var(--muted)",
        }}
      >
        {value ? "yes" : "no"}
      </span>
    );
  }
  if (typeof value === "string") {
    return <span className="text-zinc-200">{humanize(value)}</span>;
  }
  if (Array.isArray(value)) {
    return (
      <ul className="space-y-0.5 ml-2">
        {value.map((v, i) => (
          <li key={i} className="text-[11px]">
            <KVTree value={v} depth={depth + 1} />
          </li>
        ))}
      </ul>
    );
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    return (
      <dl className={depth === 0 ? "space-y-1" : "space-y-0.5 ml-2 pl-2 border-l border-zinc-800"}>
        {entries.map(([k, v]) => (
          <div
            key={k}
            className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 items-baseline text-[11px]"
          >
            <dt className="text-zinc-500 truncate">{humanize(k)}</dt>
            <dd className="text-right min-w-0">
              <KVTree value={v} depth={depth + 1} />
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return <span className="mono text-zinc-500">{String(value)}</span>;
}

interface Props {
  agent: Agent;
  communityColor: (c: string) => string;
  currentChoice: string | null;
  currentConfidence: number | null;
  onClose: () => void;
}

export function AgentInspector({
  agent,
  communityColor,
  currentChoice,
  currentConfidence,
  onClose,
}: Props) {
  const econ: EconomicsFacts = agent.economics_facts;
  const hasDerived = !!econ.derived;
  const plans = econ.derived?.plans_compared;

  return (
    <aside className="panel p-4 space-y-4 sticky top-4 max-h-[88vh] overflow-y-auto">
      <header className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span
              className="inline-block w-2.5 h-2.5 rounded-full"
              style={{ background: communityColor(agent.community) }}
            />
            <span className="text-sm font-medium">
              {humanize(agent.community)}
            </span>
            <span className="text-[10px] text-zinc-500 mono">
              #{agent.id}
            </span>
          </div>
          <div className="text-xs text-zinc-400 italic leading-snug">
            &ldquo;{agent.backstory_hook}&rdquo;
          </div>
        </div>
        <button
          onClick={onClose}
          className="text-zinc-500 hover:text-zinc-200 text-lg leading-none px-1"
          aria-label="Close"
        >
          ×
        </button>
      </header>

      {currentChoice && (
        <div className="space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">
            Current position
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-zinc-100 font-medium">
              {humanize(currentChoice)}
            </span>
            {currentConfidence !== null && (
              <span className="text-[11px] mono text-zinc-400">
                {(currentConfidence * 100).toFixed(0)}% conf
              </span>
            )}
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <div className="text-[10px] uppercase tracking-wider text-zinc-500">
          Axis values
        </div>
        <KVTree value={agent.axis_values} />
      </div>

      {hasDerived && plans && (
        <div className="space-y-1.5">
          <div className="text-[10px] uppercase tracking-wider text-zinc-500">
            Bill math
          </div>
          <div className="space-y-1 text-[11px]">
            {econ.derived?.your_budget_usd !== undefined && (
              <div className="flex justify-between">
                <span className="text-zinc-500">Your budget</span>
                <span className="mono text-zinc-200">
                  ${fmtAxisValue(econ.derived.your_budget_usd)}
                </span>
              </div>
            )}
            {econ.derived?.your_demand_M_tokens !== undefined && (
              <div className="flex justify-between">
                <span className="text-zinc-500">Your demand</span>
                <span className="mono text-zinc-200">
                  {fmtAxisValue(econ.derived.your_demand_M_tokens)}M tok
                </span>
              </div>
            )}
          </div>
          <div className="space-y-1 mt-2">
            {Object.entries(plans).map(([planKey, plan]) => (
              <div
                key={planKey}
                className="panel-soft p-2 space-y-1 text-[11px]"
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-zinc-200">
                    {humanize(planKey)}
                  </span>
                  {plan.available_in_this_variant === false && (
                    <span className="text-[10px] text-zinc-500 italic">
                      unavailable
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-zinc-400">
                  {plan.price_usd_per_mo !== undefined && (
                    <>
                      <span>Price</span>
                      <span className="mono text-right text-zinc-200">
                        ${plan.price_usd_per_mo}/mo
                      </span>
                    </>
                  )}
                  {plan.utilization_pct !== undefined && (
                    <>
                      <span>Utilization</span>
                      <span className="mono text-right text-zinc-200">
                        {plan.utilization_pct.toFixed(1)}%
                      </span>
                    </>
                  )}
                  {plan.stretches_budget_x !== undefined &&
                    plan.stretches_budget_x > 0 && (
                      <>
                        <span>Budget stretch</span>
                        <span className="mono text-right text-zinc-200">
                          {plan.stretches_budget_x.toFixed(1)}×
                        </span>
                      </>
                    )}
                  {plan.fits_your_budget !== undefined && (
                    <>
                      <span>Fits budget</span>
                      <span
                        className="mono text-right"
                        style={{
                          color: plan.fits_your_budget
                            ? "var(--color-ok)"
                            : "var(--color-danger)",
                        }}
                      >
                        {plan.fits_your_budget ? "yes" : "no"}
                      </span>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {!hasDerived && (
        <>
          <div className="space-y-1.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
              Your characteristics
            </div>
            <KVTree value={econ.your_characteristics} />
          </div>
          <div className="space-y-1.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500">
              World under this variant
            </div>
            <KVTree value={econ.world_under_this_variant} />
          </div>
        </>
      )}
    </aside>
  );
}
