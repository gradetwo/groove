import { hashSeed } from "./noise";
export const NOTE_VARIATION_MAX_DETUNE_CENTS = 12;
export const NOTE_VARIATION_MAX_CUTOFF_SCALE = 0.2;
export interface PolyVoiceVariation { detuneCents: number; cutoffScale: number; }
function hashUnit(seed: number, trackIndex: number, step: number, noteIndex: number, salt: number): number {
  const mixed = hashSeed((seed ^ Math.imul(trackIndex + 1, 0x9e3779b1) ^ (step << 8) ^ noteIndex ^ salt) >>> 0);
  return mixed / 0x100000000;
}
export function polyVoiceVariation(
  seed: number,
  trackIndex: number,
  step: number,
  noteIndex = 0
): PolyVoiceVariation {
  const safeSeed = Number.isFinite(seed) ? Math.floor(seed) >>> 0 : 0;
  const detuneDraw = hashUnit(safeSeed, trackIndex, step, noteIndex, 0x51ed2701);
  const cutoffDraw = hashUnit(safeSeed, trackIndex, step, noteIndex, 0x1b873593);
  return { detuneCents: (detuneDraw * 2 - 1) * NOTE_VARIATION_MAX_DETUNE_CENTS, cutoffScale: 1 + (cutoffDraw * 2 - 1) * NOTE_VARIATION_MAX_CUTOFF_SCALE };
}
export function variationSeedFrom(patternSeedString: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < patternSeedString.length; i += 1) {
    h ^= patternSeedString.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
