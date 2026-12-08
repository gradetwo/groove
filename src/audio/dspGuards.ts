export const MIN_GAIN = 1e-4;
export const MIN_FREQ = 10;
export const MAX_FREQ = 20000;
export function safeGain(value: number, fallback: number = MIN_GAIN): number {
  if (!Number.isFinite(value)) return fallback;
  return value < MIN_GAIN ? fallback : value;
}
export function safeFreq(value: number, fallback = MIN_FREQ): number {
  if (!Number.isFinite(value)) return fallback;
  if (value < MIN_FREQ) return fallback;
  return value > MAX_FREQ ? MAX_FREQ : value;
}
export function safeVelocity(velocity: number): number {
  if (!Number.isFinite(velocity)) return MIN_GAIN;
  return velocity < MIN_GAIN ? MIN_GAIN : velocity;
}
export function safeTime(value: number, fallback: number): number {
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}
