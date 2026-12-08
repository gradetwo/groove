export interface AutomationPoint { atBeats: number; value: number; }
export type AutomationParameter =
  | "gainDb"
  | "pan"
  | "sendA"
  | "sendB"
  | `${"low" | "mid" | "high"}.${"hz" | "gainDb" | "q"}`;
export interface AutomationLane { parameter: AutomationParameter; points: AutomationPoint[]; }
export const AUTOMATION_DEFAULT_VALUE = 0;
const INSERT_EQ_MIN_HZ = 20;
const INSERT_EQ_MAX_HZ = 18000;
const INSERT_EQ_MIN_GAIN_DB = -18;
const INSERT_EQ_MAX_GAIN_DB = 18;
const INSERT_EQ_MIN_Q = 0.2;
const INSERT_EQ_MAX_Q = 12;
export const AUTOMATION_MAX_DB = 6;
export const AUTOMATION_MIN_DB = -60;
function normalised(points: readonly AutomationPoint[]): AutomationPoint[] {
  const len = points.length;
  if (len === 0) return [];
  const usable: AutomationPoint[] = [];
  for (let i = 0; i < len; i++) {
    const p = points[i]!;
    if (Number.isFinite(p.atBeats) && Number.isFinite(p.value)) usable.push(p);
  }
  if (usable.length <= 1) return usable;
  usable.sort((a, b) => a.atBeats - b.atBeats);
  const out: AutomationPoint[] = [usable[0]!];
  for (let i = 1; i < usable.length; i++) {
    const p = usable[i]!;
    if (out[out.length - 1]!.atBeats === p.atBeats) out[out.length - 1] = p;
    else out.push(p);
  }
  return out;
}
export function valueAt(points: readonly AutomationPoint[], atBeats: number): number {
  const sorted = normalised(points);
  const len = sorted.length;
  if (len === 0) return AUTOMATION_DEFAULT_VALUE;
  const first = sorted[0]!;
  if (atBeats <= first.atBeats) return first.value;
  const last = sorted[len - 1]!;
  if (atBeats >= last.atBeats) return last.value;
  // Binary search first index with sorted[idx].atBeats >= atBeats
  let lo = 1;
  let hi = len - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid]!.atBeats < atBeats) lo = mid + 1;
    else hi = mid;
  }
  const right = sorted[lo]!;
  const left = sorted[lo - 1]!;
  const span = right.atBeats - left.atBeats;
  if (span <= 0) return right.value;
  return left.value + (right.value - left.value) * ((atBeats - left.atBeats) / span);
}
export function isAutomated(lane: AutomationLane | undefined): boolean {
  return (lane?.points?.length ?? 0) > 0;
}
export function samplePerStep(points: readonly AutomationPoint[], stepCount: number, beatsPerStep: number): number[] {
  const out = new Array<number>(stepCount);
  const sorted = normalised(points);
  const len = sorted.length;
  if (len === 0) {
    out.fill(AUTOMATION_DEFAULT_VALUE);
    return out;
  }
  const first = sorted[0]!;
  const last = sorted[len - 1]!;
  if (len === 1 || beatsPerStep <= 0) {
    for (let step = 0; step < stepCount; step++) {
      const b = step * beatsPerStep;
      out[step] = b <= first.atBeats ? first.value : b >= last.atBeats ? last.value : first.value;
    }
    return out;
  }
  // Single-pass monotone pointer: O(P log P + S) instead of O(S * P log P)
  let seg = 1;
  for (let step = 0; step < stepCount; step++) {
    const b = step * beatsPerStep;
    if (b <= first.atBeats) {
      out[step] = first.value;
    } else if (b >= last.atBeats) {
      out[step] = last.value;
    } else {
      while (seg < len - 1 && sorted[seg]!.atBeats < b) seg++;
      const right = sorted[seg]!;
      const left = sorted[seg - 1]!;
      const span = right.atBeats - left.atBeats;
      out[step] = span <= 0 ? right.value : left.value + (right.value - left.value) * ((b - left.atBeats) / span);
    }
  }
  return out;
}
export function clampGainDb(value: number): number {
  return Math.min(AUTOMATION_MAX_DB, Math.max(AUTOMATION_MIN_DB, value));
}
export const AUTOMATION_RANGES: Record<AutomationParameter, { min: number; max: number; step: number }> = {
  gainDb: { min: AUTOMATION_MIN_DB, max: AUTOMATION_MAX_DB, step: 1 },
  pan: { min: -1, max: 1, step: 0.05 },
  sendA: { min: 0, max: 1, step: 0.05 },
  sendB: { min: 0, max: 1, step: 0.05 },
  "low.hz": { min: INSERT_EQ_MIN_HZ, max: INSERT_EQ_MAX_HZ, step: 20 },
  "low.gainDb": { min: INSERT_EQ_MIN_GAIN_DB, max: INSERT_EQ_MAX_GAIN_DB, step: 1 },
  "low.q": { min: INSERT_EQ_MIN_Q, max: INSERT_EQ_MAX_Q, step: 0.1 },
  "mid.hz": { min: INSERT_EQ_MIN_HZ, max: INSERT_EQ_MAX_HZ, step: 20 },
  "mid.gainDb": { min: INSERT_EQ_MIN_GAIN_DB, max: INSERT_EQ_MAX_GAIN_DB, step: 1 },
  "mid.q": { min: INSERT_EQ_MIN_Q, max: INSERT_EQ_MAX_Q, step: 0.1 },
  "high.hz": { min: INSERT_EQ_MIN_HZ, max: INSERT_EQ_MAX_HZ, step: 20 },
  "high.gainDb": { min: INSERT_EQ_MIN_GAIN_DB, max: INSERT_EQ_MAX_GAIN_DB, step: 1 },
  "high.q": { min: INSERT_EQ_MIN_Q, max: INSERT_EQ_MAX_Q, step: 0.1 },
};
export const INSERT_AUTOMATION_PARAMETERS = ["low.gainDb", "low.hz", "low.q", "mid.gainDb", "mid.hz", "mid.q", "high.gainDb", "high.hz", "high.q"] as const satisfies readonly AutomationParameter[];
export function isInsertParameter(parameter: AutomationParameter): boolean {
  return parameter.startsWith("low.") || parameter.startsWith("mid.") || parameter.startsWith("high.");
}
export function clampForParameter(parameter: AutomationParameter, value: number): number {
  const range = AUTOMATION_RANGES[parameter];
  return Number.isFinite(value) ? Math.min(range.max, Math.max(range.min, value)) : range.min;
}
