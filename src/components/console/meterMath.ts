export const METER_MIN_DB = -60;
export const CLIP_ZONE_DB = -3;
export const SILENCE_LINEAR = 1e-5;
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
export function linearToDb(linear: number): number {
  if (!Number.isFinite(linear) || linear <= SILENCE_LINEAR) return -Infinity;
  return 20 * Math.log10(linear);
}
export function linearToMeterPosition(linear: number): number {
  return dbToMeterPosition(linearToDb(linear));
}
export function dbToMeterPosition(db: number): number {
  if (!Number.isFinite(db)) return 0;
  return clamp((db - METER_MIN_DB) / (0 - METER_MIN_DB), 0, 1);
}
export function clipZonePosition(): number {
  return dbToMeterPosition(CLIP_ZONE_DB);
}
export function formatDb(linear: number): string {
  const db = linearToDb(linear);
  if (!Number.isFinite(db)) return "-\u221E";
  if (db <= METER_MIN_DB) return `${METER_MIN_DB.toFixed(1)}`;
  return db >= 0 ? "0.0" : db.toFixed(1);
}
export function peakFromTimeDomain(bytes: Uint8Array): number {
  let peak = 0;
  let min = 255;
  let max = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    const sample = bytes[i];
    if (sample < min) min = sample;
    if (sample > max) max = sample;
    const deviation = Math.abs(sample - 128) / 128;
    if (deviation > peak) peak = deviation;
  }
  if (min === max) return 0;
  return peak;
}
function isClipping(linear: number): boolean {
  return linearToDb(linear) >= CLIP_ZONE_DB;
}
function panGains(pan: number): [number, number] {
  const clamped = clamp(pan, -1, 1);
  const angle = ((clamped + 1) * Math.PI) / 4;
  return [Math.cos(angle), Math.sin(angle)];
}
function levelAtAge(
  peak: number,
  ageMs: number,
  holdMs = 110,
  tauMs = 240
): number {
  if (peak <= 0) return 0;
  const decayAge = ageMs - holdMs;
  if (decayAge <= 0) return peak;
  const level = peak * Math.exp(-decayAge / tauMs);
  return level < SILENCE_LINEAR ? 0 : level;
}
export function followPeak(previous: number, current: number, release = 0.86): number {
  const next = Math.max(current, previous * release);
  return next < SILENCE_LINEAR ? 0 : next;
}
export interface PanLabel { side: "L" | "R" | "C"; amount: number; }
export function panLabel(pan: number): PanLabel {
  const clamped = clamp(pan, -1, 1);
  const amount = Math.round(Math.abs(clamped) * 100);
  if (amount === 0) return { side: "C", amount: 0 };
  return { side: clamped < 0 ? "L" : "R", amount };
}
