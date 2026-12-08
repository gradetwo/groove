import { regionBars } from "./arrangementLanes";
import type { ArrangementV2 } from "../types/arrangementV2";
export type LoopRange = readonly [startBar: number, endBar: number];
export const DEFAULT_LOOP_BARS = 4;
export const MIN_LOOP_BARS = 1;
export function loopRangeAt(bars: number, startBar: number, length = DEFAULT_LOOP_BARS): LoopRange {
  const total = Math.max(MIN_LOOP_BARS, Math.round(bars));
  const wanted = Math.max(MIN_LOOP_BARS, Math.min(total, Math.round(length)));
  const latestStart = Math.max(0, total - wanted);
  const start = Math.max(0, Math.min(latestStart, Math.round(startBar)));
  return [start, start + wanted];
}
export function loopRangeFor(arrangement: ArrangementV2, startBar: number, length = DEFAULT_LOOP_BARS): LoopRange {
  return loopRangeAt(regionBars(arrangement), startBar, length);
}
export function moveLoop(loop: LoopRange, deltaBars: number, bars: number): LoopRange {
  const length = loop[1] - loop[0];
  const latestStart = Math.max(0, bars - length);
  const start = Math.max(0, Math.min(latestStart, Math.round(loop[0] + deltaBars)));
  return [start, start + length];
}
export function resizeLoop(loop: LoopRange, end: "start" | "end", deltaBars: number, bars: number): LoopRange {
  const [start, stop] = loop;
  if (end === "start") {
    const next = Math.max(0, Math.min(stop - MIN_LOOP_BARS, Math.round(start + deltaBars)));
    return [next, stop];
  }
  const next = Math.min(bars, Math.max(start + MIN_LOOP_BARS, Math.round(stop + deltaBars)));
  return [start, next];
}
export function barAtOffset(offsetPx: number, pixelsPerBar: number): number {
  if (!(pixelsPerBar > 0)) return 0;
  return Math.floor(offsetPx / pixelsPerBar);
}
export function loopLabel(loop: LoopRange): string {
  return `${loop[0] + 1}–${loop[1]}`;
}
export function applyLoopKey(loop: LoopRange, part: "rock" | "start" | "end", key: string, shiftKey: boolean, bars: number): LoopRange | undefined {
  const step = shiftKey ? DEFAULT_LOOP_BARS : 1;
  switch (key) {
    case "ArrowLeft":
      return part === "rock" ? moveLoop(loop, -step, bars) : resizeLoop(loop, part, -step, bars);
    case "ArrowRight":
      return part === "rock" ? moveLoop(loop, step, bars) : resizeLoop(loop, part, step, bars);
    case "Home":
      return part === "rock" ? moveLoop(loop, -loop[0], bars) : resizeLoop(loop, part, -loop[0], bars);
    case "End":
      return part === "rock" ? moveLoop(loop, bars - loop[1], bars) : resizeLoop(loop, part, bars - loop[1], bars);
    default:
      return undefined;
  }
}
