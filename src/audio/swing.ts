export const SWING_SCALE_OFF_8TH = 1;
export const SWING_SCALE_OFF_16TH = 0.5;
export const SWING_MAX = 0.75;
export function swingPositionScale(step: number): number {
  const inBeat = ((Math.floor(step) % 4) + 4) % 4;
  if (inBeat === 2) return SWING_SCALE_OFF_8TH;
  if (inBeat === 1 || inBeat === 3) return SWING_SCALE_OFF_16TH;
  return 0;
}
export function swingOffsetSeconds(step: number, swing: number, stepDur: number): number {
  const amount = Number.isFinite(swing) ? Math.max(0, Math.min(SWING_MAX, swing)) : 0;
  if (amount <= 0 || !Number.isFinite(stepDur) || stepDur <= 0) return 0;
  return swingPositionScale(step) * amount * 0.5 * stepDur;
}
export function swingMovesStep(step: number): boolean {
  return swingPositionScale(step) > 0;
}
