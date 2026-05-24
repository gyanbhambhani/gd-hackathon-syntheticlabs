"use client";

import { useEffect, useRef, useState } from "react";
import {
  BACKEND_URL,
  checkBackendHealth,
  runDecision,
  type RunEvent,
} from "@/lib/runApi";
import type { Trace } from "@/lib/types";

interface Props {
  onLoadCustom: (label: string, trace: Trace, savedId?: string) => void;
}

interface HealthState {
  status: "unknown" | "checking" | "ok" | "down";
  hasGeminiKey: boolean;
  detail: string;
}

// Heuristic — pull "PHASE N — ..." out of run.py's log lines to drive
// a friendlier progress chip.
function detectPhase(line: string): string | null {
  const m = line.match(/PHASE\s+(\d+)\s+[—-]\s+(.+?)\s*===?\s*$/);
  if (m) return `Phase ${m[1]} · ${m[2]}`;
  if (line.includes("HEADLINE DELTAS")) return "Computing headline deltas";
  if (line.includes("VERDICT")) return "Synthesizing verdict";
  return null;
}

export function RunForm({ onLoadCustom }: Props) {
  const [decision, setDecision] = useState(
    "Should we ship a $10/mo student plan tied to .edu verification " +
      "that includes 60% of Pro features, while keeping Free unchanged?",
  );
  const [n, setN] = useState(15);
  const [rounds, setRounds] = useState(3);
  const [concurrency, setConcurrency] = useState(8);
  const [mock, setMock] = useState(false);
  const [noSynth, setNoSynth] = useState(false);

  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [phase, setPhase] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthState>({
    status: "unknown",
    hasGeminiKey: false,
    detail: "",
  });
  const abortRef = useRef<AbortController | null>(null);
  const logBoxRef = useRef<HTMLDivElement | null>(null);

  async function refreshHealth() {
    setHealth((h) => ({ ...h, status: "checking" }));
    const r = await checkBackendHealth();
    setHealth({
      status: r.ok ? "ok" : "down",
      hasGeminiKey: r.hasGeminiKey,
      detail: r.detail,
    });
  }

  useEffect(() => {
    void refreshHealth();
  }, []);

  useEffect(() => {
    if (!running || startedAt === null) return;
    const id = setInterval(() => {
      setElapsed((Date.now() - startedAt) / 1000);
    }, 250);
    return () => clearInterval(id);
  }, [running, startedAt]);

  useEffect(() => {
    if (logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [logs]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (running) return;
    const trimmed = decision.trim();
    if (trimmed.length < 4) {
      setError("Decision must be at least 4 characters.");
      return;
    }

    setError(null);
    setLogs([]);
    setPhase("Connecting to backend…");
    setStartedAt(Date.now());
    setElapsed(0);
    setRunning(true);

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    let savedId: string | undefined;
    const onEvent = (ev: RunEvent) => {
      if (ev.type === "start") {
        setPhase(`Job ${ev.job_id} started`);
        setLogs((ls) => [...ls, `[start] job ${ev.job_id}`]);
      } else if (ev.type === "log") {
        setLogs((ls) => {
          const next = [...ls, ev.line];
          // cap to last 400 lines for memory
          return next.length > 400 ? next.slice(-400) : next;
        });
        const p = detectPhase(ev.line);
        if (p) setPhase(p);
      } else if (ev.type === "heartbeat") {
        setLogs((ls) => [
          ...ls,
          `[heartbeat] still running (${ev.elapsed}s quiet)…`,
        ]);
      } else if (ev.type === "saved") {
        savedId = ev.id;
        setLogs((ls) => [...ls, `[saved] persisted as ${ev.id}`]);
      } else if (ev.type === "warning") {
        setLogs((ls) => [...ls, `[warning] ${ev.message}`]);
      } else if (ev.type === "error") {
        setError(ev.message);
      } else if (ev.type === "complete") {
        if (ev.saved?.id) savedId = ev.saved.id;
        setPhase("Complete · saved to disk");
      }
    };

    try {
      const trace = await runDecision(
        {
          decision: trimmed,
          n,
          rounds,
          concurrency,
          mock,
          no_synth: noSynth,
        },
        { onEvent, signal: ctrl.signal },
      );
      const label =
        trace.decision.length > 60
          ? trace.decision.slice(0, 60) + "…"
          : trace.decision;
      onLoadCustom(label, trace, savedId);
      setPhase("Complete · saved to disk");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (ctrl.signal.aborted) {
        setError("Run cancelled.");
      } else {
        setError(msg);
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  }

  function cancel() {
    abortRef.current?.abort();
  }

  const healthDot =
    health.status === "ok"
      ? { color: "var(--color-ok)", label: "backend up" }
      : health.status === "down"
        ? { color: "var(--color-danger)", label: "backend offline" }
        : { color: "var(--color-warn)", label: "checking…" };

  return (
    <section className="panel p-5 space-y-4">
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-base font-medium">Run a new decision</h2>
          <p className="text-xs text-zinc-500">
            Architect designs the recipe, samples the population, runs every
            variant, and streams progress here. Rendered inline when done.
          </p>
        </div>
        <div className="flex items-center gap-3 text-[11px]">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block w-2 h-2 rounded-full"
              style={{ background: healthDot.color }}
            />
            <span className="text-zinc-300">{healthDot.label}</span>
            <span className="mono text-zinc-500">{BACKEND_URL}</span>
          </span>
          <button
            onClick={refreshHealth}
            className="px-2 py-0.5 rounded border border-zinc-700 text-zinc-400 hover:border-zinc-500"
            type="button"
            disabled={health.status === "checking"}
          >
            re-check
          </button>
        </div>
      </header>

      <form onSubmit={submit} className="space-y-3">
        <label className="block space-y-1.5">
          <span className="text-[10px] uppercase tracking-wider text-zinc-500">
            Decision
          </span>
          <textarea
            value={decision}
            onChange={(e) => setDecision(e.target.value)}
            disabled={running}
            rows={2}
            className="w-full bg-zinc-950 border border-zinc-700 rounded-md px-3 py-2 text-sm focus:outline-none focus:border-zinc-400 disabled:opacity-60 resize-y"
            placeholder='e.g. "Should we charge $10/mo for what we currently give away free?"'
          />
        </label>

        <div className="grid grid-cols-2 md:grid-cols-6 gap-3 items-end">
          <NumField
            label="Agents (n)"
            value={n}
            onChange={setN}
            min={2}
            max={60}
            disabled={running}
          />
          <NumField
            label="Rounds"
            value={rounds}
            onChange={setRounds}
            min={1}
            max={6}
            disabled={running}
          />
          <NumField
            label="Concurrency"
            value={concurrency}
            onChange={setConcurrency}
            min={1}
            max={24}
            disabled={running}
          />
          <ToggleField
            label="Mock mode"
            checked={mock}
            onChange={setMock}
            disabled={running}
            hint="no API; instant"
          />
          <ToggleField
            label="Skip synth"
            checked={noSynth}
            onChange={setNoSynth}
            disabled={running}
            hint="saves 1 call/variant"
          />
          <div className="flex gap-2 justify-end">
            {running ? (
              <button
                type="button"
                onClick={cancel}
                className="px-4 py-2 rounded border border-zinc-700 text-zinc-300 hover:border-zinc-500 text-sm"
              >
                Cancel
              </button>
            ) : (
              <button
                type="submit"
                className="px-4 py-2 rounded bg-white text-black hover:bg-zinc-200 text-sm font-medium disabled:opacity-60"
                disabled={
                  health.status === "down" ||
                  (!mock && !health.hasGeminiKey)
                }
              >
                Run live
              </button>
            )}
          </div>
        </div>

        {!mock && !health.hasGeminiKey && health.status === "ok" && (
          <div
            className="text-[11px] mono rounded px-2 py-1 inline-block"
            style={{
              background: "rgba(245, 158, 11, 0.12)",
              color: "var(--color-warn)",
            }}
          >
            GEMINI_API_KEY missing on backend — enable Mock mode or set the
            key in backend/.env.
          </div>
        )}

        {error && (
          <div
            className="text-xs mono rounded px-3 py-2 whitespace-pre-wrap"
            style={{
              background: "var(--color-danger-soft)",
              color: "var(--color-danger)",
              border: "1px solid var(--color-danger)",
            }}
          >
            {error}
          </div>
        )}
      </form>

      {(running || logs.length > 0) && (
        <div className="space-y-2">
          <div className="flex items-baseline justify-between text-[11px] text-zinc-500">
            <span>
              <span className="text-zinc-300">{phase ?? "Idle"}</span>
              {running && elapsed > 0 && (
                <span className="ml-2 mono">{elapsed.toFixed(1)}s</span>
              )}
            </span>
            <span className="mono">{logs.length} log lines</span>
          </div>
          <div
            ref={logBoxRef}
            className="bg-black border border-zinc-800 rounded-md p-4 text-[12px] mono leading-relaxed text-zinc-300 h-[28rem] overflow-y-auto"
          >
            {logs.length === 0 ? (
              <div className="text-zinc-600 italic">Waiting for output…</div>
            ) : (
              logs.map((l, i) => (
                <div
                  key={i}
                  className={
                    l.startsWith("[error]")
                      ? "text-red-400"
                      : l.startsWith("[heartbeat]")
                        ? "text-zinc-600"
                        : l.includes("PHASE")
                          ? "text-white font-medium"
                          : l.includes("⚠")
                            ? "text-amber-400"
                            : "text-zinc-400"
                  }
                >
                  {l}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function NumField({
  label,
  value,
  onChange,
  min,
  max,
  disabled,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
  disabled?: boolean;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-[10px] uppercase tracking-wider text-zinc-500">
        {label}
      </span>
      <input
        type="number"
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (!Number.isNaN(v)) onChange(Math.max(min, Math.min(max, v)));
        }}
        min={min}
        max={max}
        disabled={disabled}
        className="w-full bg-zinc-950 border border-zinc-700 rounded-md px-2 py-1.5 text-sm mono focus:outline-none focus:border-zinc-400 disabled:opacity-60"
      />
    </label>
  );
}

function ToggleField({
  label,
  checked,
  onChange,
  disabled,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (b: boolean) => void;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <label className="space-y-1 cursor-pointer">
      <span className="text-[10px] uppercase tracking-wider text-zinc-500 block">
        {label}
      </span>
      <span className="inline-flex items-center gap-2">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          disabled={disabled}
          className="accent-white"
        />
        {hint && (
          <span className="text-[10px] text-zinc-500">{hint}</span>
        )}
      </span>
    </label>
  );
}
