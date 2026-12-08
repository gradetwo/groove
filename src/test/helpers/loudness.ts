export interface BiquadCoefficients { b0: number; b1: number; b2: number; a1: number; a2: number; }
export interface KWeightingCoefficients { shelf: BiquadCoefficients; highpass: BiquadCoefficients; }
export interface LoudnessResult { integratedLufs: number; samplePeakDb: number; truePeakDb: number; ungatedLufs: number; gatedBlockCount: number; }
export const TRUE_PEAK_OVERSAMPLE_FACTOR = 4;
export const TRUE_PEAK_TAPS_PER_PHASE = 12;
export const TRUE_PEAK_KAISER_BETA = 8.0;
const ABSOLUTE_GATE_LUFS = -70;
const RELATIVE_GATE_LU = -10;
const LOUDNESS_OFFSET = -0.691;
const BLOCK_SECONDS = 0.4;
const SHORT_TERM_SECONDS = 3;
const SHORT_TERM_HOP_SECONDS = 1;
const LRA_RELATIVE_GATE_LU = 20;
const BLOCK_OVERLAP = 0.75;
export function kWeightingCoefficients(sampleRate: number): KWeightingCoefficients {
  const shelfG = 3.999843853973347;
  const shelfFc = 1681.974450955533;
  const shelfQ = 0.7071752369554196;
  const K1 = Math.tan((Math.PI * shelfFc) / sampleRate);
  const Vh = Math.pow(10, shelfG / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const shelfA0 = 1 + K1 / shelfQ + K1 * K1;
  const shelf: BiquadCoefficients = {
    b0: (Vh + (Vb * K1) / shelfQ + K1 * K1) / shelfA0,
    b1: (2 * (K1 * K1 - Vh)) / shelfA0,
    b2: (Vh - (Vb * K1) / shelfQ + K1 * K1) / shelfA0,
    a1: (2 * (K1 * K1 - 1)) / shelfA0,
    a2: (1 - K1 / shelfQ + K1 * K1) / shelfA0,
  };
  const hpFc = 38.13547087602444;
  const hpQ = 0.5003270373238773;
  const K2 = Math.tan((Math.PI * hpFc) / sampleRate);
  const hpA0 = 1 + K2 / hpQ + K2 * K2;
  const highpass: BiquadCoefficients = { b0: 1, b1: -2, b2: 1, a1: (2 * (K2 * K2 - 1)) / hpA0, a2: (1 - K2 / hpQ + K2 * K2) / hpA0 };
  return { shelf, highpass };
}
function applyBiquad(samples: Float32Array, c: BiquadCoefficients): Float32Array {
  const out = new Float32Array(samples.length);
  let z1 = 0;
  let z2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = c.b0 * x + z1;
    z1 = c.b1 * x - c.a1 * y + z2;
    z2 = c.b2 * x - c.a2 * y;
    out[i] = y;
  }
  return out;
}
export function kWeightChannel(samples: Float32Array, sampleRate: number): Float32Array {
  const { shelf, highpass } = kWeightingCoefficients(sampleRate);
  return applyBiquad(applyBiquad(samples, shelf), highpass);
}
function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  const half = x / 2;
  for (let k = 1; k < 64; k++) {
    term *= (half / k) * (half / k);
    sum += term;
    if (term < 1e-16 * sum) break;
  }
  return sum;
}
let cachedTruePeakTaps: Float32Array[] | null = null;
export function truePeakPolyphaseTaps(): Float32Array[] {
  const L = TRUE_PEAK_OVERSAMPLE_FACTOR;
  const P = TRUE_PEAK_TAPS_PER_PHASE;
  const N = L * P;
  const centre = N / 2;
  const windowCentre = (N - 1) / 2;
  const i0 = besselI0(TRUE_PEAK_KAISER_BETA);
  const prototype = new Float64Array(N);
  for (let n = 0; n < N; n++) {
    const t = (n - centre) / L;
    const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
    const r = (n - windowCentre) / windowCentre;
    const window = besselI0(TRUE_PEAK_KAISER_BETA * Math.sqrt(Math.max(0, 1 - r * r))) / i0;
    prototype[n] = sinc * window;
  }
  const branches: Float32Array[] = [];
  for (let p = 0; p < L; p++) {
    const taps = new Float32Array(P);
    let sum = 0;
    for (let k = 0; k < P; k++) {
      taps[k] = prototype[k * L + p];
      sum += taps[k];
    }
    if (sum !== 0) {
      for (let k = 0; k < P; k++) taps[k] /= sum;
    }
    branches.push(taps);
  }
  return branches;
}
function truePeakTaps(): Float32Array[] {
  if (!cachedTruePeakTaps) cachedTruePeakTaps = truePeakPolyphaseTaps();
  return cachedTruePeakTaps;
}
export function truePeakLinear(samples: Float32Array): number {
  const taps = truePeakTaps();
  const P = TRUE_PEAK_TAPS_PER_PHASE;
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const raw = Math.abs(samples[i]);
    if (raw > peak) peak = raw;
    for (let p = 0; p < taps.length; p++) {
      const branch = taps[p];
      let acc = 0;
      for (let k = 0; k < P; k++) {
        const j = i - k;
        if (j < 0) break;
        acc += branch[k] * samples[j];
      }
      const value = Math.abs(acc);
      if (value > peak) peak = value;
    }
  }
  return peak;
}
export function truePeakDb(samples: Float32Array, _sampleRate?: number): number {
  const peak = truePeakLinear(samples);
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
}
export function truePeakDbChannels(channels: Float32Array[]): number {
  let peak = 0;
  for (const channel of channels) {
    const value = truePeakLinear(channel);
    if (value > peak) peak = value;
  }
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity;
}
function loudnessOfBlock(meanSquareSum: number, blockSamples: number, channels: number): number {
  void channels;
  const meanSquare = meanSquareSum / blockSamples;
  if (meanSquare <= 0) return -Infinity;
  return 10 * Math.log10(meanSquare);
}
function meanLoudness(blocks: number[]): number {
  const meanPower = blocks.reduce((acc, l) => acc + Math.pow(10, l / 10), 0) / blocks.length;
  return LOUDNESS_OFFSET + 10 * Math.log10(meanPower);
}
export function measureLoudness(channels: Float32Array[], sampleRate: number): LoudnessResult {
  const empty: LoudnessResult = { integratedLufs: -Infinity, samplePeakDb: -Infinity, truePeakDb: -Infinity, ungatedLufs: -Infinity, gatedBlockCount: 0 };
  if (channels.length === 0 || channels[0].length === 0) {
    return empty;
  }
  let peak = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      const abs = Math.abs(channel[i]);
      if (abs > peak) peak = abs;
    }
  }
  const samplePeakDb = peak > 0 ? 20 * Math.log10(peak) : -Infinity;
  const truePeak = truePeakDbChannels(channels);
  const weighted = channels.map((channel) => kWeightChannel(channel, sampleRate));
  const blockSamples = Math.round(BLOCK_SECONDS * sampleRate);
  const hopSamples = Math.round(blockSamples * (1 - BLOCK_OVERLAP));
  const length = weighted[0].length;
  const blockLoudness: number[] = [];
  for (let start = 0; start + blockSamples <= length; start += hopSamples) {
    let sum = 0;
    for (const channel of weighted) {
      for (let i = start; i < start + blockSamples; i++) {
        sum += channel[i] * channel[i];
      }
    }
    const l = loudnessOfBlock(sum, blockSamples, weighted.length);
    if (l + LOUDNESS_OFFSET > ABSOLUTE_GATE_LUFS) blockLoudness.push(l);
  }
  if (blockLoudness.length === 0) {
    return { integratedLufs: -Infinity, samplePeakDb, truePeakDb: truePeak, ungatedLufs: -Infinity, gatedBlockCount: 0 };
  }
  const ungatedLufs = meanLoudness(blockLoudness);
  const relativeGate = ungatedLufs + RELATIVE_GATE_LU - LOUDNESS_OFFSET;
  const gated = blockLoudness.filter((l) => l > relativeGate);
  const integratedLufs = meanLoudness(gated.length > 0 ? gated : blockLoudness);
  return { integratedLufs, samplePeakDb, truePeakDb: truePeak, ungatedLufs, gatedBlockCount: gated.length };
}
export function sampleRmsDb(channels: Float32Array[]): number {
  let sum = 0;
  let count = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      sum += channel[i] * channel[i];
      count++;
    }
  }
  if (count === 0 || sum <= 0) return -Infinity;
  return 20 * Math.log10(Math.sqrt(sum / count));
}
export function measureLoudnessRange(channels: Float32Array[], sampleRate: number): number {
  if (channels.length === 0 || channels[0].length === 0) return 0;
  const weighted = channels.map((channel) => kWeightChannel(channel, sampleRate));
  const blockSamples = Math.round(SHORT_TERM_SECONDS * sampleRate);
  const hopSamples = Math.round(SHORT_TERM_HOP_SECONDS * sampleRate);
  const length = weighted[0].length;
  if (length < blockSamples) return 0;
  const blocks: number[] = [];
  for (let start = 0; start + blockSamples <= length; start += hopSamples) {
    let sum = 0;
    for (const channel of weighted) {
      for (let i = start; i < start + blockSamples; i++) sum += channel[i] * channel[i];
    }
    const block = loudnessOfBlock(sum, blockSamples, weighted.length) + 0;
    if (block > ABSOLUTE_GATE_LUFS) blocks.push(block);
  }
  if (blocks.length < 2) return 0;
  const mean = blocks.reduce((a, b) => a + b, 0) / blocks.length;
  const relativeGate = mean - LRA_RELATIVE_GATE_LU;
  const gated = blocks.filter((value) => value > relativeGate).sort((a, b) => a - b);
  if (gated.length < 2) return 0;
  const percentile = (fraction: number) =>
    gated[Math.min(gated.length - 1, Math.max(0, Math.round(fraction * (gated.length - 1))))];
  return Math.max(0, percentile(0.95) - percentile(0.1));
}
