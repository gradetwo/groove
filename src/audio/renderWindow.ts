import { RENDER_PREROLL_MAX_SEC } from "./renderTail";
export interface ChunkRenderWindow {
  fromStep: number;
  toStep: number;
  barStartSeconds: number;
  preRollFrames: number;
  barStartFrame: number;
  contextFrames: number;
  contextSeconds: number;
}
export interface RenderWindowInput {
  fromBar?: number;
  bars: number;
  bpm: number;
  sampleRate: number;
  stepDur: number;
  stepsPerBar: number;
  tailSec: number;
  preRollSec?: number;
  windowBars?: number;
  timing: { starts: number[]; total: number } | null;
}
export function computeRenderWindow(input: RenderWindowInput): ChunkRenderWindow | null {
  const fromBar = Number.isFinite(input.fromBar) ? Math.max(0, Math.floor(input.fromBar as number)) : 0;
  const windowBars = Number.isFinite(input.windowBars) ? Math.max(1, Math.floor(input.windowBars as number)) : undefined;
  if (fromBar <= 0 && windowBars === undefined) return null;
  const barStartStep = fromBar * input.stepsPerBar;
  const startStep = Math.min(barStartStep, Math.max(0, input.timing ? input.timing.starts.length - 1 : Infinity));
  const spanSteps = Math.round(input.stepsPerBar * (windowBars ?? Math.max(1, input.bars)));
  const barStartSeconds = input.timing ? input.timing.starts[startStep]! : barStartStep * input.stepDur;
  const preRollRequested = Number.isFinite(input.preRollSec) ? Math.max(0, input.preRollSec as number) : input.tailSec;
  const preRollSec = fromBar > 0 ? Math.min(preRollRequested, RENDER_PREROLL_MAX_SEC) : 0;
  const contextSeconds = preRollSec + spanSteps * input.stepDur + input.tailSec;
  const preRollFrames = Math.ceil(preRollSec * input.sampleRate);
  return {
    fromStep: startStep,
    toStep: startStep + spanSteps,
    barStartSeconds,
    preRollFrames,
    barStartFrame: preRollFrames,
    contextFrames: Math.ceil(contextSeconds * input.sampleRate),
    contextSeconds,
  };
}
