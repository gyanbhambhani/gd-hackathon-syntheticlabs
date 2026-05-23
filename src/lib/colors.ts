// Deterministic category color assignment. The same key always maps to
// the same slot in a given legend so legend ↔ swatch stays stable
// across renders. The loss fate gets --color-danger; everything else
// rotates through the category ramp.

const CAT_VAR_COUNT = 10;

export function categoryColor(index: number): string {
  return `var(--cat-${((index % CAT_VAR_COUNT) + CAT_VAR_COUNT) % CAT_VAR_COUNT})`;
}

export const DANGER_COLOR = "var(--color-danger)";

export function makeColorMap(keys: string[]): Map<string, string> {
  const m = new Map<string, string>();
  let i = 0;
  for (const k of keys) {
    if (!m.has(k)) {
      m.set(k, categoryColor(i));
      i++;
    }
  }
  return m;
}

// Fate color map: loss_fate → danger, all others → category ramp.
export function makeFateColorMap(
  fateBuckets: string[],
  lossFate: string | null,
): Map<string, string> {
  const m = new Map<string, string>();
  let i = 0;
  for (const f of fateBuckets) {
    if (lossFate && f === lossFate) {
      m.set(f, DANGER_COLOR);
    } else {
      m.set(f, categoryColor(i));
      i++;
    }
  }
  return m;
}

// For positions, we want the loss-mapped positions to read danger-ish.
// Optional second arg position_to_fate lets positions whose fate IS
// the loss fate render in danger; this surfaces the cascade visually.
export function makePositionColorMap(
  positions: string[],
  positionToFate: Record<string, string> | undefined,
  lossFate: string | null,
): Map<string, string> {
  const m = new Map<string, string>();
  let i = 0;
  for (const p of positions) {
    const isLoss =
      lossFate &&
      positionToFate &&
      positionToFate[p] === lossFate;
    if (isLoss) {
      m.set(p, DANGER_COLOR);
    } else {
      m.set(p, categoryColor(i));
      i++;
    }
  }
  return m;
}
