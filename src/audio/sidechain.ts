import { getGenreDuck } from "../data/genreMix";
export const DUCK_ATTACK_SEC = 0.003;
export const DUCK_MIN_DEPTH_GAIN = 0.03;
export const DUCK_VELOCITY_FLOOR = 0.6;
export const DUCK_DIP_WINDOW_SEC = 0.005;
export const DUCK_DIP_SCAN_SEC = 0.06;
export interface KickDuckShape { attackSec: number; releaseSec: number; depthGain: number; }
export function resolveKickDuckShape(genreId: string | undefined | null, velocity01: number): KickDuckShape {
  const { duckDb, releaseMs } = getGenreDuck(genreId);
  const velocity = Number.isFinite(velocity01) ? Math.max(0, Math.min(1, velocity01)) : 1;
  const effectiveDb = duckDb * (DUCK_VELOCITY_FLOOR + (1 - DUCK_VELOCITY_FLOOR) * velocity);
  return { attackSec: DUCK_ATTACK_SEC, releaseSec: releaseMs / 1000, depthGain: Math.max(DUCK_MIN_DEPTH_GAIN, 10 ** (-effectiveDb / 20)) };
}
export function scheduleKickDuck(param: AudioParam, time: number, shape: KickDuckShape): void {
  param.cancelScheduledValues(time);
  param.setValueAtTime(1.0, time);
  param.linearRampToValueAtTime(shape.depthGain, time + shape.attackSec);
  param.exponentialRampToValueAtTime(1.0, time + shape.releaseSec);
}
export function duckGainAt(shape: KickDuckShape, seconds: number): number {
  if (seconds <= 0) return 1;
  if (seconds < shape.attackSec) {
    const progress = seconds / shape.attackSec;
    return 1 + (shape.depthGain - 1) * progress;
  }
  if (seconds >= shape.releaseSec) return 1;
  const span = Math.max(1e-6, shape.releaseSec - shape.attackSec);
  const progress = (seconds - shape.attackSec) / span;
  return shape.depthGain * (1 / shape.depthGain) ** progress;
}
export function duckDipDb(shape: KickDuckShape, steps = 64): number {
  const from = shape.attackSec;
  const to = shape.attackSec + DUCK_DIP_WINDOW_SEC;
  let total = 0;
  for (let i = 0; i < steps; i++) {
    const t = from + ((to - from) * (i + 0.5)) / steps;
    total += 20 * Math.log10(Math.max(duckGainAt(shape, t), 1e-9));
  }
  return total / steps;
}
