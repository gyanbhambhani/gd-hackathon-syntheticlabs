"use client";

import { useState } from "react";
import { saveTraceToHistory } from "@/lib/runApi";
import type { Trace } from "@/lib/types";

interface Props {
  trace: Trace;
  source: "bundle" | "history";
  activeId: string;
  onSaved: (id: string) => void;
}

function slug(s: string, max = 40): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, max) || "trace"
  );
}

export function TraceActions({ trace, source, activeId, onSaved }: Props) {
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A history-sourced trace is already on disk; saving again would
  // duplicate it. Only the bundled-sample and the (rare) in-memory
  // case need an explicit save.
  const alreadyPersisted = source === "history" && !activeId.startsWith("local_");

  async function handleSave() {
    setSaving(true);
    setError(null);
    setSavedNote(null);
    try {
      const meta = await saveTraceToHistory(trace);
      setSavedNote(`saved as ${meta.id}`);
      onSaved(meta.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  function handleDownload() {
    const json = JSON.stringify(trace, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `comparison_${slug(trace.decision)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-[11px]">
      {alreadyPersisted ? (
        <span
          className="mono text-[10px] px-2 py-1 rounded"
          style={{
            background: "rgba(16, 185, 129, 0.14)",
            color: "var(--color-ok)",
          }}
        >
          ✓ saved on disk
        </span>
      ) : (
        <button
          onClick={handleSave}
          disabled={saving}
          className="px-2.5 py-1 rounded border border-zinc-700 text-zinc-200 hover:border-zinc-500 disabled:opacity-60"
        >
          {saving ? "Saving…" : "Save to disk"}
        </button>
      )}
      <button
        onClick={handleDownload}
        className="px-2.5 py-1 rounded border border-zinc-700 text-zinc-400 hover:border-zinc-500"
        title="Download the raw comparison.json"
      >
        Download JSON
      </button>
      {savedNote && (
        <span
          className="mono text-[10px] px-2 py-1 rounded"
          style={{
            background: "rgba(16, 185, 129, 0.14)",
            color: "var(--color-ok)",
          }}
        >
          {savedNote}
        </span>
      )}
      {error && (
        <span
          className="mono text-[10px] px-2 py-1 rounded"
          style={{
            background: "var(--color-danger-soft)",
            color: "var(--color-danger)",
          }}
        >
          {error}
        </span>
      )}
    </div>
  );
}
