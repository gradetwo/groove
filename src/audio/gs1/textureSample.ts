export const TEXTURE_SAMPLE_SECONDS = 0.5;
export const TEXTURE_SAMPLE_ROOT = 60;
function makeRandom(seed: number): () => number {
  let state = (Number.isFinite(seed) ? Math.floor(seed) : 1) >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 0xffffffff;
  };
}
export function generateTextureSample(sampleRate: number, seed = 0x9e3779b9): Float32Array {
  const rate = Number.isFinite(sampleRate) && sampleRate > 0 ? Math.floor(sampleRate) : 44100;
  const frames = Math.max(1, Math.round(TEXTURE_SAMPLE_SECONDS * rate));
  const out = new Float32Array(frames);
  const random = makeRandom(seed);
  let smoothed = 0;
  const smoothing = 0.35;
  const decay = 6 / frames;
  for (let i = 0; i < frames; i += 1) {
    const white = random() * 2 - 1;
    smoothed += (white - smoothed) * smoothing;
    const brightness = 1 - 0.5 * (i / frames);
    out[i] = smoothed * brightness * Math.exp(-decay * i);
  }
  const clickPositions = [0.02, 0.09, 0.23, 0.41, 0.68];
  for (const fraction of clickPositions) {
    const at = Math.round(fraction * frames);
    const amplitude = 0.5 + 0.4 * random();
    const clickDecay = 0.004 * rate;
    for (let i = at; i < frames; i += 1) {
      const t = i - at;
      if (t > clickDecay * 4) break;
      out[i] += amplitude * (random() * 2 - 1) * Math.exp(-t / clickDecay);
    }
  }
  let peak = 0;
  for (let i = 0; i < frames; i += 1) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) {
    const scale = 0.9 / peak;
    for (let i = 0; i < frames; i += 1) out[i] *= scale;
  }
  return out;
}
