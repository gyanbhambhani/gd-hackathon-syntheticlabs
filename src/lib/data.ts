import sampleAJson from "@/data/sample_a.json";
import sampleBJson from "@/data/sample_b.json";
import sampleCJson from "@/data/sample_c.json";
import type { Trace } from "./types";
import { humanize } from "./adapter";

export interface BundledTrace {
  id: string;
  label: string;
  trace: Trace;
}

// Bundled traces ship with the app for the genericity-proof toggle.
// Labels are derived from each trace's own decision_type so this file
// never hardcodes any domain vocabulary at all. Sample C ships with
// a flagship multi-variant pricing run (student-plan decision) so the
// demo has a rich, narratively-loaded trace available offline.
function bundle(
  id: string,
  raw: unknown,
  labelOverride?: string,
): BundledTrace {
  const trace = raw as Trace;
  const label =
    labelOverride ?? humanize(trace.recipe?.decision_type) ?? id;
  return { id, label, trace };
}

export const BUNDLED_TRACES: BundledTrace[] = [
  bundle("sample-c", sampleCJson, "Student plan (flagship)"),
  bundle("sample-a", sampleAJson),
  bundle("sample-b", sampleBJson),
];

// Very loose validation: confirms the file parses and the keys the UI
// drives off exist. Returns a list of human-readable issues (empty =
// OK). Combined with recipe_validation_issues for the banner.
export function validateTrace(raw: unknown): {
  ok: boolean;
  trace: Trace | null;
  issues: string[];
} {
  const issues: string[] = [];
  if (!raw || typeof raw !== "object") {
    return { ok: false, trace: null, issues: ["not a JSON object"] };
  }
  const t = raw as Partial<Trace>;
  if (typeof t.decision !== "string") issues.push("missing `decision`");
  if (!t.recipe || typeof t.recipe !== "object") {
    issues.push("missing `recipe`");
  } else {
    const r = t.recipe;
    if (!Array.isArray(r.position_space))
      issues.push("recipe.position_space is not an array");
    if (!Array.isArray(r.fate_buckets))
      issues.push("recipe.fate_buckets is not an array");
    if (!Array.isArray(r.variants) || r.variants.length === 0)
      issues.push("recipe.variants is empty");
  }
  if (!Array.isArray(t.variants) || t.variants.length === 0)
    issues.push("variants[] is empty");
  if (!Array.isArray(t.deltas)) issues.push("deltas is not an array");

  if (issues.length > 0) {
    return { ok: false, trace: null, issues };
  }
  return { ok: true, trace: t as Trace, issues: [] };
}

// Parse a JSON string (e.g. from a drag-drop file) into a Trace.
export function parseTraceJson(text: string): {
  ok: boolean;
  trace: Trace | null;
  issues: string[];
} {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, trace: null, issues: [`JSON parse failed: ${msg}`] };
  }
  return validateTrace(raw);
}
