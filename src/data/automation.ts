export interface AutomationPoint { atBeats: number; value: number; }
export type AutomationParameter =
  | "gainDb"
  | "pan"
  | "sendA"
  | "sendB"
  /**
   * ⭐ **The insert chain's own fields**, named `<stage>.<field>` — the shape `TrackInsertParams` already has nested.
   *
   * They are here rather than as a separate concept because a lane is a curve on a value that exists: `low.gainDb` is
   * exactly `TrackV2.insert.low.gainDb`, so a lane and the panel's knob are the same number. The stages are the three EQ
   * bands; the compressor and the high-pass are deliberately absent, because their stages are written as a whole block
   * (`sendInsertCompressorSettings`) and a per-step value would be a second way to say the same thing.
   */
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
  const usable = points.filter((point) => Number.isFinite(point.atBeats) && Number.isFinite(point.value));
  const sorted = [...usable].sort((a, b) => a.atBeats - b.atBeats);
  const out: AutomationPoint[] = [];
  for (const point of sorted) {
    const last = out[out.length - 1];
    if (last && last.atBeats === point.atBeats) out[out.length - 1] = point;
    else out.push(point);
  }
  return out;
}
export function valueAt(points: readonly AutomationPoint[], atBeats: number): number {
  const sorted = normalised(points);
  if (sorted.length === 0) return AUTOMATION_DEFAULT_VALUE;
  const first = sorted[0]!;
  if (atBeats <= first.atBeats) return first.value;
  const last = sorted[sorted.length - 1]!;
  if (atBeats >= last.atBeats) return last.value;
  for (let i = 1; i < sorted.length; i++) {
    const right = sorted[i]!;
    if (atBeats > right.atBeats) continue;
    const left = sorted[i - 1]!;
    const span = right.atBeats - left.atBeats;
    if (span <= 0) return right.value;
    const t = (atBeats - left.atBeats) / span;
    return left.value + (right.value - left.value) * t;
  }
  return last.value;
}
export function isAutomated(lane: AutomationLane | undefined): boolean {
  return (lane?.points?.length ?? 0) > 0;
}
export function samplePerStep(points: readonly AutomationPoint[], stepCount: number, beatsPerStep: number): number[] {
  const out: number[] = [];
  for (let step = 0; step < stepCount; step++) out.push(valueAt(points, step * beatsPerStep));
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
