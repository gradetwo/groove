import type { DelayParams } from "./DelayBus";
import type { ReverbParams } from "./ReverbBus";
import { delayParamsAtTempo, type GenreFxProfile } from "../data/genreFx";
export const RENDER_TAIL_MIN_SEC = 0.6;
export const RENDER_TAIL_MAX_SEC = 5;
export const RENDER_TAIL_FLOOR_DB = 60;
export const RENDER_PREROLL_MAX_SEC = 30;
export interface RenderTailFx { reverb?: Partial<ReverbParams>; delay?: Partial<DelayParams>; delayDivision?: GenreFxProfile["delayDivision"]; }
export function resolveRenderTailSec(fx: RenderTailFx | null | undefined, bpm: number): number {
  if (!fx) return RENDER_TAIL_MIN_SEC;
  const reverbDecay = Number.isFinite(fx.reverb?.decaySec) ? Math.max(0, fx.reverb!.decaySec as number) : 0;
  const delay = delayParamsAtTempo({ reverb: fx.reverb, delay: fx.delay, delayDivision: fx.delayDivision ?? null } as GenreFxProfile, bpm);
  const delaySeconds = Number.isFinite(delay?.timeSeconds) ? Math.max(0, delay.timeSeconds) : 0;
  const feedback = Number.isFinite(delay?.feedback) ? Math.max(0, Math.min(0.95, delay.feedback)) : 0;
  const repeats = feedback > 0 ? Math.ceil(RENDER_TAIL_FLOOR_DB / (-20 * Math.log10(feedback))) : 0;
  const delayTail = delaySeconds * (repeats + 1);
  const derived = Math.max(reverbDecay, delayTail);
  return Math.max(RENDER_TAIL_MIN_SEC, Math.min(RENDER_TAIL_MAX_SEC, Number.isFinite(derived) ? derived : 0));
}
export function foldLoopTail(
  channels: readonly Float32Array[],
  loopFrames: number,
  tailFrames: number
): Float32Array[] {
  const length = Math.max(0, Math.floor(loopFrames));
  const tail = Math.max(0, Math.floor(tailFrames));
  return channels.map((source) => {
    const out = new Float32Array(length);
    if (length === 0) return out;
    for (let i = 0; i < Math.min(length, source.length); i += 1) out[i] = source[i];
    for (let i = 0; i < tail; i += 1) {
      const at = length + i;
      if (at >= source.length) break;
      out[i % length] += source[at];
    }
    return out;
  });
}
export function tailFramesOf(totalFrames: number, loopFrames: number): number {
  return Math.max(0, Math.min(Math.floor(totalFrames) - Math.floor(loopFrames), Math.floor(totalFrames)));
}
