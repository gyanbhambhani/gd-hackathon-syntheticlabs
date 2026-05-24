"use client";

import { useRef, useState } from "react";
import { BUNDLED_TRACES, parseTraceJson } from "@/lib/data";
import { humanize } from "@/lib/adapter";
import type { Trace } from "@/lib/types";

export interface HistoryItem {
  id: string;
  label: string;
  decision: string;
  decisionType: string;
  source: "live" | "custom";
  ranAt: number; // epoch ms
  // null while the trace JSON hasn't been fetched yet (lazy hydrate
  // from the backend on first click).
  trace: Trace | null;
  headline?: string | null;
  pick?: string | null;
  action?: string | null;
}

interface Props {
  currentSourceId: string | null;
  history: HistoryItem[];
  loadingHistoryId: string | null;
  onSelectBundle: (id: string) => void;
  onSelectHistory: (id: string) => void;
  onLoadCustom: (label: string, trace: Trace) => void;
  onDeleteHistory: (id: string) => void;
  onClearHistory: () => void;
}

function fmtAgo(ts: number): string {
  const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return `${h}h ago`;
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

export function TraceLoader({
  currentSourceId,
  history,
  loadingHistoryId,
  onSelectBundle,
  onSelectHistory,
  onLoadCustom,
  onDeleteHistory,
  onClearHistory,
}: Props) {
  const [hover, setHover] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  async function readFile(file: File) {
    setError(null);
    const text = await file.text();
    const result = parseTraceJson(text);
    if (!result.ok || !result.trace) {
      setError(result.issues.join("; "));
      return;
    }
    onLoadCustom(file.name, result.trace);
  }

  return (
    <div className="panel-soft p-3 space-y-3">
      <div className="flex items-start gap-2 flex-wrap">
        <div className="flex items-baseline justify-between w-full">
          <span className="text-[10px] uppercase tracking-wider text-zinc-500">
            Look at past runs
          </span>
          <div className="flex items-center gap-3 text-[10px] text-zinc-500">
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block w-1.5 h-1.5 rounded-full"
                style={{ background: "var(--color-ok)" }}
              />
              live
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block w-1.5 h-1.5 rounded-full"
                style={{ background: "var(--color-warn)" }}
              />
              uploaded
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block w-1.5 h-1.5 rounded-full"
                style={{ background: "#a1a1aa" }}
              />
              sample
            </span>
            {history.length > 0 && (
              <button
                onClick={onClearHistory}
                className="hover:text-zinc-300 ml-1 underline"
                type="button"
              >
                clear history
              </button>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 w-full">
          {history.map((h) => {
            const active = currentSourceId === h.id;
            const loading = loadingHistoryId === h.id;
            return (
              <div
                key={h.id}
                className="group inline-flex items-stretch"
                title={`${h.decision}\n\n${
                  h.headline ? h.headline + "\n\n" : ""
                }ran ${fmtAgo(h.ranAt)} · saved to disk`}
              >
                <button
                  onClick={() => onSelectHistory(h.id)}
                  disabled={loading}
                  className={`px-2.5 py-1 rounded-l text-xs transition-colors border flex items-center gap-2 disabled:opacity-60 ${
                    active
                      ? "bg-white text-black border-white"
                      : "border-zinc-700 text-zinc-300 hover:border-zinc-500"
                  }`}
                >
                  <span
                    className="inline-block w-1.5 h-1.5 rounded-full"
                    style={{
                      background:
                        h.source === "live"
                          ? "var(--color-ok)"
                          : "var(--color-warn)",
                    }}
                  />
                  <span className="truncate max-w-[300px]">
                    {truncate(h.decision, 70)}
                  </span>
                  <span className="text-[10px] mono text-zinc-500">
                    · {humanize(h.decisionType)} · {fmtAgo(h.ranAt)}
                  </span>
                  {loading && (
                    <span className="text-[10px] mono text-zinc-500 animate-pulse">
                      loading…
                    </span>
                  )}
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    if (window.confirm("Delete this saved run?")) {
                      onDeleteHistory(h.id);
                    }
                  }}
                  title="Delete this saved run"
                  className={`px-1.5 rounded-r border border-l-0 text-xs transition-colors opacity-0 group-hover:opacity-100 ${
                    active
                      ? "bg-white text-black border-white"
                      : "border-zinc-700 text-zinc-500 hover:text-red-400 hover:border-zinc-500"
                  }`}
                >
                  ×
                </button>
              </div>
            );
          })}
          {BUNDLED_TRACES.map((b) => {
            const active = currentSourceId === b.id;
            return (
              <button
                key={b.id}
                onClick={() => onSelectBundle(b.id)}
                title={b.trace.decision}
                className={`px-2.5 py-1 rounded text-xs transition-colors border flex items-center gap-2 ${
                  active
                    ? "bg-white text-black border-white"
                    : "border-zinc-700 text-zinc-400 hover:border-zinc-500"
                }`}
              >
                <span
                  className="inline-block w-1.5 h-1.5 rounded-full"
                  style={{ background: "#a1a1aa" }}
                />
                <span>{b.label}</span>
                <span className="text-[10px] mono text-zinc-500">
                  · sample
                </span>
              </button>
            );
          })}
          {history.length === 0 && (
            <span className="text-[11px] text-zinc-500 italic self-center pl-1">
              No past runs yet — type a decision above and hit Run live.
              Each finished run pins itself here.
            </span>
          )}
        </div>
      </div>

      <div
        className={`text-[11px] rounded border border-dashed px-3 py-2 transition-colors ${
          hover
            ? "border-white text-zinc-100 bg-zinc-900"
            : "border-zinc-700 text-zinc-500"
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setHover(true);
        }}
        onDragLeave={() => setHover(false)}
        onDrop={(e) => {
          e.preventDefault();
          setHover(false);
          const f = e.dataTransfer.files?.[0];
          if (f) void readFile(f);
        }}
      >
        Drop a fresh{" "}
        <span className="mono text-zinc-300">comparison.json</span> here or{" "}
        <button
          className="underline hover:text-white"
          onClick={() => fileRef.current?.click()}
        >
          browse
        </button>{" "}
        to load one from disk (it'll get pinned to the list above too).
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void readFile(f);
            e.target.value = "";
          }}
        />
      </div>
      {error && (
        <div
          className="text-[11px] mono px-2 py-1 rounded"
          style={{
            background: "var(--color-danger-soft)",
            color: "var(--color-danger)",
          }}
        >
          {error}
        </div>
      )}
    </div>
  );
}
