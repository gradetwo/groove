import type { LoopRange } from "../../data/arrangementLoop";
function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}
export function loopStepsFor(loop: LoopRange | undefined, stepsPerBar: number, patternSteps: number): [number, number] | null {
  if (loop === undefined) return null;
  const perBar = Math.max(1, Math.round(stepsPerBar));
  const limit = Math.max(0, Math.round(patternSteps));
  const start = clamp(Math.round(loop[0]) * perBar, 0, limit);
  const end = clamp(Math.round(loop[1]) * perBar, 0, limit);
  return end > start ? [start, end] : null;
}
