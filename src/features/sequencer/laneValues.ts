import type { ParameterDimension } from "./stepParameters";
export interface LaneDimensionSpec {
  min: number;
  max: number;
  step: number;
  largeStep: number;
  decimals: number;
  values?: readonly number[];
  preset: number;
  ratioToValue(ratio: number): number;
  heightPercent(value: number): number;
  format(value: number): string;
}
export const RATCHET_VALUES = [1, 2, 3, 4, 8] as const;
function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}
function roundTo(value: number, decimals: number): number {
  if (decimals <= 0) return Math.round(value);
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
export const LANE_SPECS: Record<ParameterDimension, LaneDimensionSpec> = {
  velocity: {
    min: 1,
    max: 127,
    step: 1,
    largeStep: 10,
    decimals: 0,
    preset: 100,
    ratioToValue: (ratio) => clamp(Math.round(ratio * 127), 1, 127),
    heightPercent: (value) => Math.max(5, (value / 127) * 100),
    format: (value) => `${value}`,
  },
  gate: {
    min: 0.1,
    max: 2,
    step: 0.1,
    largeStep: 0.5,
    decimals: 1,
    preset: 0.8,
    ratioToValue: (ratio) => Math.round((0.1 + ratio * 1.9) * 10) / 10,
    heightPercent: (value) => Math.max(5, Math.min(100, (value / 2) * 100)),
    format: (value) => `${Math.round(value * 100)}%`,
  },
  probability: {
    min: 0,
    max: 100,
    step: 1,
    largeStep: 10,
    decimals: 0,
    preset: 100,
    ratioToValue: (ratio) => Math.round(ratio * 100),
    heightPercent: (value) => Math.max(5, value),
    format: (value) => `${value}%`,
  },
  ratchet: {
    min: RATCHET_VALUES[0],
    max: RATCHET_VALUES[RATCHET_VALUES.length - 1],
    step: 1,
    largeStep: 2,
    decimals: 0,
    values: RATCHET_VALUES,
    preset: 1,
    ratioToValue: (ratio) => (ratio < 0.2 ? 1 : ratio < 0.4 ? 2 : ratio < 0.65 ? 3 : ratio < 0.85 ? 4 : 8),
    heightPercent: (value) => Math.max(12, (value / 8) * 100),
    format: (value) => `${value}x`,
  },
};
export function stepLaneValue(
  spec: LaneDimensionSpec,
  value: number,
  direction: 1 | -1,
  large = false
): number {
  if (spec.values) {
    const list = spec.values;
    const nearest = list.reduce(
      (best, candidate) => (Math.abs(candidate - value) < Math.abs(best - value) ? candidate : best),
      list[0]
    );
    const from = list.indexOf(nearest);
    const distance = large ? spec.largeStep : spec.step;
    const to = clamp(from + direction * distance, 0, list.length - 1);
    return list[to];
  }
  const magnitude = large ? spec.largeStep : spec.step;
  return roundTo(clamp(value + direction * magnitude, spec.min, spec.max), spec.decimals);
}
export interface LaneKeyboardBounds { count: number; }
export type LaneKeyboardIntent =
  | { kind: "cursor"; index: number }
  /** Change the value of the column the cursor is on. */
  | { kind: "value"; value: number };
export function laneKeyboardIntent(
  key: string,
  modifiers: { shift?: boolean; meta?: boolean; ctrl?: boolean },
  index: number,
  value: number,
  spec: LaneDimensionSpec,
  bounds: LaneKeyboardBounds
): LaneKeyboardIntent | null {
  if (modifiers.meta || modifiers.ctrl) return null;
  const shift = Boolean(modifiers.shift);
  const last = Math.max(0, bounds.count - 1);
  const to = (target: number): LaneKeyboardIntent => ({ kind: "cursor", index: clamp(Math.round(target), 0, last) });
  switch (key) {
    case "ArrowUp":
      return { kind: "value", value: stepLaneValue(spec, value, 1, shift) };
    case "ArrowDown":
      return { kind: "value", value: stepLaneValue(spec, value, -1, shift) };
    case "PageUp":
      return { kind: "value", value: stepLaneValue(spec, value, 1, true) };
    case "PageDown":
      return { kind: "value", value: stepLaneValue(spec, value, -1, true) };
    case "ArrowRight":
      return to(index + 1);
    case "ArrowLeft":
      return to(index - 1);
    case "Home":
      return to(0);
    case "End":
      return to(last);
    default:
      return null;
  }
}
