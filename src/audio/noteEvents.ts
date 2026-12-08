export function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
export function patternSeed(pattern: { genre_id?: string; bpm?: number; totalSteps?: number }): string {
  return `${pattern.genre_id ?? "pattern"}|${pattern.bpm ?? 120}|${pattern.totalSteps ?? 16}`;
}
export function deterministicRoll(seed: string, trackIdx: number, stepIdx: number, subIdx = 0): number {
  return hashString(`${seed}:${trackIdx}:${stepIdx}:${subIdx}`) % 100;
}
export function probabilityPasses(
  probability: number | undefined,
  seed: string,
  trackIdx: number,
  stepIdx: number,
  subIdx = 0
): boolean {
  if (probability === undefined) return true;
  if (!Number.isFinite(probability)) return true;
  if (probability >= 100) return true;
  if (probability <= 0) return false;
  return deterministicRoll(seed, trackIdx, stepIdx, subIdx) < probability;
}
export function resolveRatchet(
  explicit: number | undefined,
  isHatTriplet: boolean
): number {
  if (explicit !== undefined && Number.isFinite(explicit) && explicit > 1) {
    return Math.max(1, Math.min(8, Math.floor(explicit)));
  }
  return isHatTriplet ? 3 : 1;
}
export function ratchetVelocityScale(subIdx: number, ratchet: number): number {
  return 0.85 + (subIdx / ratchet) * 0.15;
}
export const HUMANISE_MAX_VELOCITY = 14;
export function clampVelocity(velocity: number): number {
  if (!Number.isFinite(velocity)) return 100;
  return Math.max(1, Math.min(127, Math.round(velocity)));
}
export function humaniseVelocity(
  velocity: number,
  seed: string,
  trackIdx: number,
  stepIdx: number,
  amount: number,
  subIdx = 0
): number {
  if (!(amount > 0) || !Number.isFinite(amount)) return clampVelocity(velocity);
  const roll = deterministicRoll(`${seed}:vel`, trackIdx, stepIdx, subIdx);
  const signed = (roll / 99) * 2 - 1;
  return clampVelocity(velocity + signed * amount * HUMANISE_MAX_VELOCITY);
}
