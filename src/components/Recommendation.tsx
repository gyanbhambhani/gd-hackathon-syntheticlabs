"use client";

import { humanize, recommend, type Recommendation as Rec } from "@/lib/adapter";
import {
  isFinalRecError,
  isFinalRecFull,
  type FinalRecommendation,
  type Trace,
} from "@/lib/types";

interface Props {
  trace: Trace;
  onSelectVariant?: (name: string) => void;
}

interface VerdictStyle {
  color: string;
  bg: string;
  label: string;
}

const ACTION_STYLE: Record<string, VerdictStyle> = {
  ship: {
    color: "var(--color-ok)",
    bg: "rgba(16, 185, 129, 0.14)",
    label: "Ship",
  },
  hold: {
    color: "var(--color-warn)",
    bg: "rgba(245, 158, 11, 0.14)",
    label: "Hold",
  },
  kill: {
    color: "var(--color-danger)",
    bg: "var(--color-danger-soft)",
    label: "Kill",
  },
};

const FALLBACK_STYLE: Record<Rec["verdict"], VerdictStyle> = {
  ship: ACTION_STYLE.ship,
  hold: ACTION_STYLE.hold,
  tie: {
    color: "var(--muted)",
    bg: "rgba(113, 113, 122, 0.18)",
    label: "Toss-up",
  },
  needs_more_data: {
    color: "var(--muted)",
    bg: "rgba(113, 113, 122, 0.18)",
    label: "Not enough data",
  },
};

function styleForAction(action: string): VerdictStyle {
  return (
    ACTION_STYLE[action] ?? {
      color: "var(--muted)",
      bg: "rgba(113, 113, 122, 0.18)",
      label: humanize(action),
    }
  );
}

export function Recommendation({ trace, onSelectVariant }: Props) {
  const ai = trace.final_recommendation;
  if (isFinalRecFull(ai)) {
    return <AiVerdict trace={trace} ai={ai} onSelectVariant={onSelectVariant} />;
  }
  return (
    <AlgorithmicVerdict
      trace={trace}
      onSelectVariant={onSelectVariant}
      aiError={isFinalRecError(ai) ? ai.error : null}
    />
  );
}

