const LCG_MUL = 1664525;
const LCG_INC = 1013904223;
export const DEFAULT_NOISE_SEED = 0x2f6e2b1;
export function hashSeed(value: number): number {
  let h = 0x811c9dc5;
  for (let shift = 0; shift < 32; shift += 8) {
    h ^= (value >>> shift) & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
export function fillWhiteNoise(
  data: Float32Array,
  seed: number = DEFAULT_NOISE_SEED
): number {
  let state = seed >>> 0;
  for (let i = 0; i < data.length; i++) {
    state = (state * LCG_MUL + LCG_INC) >>> 0;
    data[i] = (state / 0xffffffff) * 2 - 1;
  }
  return state;
}
export function createSeededNoiseBuffer(
  ctx: BaseAudioContext,
  seconds = 2,
  seed: number = DEFAULT_NOISE_SEED
): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  fillWhiteNoise(buffer.getChannelData(0), seed);
  return buffer;
}
export function noiseOffsetForHit(
  position: number,
  bufferLength: number,
  neededSamples: number
): number {
  if (bufferLength <= 0) return 0;
  const usable = Math.max(1, bufferLength - Math.max(0, Math.floor(neededSamples)));
  return hashSeed(position) % usable;
}
export function noiseOffsetForLayer(
  position: number,
  layerIndex: number,
  bufferLength: number,
  neededSamples: number,
  layerCount = 4
): number {
  if (bufferLength <= 0) return 0;
  const usable = Math.max(1, bufferLength - Math.max(0, Math.floor(neededSamples)));
  const mixed = hashSeed(position + layerIndex * 0x9e3779b1);
  const stride = Math.max(1, Math.floor(usable / Math.max(1, layerCount)));
  return (mixed % stride) + Math.min(usable - 1, layerIndex * stride);
}
export function noisePositionFor(trackIdx: number, stepIdx: number, ratchetIndex = 0): number {
  return trackIdx * 65536 + stepIdx * 64 + ratchetIndex;
}
export interface HitVariation { pitchRatio: number; levelScale: number; decayScale: number; }
export const HIT_VARIATION_MAX_CENTS = 6;
export const HIT_VARIATION_MAX_LEVEL = 0.934;
export const HIT_VARIATION_MAX_DECAY = 0.04;
export function hitVariation(position: number | undefined): HitVariation {
  if (!position) {
    return { pitchRatio: 1, levelScale: 1, decayScale: 1 };
  }
  const signed = (salt: number): number => {
    const h = hashSeed((position ^ salt) >>> 0);
    return (h / 0xffffffff) * 2 - 1;
  };
  const cents = signed(0x9e3779b1) * HIT_VARIATION_MAX_CENTS;
  const level = signed(0x85ebca6b) * 0.033;
  const decay = signed(0xc2b2ae35) * HIT_VARIATION_MAX_DECAY;
  return { pitchRatio: Math.pow(2, cents / 1200), levelScale: Math.max(HIT_VARIATION_MAX_LEVEL, 1 + level), decayScale: 1 + decay };
}
