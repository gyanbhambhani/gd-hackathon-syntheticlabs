"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  communitiesInVariant,
  flipInfluencers,
  humanize,
  messagesForRound,
  positionsAtRound,
} from "@/lib/adapter";
import {
  makeColorMap,
  makePositionColorMap,
} from "@/lib/colors";
import type { Trace, Variant } from "@/lib/types";
import { AgentInspector } from "./AgentInspector";

interface Props {
  trace: Trace;
  variant: Variant;
}

// Pack n nodes into a grid that fits a target aspect ratio, grouped by
// community. We lay each community as a contiguous patch of the grid
// for visual grouping while keeping node size constant.
function layout(
  agentsByCommunity: Map<string, number[]>,
  width: number,
  height: number,
): Map<number, { x: number; y: number; r: number }> {
  const total = Array.from(agentsByCommunity.values()).reduce(
    (a, b) => a + b.length,
    0,
  );
  if (total === 0) return new Map();

  const pad = 24;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;

  const cols = Math.max(
    3,
    Math.round(Math.sqrt((total * innerW) / Math.max(innerH, 1))),
  );
  const rows = Math.ceil(total / cols);
  const cellW = innerW / cols;
  const cellH = innerH / rows;
  const r = Math.max(8, Math.min(cellW, cellH) * 0.32);

  const ordered: number[] = [];
  for (const [, ids] of agentsByCommunity) ordered.push(...ids);

  const out = new Map<number, { x: number; y: number; r: number }>();
  ordered.forEach((id, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    out.set(id, {
      x: pad + col * cellW + cellW / 2,
      y: pad + row * cellH + cellH / 2,
      r,
    });
  });
  return out;
}