function AiVerdict({
  trace,
  ai,
  onSelectVariant,
}: {
  trace: Trace;
  ai: FinalRecommendation;
  onSelectVariant?: (name: string) => void;
}) {
  const style = styleForAction(ai.action);
  const algo = recommend(trace);
  const conf =
    ai.confidence === "high"
      ? "high confidence"
      : ai.confidence === "medium"
        ? "medium confidence"
        : ai.confidence;

  return (
    <section
      className="panel p-5 space-y-4"
      style={{
        borderColor: style.color,
        background: `linear-gradient(180deg, ${style.bg} 0%, transparent 60%)`,
      }}
    >
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div className="space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className="text-[11px] uppercase tracking-wider px-2 py-0.5 rounded mono"
              style={{ background: style.bg, color: style.color }}
            >
              {style.label}
            </span>
            <span className="text-[11px] text-zinc-500">
              executive verdict · synthesized from the full trace
            </span>
            <span className="text-[10px] uppercase tracking-wider mono text-zinc-500">
              {conf}
            </span>
          </div>
          <h2
            className="text-2xl md:text-3xl font-semibold tracking-tight max-w-4xl leading-tight"
            style={{ color: style.color }}
          >
            {ai.headline}
          </h2>
          <p className="text-[11px] text-zinc-500 mono">
            pick · <span className="text-zinc-300">{humanize(ai.pick)}</span>
            {ai.is_baseline && (
              <span className="ml-2 text-zinc-500">(baseline)</span>
            )}
          </p>
        </div>
        {onSelectVariant && (
          <button
            onClick={() => onSelectVariant(ai.pick)}
            className="px-3 py-1.5 rounded text-sm font-medium text-black"
            style={{ background: style.color }}
          >
            Inspect {humanize(ai.pick)}
          </button>
        )}
      </header>

      <p className="text-sm md:text-base text-zinc-100 leading-relaxed max-w-4xl">
        {ai.rationale}
      </p>

      {ai.killer_quote && (
        <blockquote
          className="border-l-2 pl-3 py-1 text-sm text-zinc-200 italic max-w-4xl"
          style={{ borderColor: style.color }}
        >
          &ldquo;{ai.killer_quote}&rdquo;
        </blockquote>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-zinc-800">
        {ai.tradeoffs_accepted && ai.tradeoffs_accepted.length > 0 && (
          <BulletBlock
            label="Trade-offs we accept"
            items={ai.tradeoffs_accepted}
            tone="neutral"
          />
        )}
        {ai.risks_accepted && ai.risks_accepted.length > 0 && (
          <BulletBlock
            label="Risks we're taking"
            items={ai.risks_accepted}
            tone="warn"
          />
        )}
      </div>

      {ai.do_not_ship && (
        <div
          className="rounded-md p-3 flex items-baseline gap-3"
          style={{
            background: "var(--color-danger-soft)",
            border: "1px solid var(--color-danger)",
          }}
        >
          <span
            className="text-[10px] uppercase tracking-wider mono"
            style={{ color: "var(--color-danger)" }}
          >
            do not ship
          </span>
          <span className="text-sm text-zinc-100 font-medium">
            {humanize(ai.do_not_ship)}
          </span>
          <button
            onClick={() => onSelectVariant?.(ai.do_not_ship!)}
            className="ml-auto text-[11px] underline text-zinc-300 hover:text-white"
          >
            see why
          </button>
        </div>
      )}

      <details className="text-xs text-zinc-400">
        <summary className="cursor-pointer text-zinc-500 hover:text-zinc-300">
          Ranked variants (algorithmic check)
        </summary>
        <RankedVariants
          rec={algo}
          onSelectVariant={onSelectVariant}
          accentColor={style.color}
        />
      </details>
    </section>
  );
}

function AlgorithmicVerdict({
  trace,
  onSelectVariant,
  aiError,
}: {
  trace: Trace;
  onSelectVariant?: (name: string) => void;
  aiError: string | null;
}) {
  const rec = recommend(trace);
  const v = FALLBACK_STYLE[rec.verdict];

  return (
    <section
      className="panel p-5 space-y-4"
      style={{
        borderColor: v.color,
        background: `linear-gradient(180deg, ${v.bg} 0%, transparent 60%)`,
      }}
    >
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className="text-[11px] uppercase tracking-wider px-2 py-0.5 rounded mono"
              style={{ background: v.bg, color: v.color }}
            >
              {v.label}
            </span>
            <span className="text-[11px] text-zinc-500">
              algorithmic recommendation
              {aiError ? " · AI judge failed" : " · run with synth on for an AI verdict"}
            </span>
          </div>
          <h2
            className="text-2xl md:text-3xl font-semibold tracking-tight"
            style={{ color: v.color }}
          >
            {rec.headline}
          </h2>
          <p className="text-sm text-zinc-300 max-w-3xl leading-snug">
            {rec.rationale}
          </p>
          <p className="text-[11px] mono text-zinc-500">
            {rec.confidence === "high"
              ? "high confidence"
              : rec.confidence === "med"
                ? "medium confidence"
                : "low confidence — gap is small"}
          </p>
        </div>
        {!rec.isBaseline && onSelectVariant && (
          <button
            onClick={() => onSelectVariant(rec.pick)}
            className="px-3 py-1.5 rounded text-sm font-medium text-black"
            style={{ background: v.color }}
          >
            Inspect {humanize(rec.pick)}
          </button>
        )}
      </header>

      {rec.insight && (
        <blockquote
          className="border-l-2 pl-3 py-1 text-sm text-zinc-200 italic"
          style={{ borderColor: v.color }}
        >
          {rec.insight}
        </blockquote>
      )}

      {aiError && (
        <div
          className="text-[11px] mono rounded px-2 py-1"
          style={{
            background: "var(--color-danger-soft)",
            color: "var(--color-danger)",
          }}
        >
          AI judge error: {aiError}
        </div>
      )}

      <RankedVariants
        rec={rec}
        onSelectVariant={onSelectVariant}
        accentColor={v.color}
      />
    </section>
  );
}

function BulletBlock({
  label,
  items,
  tone,
}: {
  label: string;
  items: string[];
  tone: "neutral" | "warn";
}) {
  const dotColor =
    tone === "warn" ? "var(--color-warn)" : "var(--muted)";
  return (
    <div className="space-y-1.5">
      <div className="text-[10px] uppercase tracking-wider text-zinc-500">
        {label}
      </div>
      <ul className="space-y-1">
        {items.map((it, i) => (
          <li key={i} className="flex gap-2 text-xs text-zinc-300">
            <span
              className="inline-block w-1 h-1 rounded-full mt-1.5 flex-none"
              style={{ background: dotColor }}
            />
            <span className="leading-snug">{it}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function RankedVariants({
  rec,
  onSelectVariant,
  accentColor,
}: {
  rec: Rec;
  onSelectVariant?: (name: string) => void;
  accentColor: string;
}) {
  if (rec.ranked.length <= 1) return null;
  return (
    <div className="space-y-1.5 pt-2">
      <div className="text-[10px] uppercase tracking-wider text-zinc-500">
        Ranked variants
      </div>
      <ol className="space-y-1">
        {rec.ranked.map((row, i) => {
          const isPick = row.variant === rec.pick;
          const isBase = row.variant === rec.baseline;
          return (
            <li
              key={row.variant}
              className="flex items-baseline gap-3 text-sm py-1 px-2 rounded hover:bg-zinc-900 cursor-pointer"
              onClick={() => onSelectVariant?.(row.variant)}
            >
              <span
                className="mono text-zinc-500 w-5"
                style={{ color: isPick ? accentColor : undefined }}
              >
                {i + 1}.
              </span>
              <span
                className={
                  isPick ? "font-medium text-zinc-100" : "text-zinc-300"
                }
              >
                {humanize(row.variant)}
              </span>
              {isBase && (
                <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                  baseline
                </span>
              )}
              <span className="ml-auto mono text-[11px] text-zinc-400">
                {row.scoreLabel}
              </span>
              {row.namedMoverCount > 0 && (
                <span className="text-[10px] text-zinc-500 mono ml-2">
                  {row.namedMoverCount} flipped
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
