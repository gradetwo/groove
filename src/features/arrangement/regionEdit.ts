import { MIN_REGION_BARS } from "../../data/arrangementLanes";
import type { TrackRegion } from "../../types/arrangementV2";
export type RegionPart = "move" | "resize";
export type RegionCommand = "move-left" | "move-right" | "grow" | "shrink";
export const KEYBOARD_STEP_BARS = 1;
export function quantiseBars(deltaBars: number, unitBars: number | undefined): number {
  if (unitBars === undefined || !(unitBars > 0)) return deltaBars;
  return Math.round(deltaBars / unitBars) * unitBars;
}
export function regionStepBars(unitBars: number | undefined): number {
  return unitBars !== undefined && unitBars > 0 ? unitBars : KEYBOARD_STEP_BARS;
}
export function regionAfter(from: TrackRegion, part: RegionPart, deltaBars: number, bars: number): TrackRegion {
  const total = Math.max(MIN_REGION_BARS, bars);
  const start0 = Math.max(0, Math.min(total - MIN_REGION_BARS, from.startBar));
  const length = Math.max(MIN_REGION_BARS, Math.min(total - start0, from.endBar - start0));
  if (part === "resize") {
    const next = Math.max(MIN_REGION_BARS, Math.min(total - start0, length + deltaBars));
    return { startBar: start0, endBar: start0 + next };
  }
  const start = Math.max(0, Math.min(total - length, start0 + deltaBars));
  return { startBar: start, endBar: start + length };
}
export function dragRegion(
  from: TrackRegion,
  part: RegionPart,
  deltaPx: number,
  pixelsPerBar: number,
  unitBars: number | undefined,
  bars: number
): TrackRegion {
  const rawBars = pixelsPerBar > 0 ? deltaPx / pixelsPerBar : 0;
  return regionAfter(from, part, quantiseBars(rawBars, unitBars), bars);
}
export function regionCommandForKey(key: string, shiftKey = false): RegionCommand | null {
  switch (key) {
    case "ArrowLeft":
      return shiftKey ? "shrink" : "move-left";
    case "ArrowRight":
      return shiftKey ? "grow" : "move-right";
    default:
      return null;
  }
}
export function applyRegionCommand(from: TrackRegion, command: RegionCommand, stepBars: number, bars: number): TrackRegion {
  switch (command) {
    case "move-left":
      return regionAfter(from, "move", -stepBars, bars);
    case "move-right":
      return regionAfter(from, "move", stepBars, bars);
    case "grow":
      return regionAfter(from, "resize", stepBars, bars);
    case "shrink":
      return regionAfter(from, "resize", -stepBars, bars);
  }
}