export function Swarm({ trace, variant }: Props) {
  const totalRounds = variant.meta.rounds || variant.positions_by_round.length;
  const [round, setRound] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState<number | null>(null);
  const [containerW, setContainerW] = useState(800);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setRound(1);
    setSelectedAgent(null);
  }, [variant.meta.variant]);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setRound((r) => {
        if (r >= totalRounds) {
          setPlaying(false);
          return r;
        }
        return r + 1;
      });
    }, 1400);
    return () => clearInterval(id);
  }, [playing, totalRounds]);

  useEffect(() => {
    if (!wrapRef.current) return;
    const ro = new ResizeObserver((entries) => {
      for (const e of entries) {
        setContainerW(Math.max(320, e.contentRect.width));
      }
    });
    ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, []);

  const lossFate =
    trace.recipe.loss_fate && trace.recipe.loss_fate.length > 0
      ? trace.recipe.loss_fate
      : null;

  const communities = useMemo(
    () => communitiesInVariant(variant),
    [variant],
  );
  const communityColors = useMemo(
    () => makeColorMap(communities),
    [communities],
  );
  const communityColor = (c: string) =>
    communityColors.get(c) ?? "var(--cat-0)";

  const positionColors = useMemo(
    () =>
      makePositionColorMap(
        variant.meta.position_space ?? trace.recipe.position_space,
        variant.meta.position_to_fate ?? trace.recipe.position_to_fate,
        lossFate,
      ),
    [variant, trace, lossFate],
  );
  const positionColor = (p: string) =>
    positionColors.get(p) ?? "var(--cat-0)";

  const agentsByCommunity = useMemo(() => {
    const m = new Map<string, number[]>();
    for (const c of communities) m.set(c, []);
    for (const a of variant.agents) {
      const list = m.get(a.community) ?? [];
      list.push(a.id);
      m.set(a.community, list);
    }
    return m;
  }, [variant, communities]);

  const height = 460;
  const positions = useMemo(
    () => layout(agentsByCommunity, containerW, height),
    [agentsByCommunity, containerW],
  );

  const positionsThisRound = useMemo(
    () => positionsAtRound(variant, round),
    [variant, round],
  );

  // Messages SENT in this round (visible as faint sender→recipient lines).
  const messagesThisRound = useMemo(
    () => messagesForRound(variant, round),
    [variant, round],
  );

  // For each agent that flips in the NEXT round, who influenced them?
  // We highlight the lines from THIS round's senders to recipients
  // whose round-(round+1) choice differs from this round's choice.
  const flipHighlightLines = useMemo(() => {
    if (round >= totalRounds) return new Set<string>();
    const set = new Set<string>();
    for (const a of variant.agents) {
      const influencers = flipInfluencers(variant, a.id, round + 1);
      for (const sender of influencers) {
        set.add(`${sender}->${a.id}`);
      }
    }
    return set;
  }, [variant, round, totalRounds]);

  const selectedAgentObj =
    selectedAgent !== null
      ? variant.agents.find((a) => a.id === selectedAgent) ?? null
      : null;
  const selectedPosition =
    selectedAgent !== null
      ? positionsThisRound.get(selectedAgent) ?? null
      : null;

  // Distinct positions actually used in this trace (for legend).
  const positionsUsed = useMemo(() => {
    const seen = new Set<string>();
    for (const r of variant.positions_by_round) {
      for (const p of r) seen.add(p.choice);
    }
    return Array.from(seen);
  }, [variant]);

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium">Population cascade</h2>
          <p className="text-xs text-zinc-500">
            {variant.agents.length} agents · grouped by community ·
            colored by current position
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              if (round >= totalRounds) setRound(1);
              setPlaying((p) => !p);
            }}
            className="px-3 py-1.5 text-sm rounded border border-zinc-700 hover:border-zinc-500"
          >
            {playing ? "Pause" : round >= totalRounds ? "Replay" : "Play"}
          </button>
          <div className="flex items-center gap-2 text-xs text-zinc-400">
            <span className="mono">round</span>
            <input
              type="range"
              min={1}
              max={totalRounds}
              value={round}
              onChange={(e) => {
                setPlaying(false);
                setRound(Number(e.target.value));
              }}
              className="w-32 accent-white"
            />
            <span className="mono text-zinc-200">
              {round}/{totalRounds}
            </span>
          </div>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-4">
        <div ref={wrapRef} className="panel p-3">
          <svg
            width={containerW}
            height={height}
            viewBox={`0 0 ${containerW} ${height}`}
            className="block"
          >
            <g>
              {messagesThisRound.map((m, i) => {
                const a = positions.get(m.from);
                const b = positions.get(m.to);
                if (!a || !b) return null;
                const key = `${m.from}->${m.to}`;
                const isFlip = flipHighlightLines.has(key);
                return (
                  <line
                    key={`${i}-${key}`}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={
                      isFlip
                        ? "var(--color-danger)"
                        : m.community
                          ? communityColor(m.community)
                          : "#a1a1aa"
                    }
                    strokeWidth={isFlip ? 1.6 : 0.7}
                    strokeOpacity={isFlip ? 0.9 : 0.25}
                    className={isFlip ? "msg-line-flip" : "msg-line"}
                  />
                );
              })}
            </g>
            <g>
              {variant.agents.map((a) => {
                const pos = positions.get(a.id);
                if (!pos) return null;
                const pAtR = positionsThisRound.get(a.id);
                const choice = pAtR?.choice ?? null;
                const fill = choice
                  ? positionColor(choice)
                  : "#3f3f46";
                const isSel = selectedAgent === a.id;
                const conf = pAtR?.confidence ?? 0.5;
                return (
                  <g
                    key={a.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={() =>
                      setSelectedAgent((s) => (s === a.id ? null : a.id))
                    }
                    style={{ cursor: "pointer" }}
                  >
                    <circle
                      r={pos.r + 4}
                      fill="none"
                      stroke={communityColor(a.community)}
                      strokeWidth={isSel ? 2 : 1}
                      strokeOpacity={isSel ? 1 : 0.5}
                    />
                    <circle
                      r={pos.r}
                      fill={fill}
                      fillOpacity={0.35 + 0.65 * conf}
                      stroke={fill}
                      strokeWidth={1.2}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={Math.max(9, pos.r * 0.7)}
                      fill="rgba(0,0,0,0.85)"
                      fontWeight={600}
                      pointerEvents="none"
                    >
                      {a.id}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>
          <div className="px-2 pt-2 pb-1 border-t border-zinc-800 mt-2 space-y-2">
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
              <span className="text-zinc-500 uppercase tracking-wider mr-1">
                Communities
              </span>
              {communities.map((c) => (
                <span key={c} className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block w-2 h-2 rounded-full"
                    style={{ background: communityColor(c) }}
                  />
                  <span className="text-zinc-300">{humanize(c)}</span>
                </span>
              ))}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
              <span className="text-zinc-500 uppercase tracking-wider mr-1">
                Positions
              </span>
              {positionsUsed.map((p) => (
                <span key={p} className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block w-2 h-2 rounded-sm"
                    style={{ background: positionColor(p) }}
                  />
                  <span
                    className={
                      lossFate &&
                      (variant.meta.position_to_fate ??
                        trace.recipe.position_to_fate)[p] === lossFate
                        ? "text-zinc-100 font-medium"
                        : "text-zinc-400"
                    }
                  >
                    {humanize(p)}
                  </span>
                </span>
              ))}
            </div>
            <div className="text-[11px] text-zinc-500">
              {messagesThisRound.length}{" "}
              {messagesThisRound.length === 1 ? "message" : "messages"} sent
              this round
              {flipHighlightLines.size > 0 && (
                <>
                  {" · "}
                  <span style={{ color: "var(--color-danger)" }}>
                    {flipHighlightLines.size} influenced next-round{" "}
                    {flipHighlightLines.size === 1 ? "flip" : "flips"}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div>
          {selectedAgentObj ? (
            <AgentInspector
              agent={selectedAgentObj}
              communityColor={communityColor}
              currentChoice={selectedPosition?.choice ?? null}
              currentConfidence={selectedPosition?.confidence ?? null}
              onClose={() => setSelectedAgent(null)}
            />
          ) : (
            <div className="panel p-4 text-xs text-zinc-500 leading-relaxed">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500 mb-2">
                Inspect an agent
              </div>
              Click any node in the swarm to open its full profile —
              community, axis values, backstory, and any derived
              economics the architect computed for this decision.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
