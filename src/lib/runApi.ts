// Client for the backend /api/run streaming endpoint. Parses the
// ndjson stream and surfaces events to the caller via callbacks.

import type { Trace } from "./types";

export const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://127.0.0.1:8000";

export interface RunRequest {
  decision: string;
  n: number;
  rounds: number;
  seed?: number;
  concurrency: number;
  mock: boolean;
  no_synth: boolean;
}

export type RunEvent =
  | { type: "start"; job_id: string; decision: string; n: number; rounds: number; mock: boolean; no_synth: boolean }
  | { type: "log"; line: string }
  | { type: "heartbeat"; elapsed: number }
  | { type: "complete"; trace: Trace }
  | { type: "error"; message: string; exit_code?: number };

export interface RunCallbacks {
  onEvent: (e: RunEvent) => void;
  signal?: AbortSignal;
}

// POSTs to /api/run, parses the ndjson body line-by-line, invokes
// onEvent for each. Resolves with the final Trace if a complete event
// arrived; rejects on `error` event or transport failure.
export async function runDecision(
  req: RunRequest,
  cb: RunCallbacks,
): Promise<Trace> {
  const url = `${BACKEND_URL}/api/run`;
  let resp: Response;
  try {
    resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
      signal: cb.signal,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    throw new Error(
      `Could not reach backend at ${BACKEND_URL}. ${msg}`,
    );
  }

  if (!resp.ok) {
    let detail = "";
    try {
      detail = await resp.text();
    } catch {
      // ignore
    }
    throw new Error(
      `Backend returned ${resp.status} ${resp.statusText}: ${detail}`,
    );
  }

  const body = resp.body;
  if (!body) throw new Error("Backend returned empty body.");

  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let finalTrace: Trace | null = null;
  let errorMsg: string | null = null;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx = buffer.indexOf("\n");
      while (idx >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (line) {
          try {
            const obj = JSON.parse(line) as RunEvent;
            cb.onEvent(obj);
            if (obj.type === "complete") finalTrace = obj.trace;
            if (obj.type === "error") errorMsg = obj.message;
          } catch (e) {
            // ignore malformed line; keep streaming
            console.warn("ndjson parse fail", line, e);
          }
        }
        idx = buffer.indexOf("\n");
      }
    }
  } finally {
    reader.releaseLock();
  }

  if (errorMsg) throw new Error(errorMsg);
  if (!finalTrace) {
    throw new Error(
      "Stream ended without a `complete` event. The run probably " +
      "crashed before emitting a result.",
    );
  }
  return finalTrace;
}

export async function checkBackendHealth(): Promise<{
  ok: boolean;
  detail: string;
  hasGeminiKey: boolean;
}> {
  try {
    const r = await fetch(`${BACKEND_URL}/api/health`, {
      method: "GET",
      cache: "no-store",
    });
    if (!r.ok) {
      return { ok: false, detail: `HTTP ${r.status}`, hasGeminiKey: false };
    }
    const j = (await r.json()) as { ok?: boolean; has_gemini_key?: boolean };
    return {
      ok: !!j.ok,
      detail: "",
      hasGeminiKey: !!j.has_gemini_key,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, detail: msg, hasGeminiKey: false };
  }
}
