const BAND_SPACING_OCTAVES = 2 / 3;
const LOWEST_BAND_CENTRE_HZ = 31.5;
export const TIMBRE_BAND_COUNT = 13;
export const TIMBRE_BAND_CENTRES_HZ: readonly number[] = Object.freeze(buildBandCentres());
export interface TimbreFingerprint { bandDb: number[]; centroidHz: number; rolloffBand: number; correlation: number; rmsDb: number; }
const BANDPASS_Q = 1 / (2 * Math.sinh((BAND_SPACING_OCTAVES * Math.LN2) / 2));
const ENERGY_RATIO_FLOOR = 1e-12;
const ROLLOFF_ENERGY_FRACTION = 0.85;
const SILENCE_RMS_DB = -200;
interface BandpassCoefficients { b0: number; b1: number; b2: number; a1: number; a2: number; }
function roundTo4SignificantDigits(value: number): number {
  if (!Number.isFinite(value) || value === 0) return value;
  const exponent = Math.ceil(Math.log10(Math.abs(value)));
  const scale = Math.pow(10, 4 - exponent);
  return Math.round(value * scale) / scale;
}
function buildBandCentres(): number[] {
  const centres: number[] = [];
  for (let k = 0; k < TIMBRE_BAND_COUNT; k++) {
    centres.push(roundTo4SignificantDigits(LOWEST_BAND_CENTRE_HZ * Math.pow(2, k * BAND_SPACING_OCTAVES)));
  }
  return centres;
}
function bandpassCoefficients(centreHz: number, sampleRate: number): BandpassCoefficients {
  const w0 = (2 * Math.PI * centreHz) / sampleRate;
  const alpha = Math.sin(w0) / (2 * BANDPASS_Q);
  const a0 = 1 + alpha;
  return { b0: alpha / a0, b1: 0, b2: -alpha / a0, a1: (-2 * Math.cos(w0)) / a0, a2: (1 - alpha) / a0 };
}
export function bandEnergies(samples: Float32Array, sampleRate: number): number[] {
  const energies: number[] = new Array<number>(TIMBRE_BAND_COUNT).fill(0);
  if (!(sampleRate > 0)) return energies;
  const nyquist = sampleRate / 2;
  for (let k = 0; k < TIMBRE_BAND_COUNT; k++) {
    const centreHz = TIMBRE_BAND_CENTRES_HZ[k];
    if (!(centreHz > 0) || !(centreHz < nyquist)) continue;
    const c = bandpassCoefficients(centreHz, sampleRate);
    let z1 = 0;
    let z2 = 0;
    let energy = 0;
    for (let i = 0; i < samples.length; i++) {
      const x = samples[i];
      const y = c.b0 * x + z1;
      z1 = c.b1 * x - c.a1 * y + z2;
      z2 = c.b2 * x - c.a2 * y;
      energy += y * y;
    }
    energies[k] = energy;
  }
  return energies;
}
function channelMix(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return channels[0];
  let length = channels[0].length;
  for (const channel of channels) {
    if (channel.length < length) length = channel.length;
  }
  const mono = new Float32Array(length);
  for (const channel of channels) {
    for (let i = 0; i < length; i++) mono[i] += channel[i] / channels.length;
  }
  return mono;
}
function pearsonCorrelation(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 0;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += a[i];
    meanB += b[i];
  }
  meanA /= n;
  meanB /= n;
  let covariance = 0;
  let varianceA = 0;
  let varianceB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    covariance += da * db;
    varianceA += da * da;
    varianceB += db * db;
  }
  if (!(varianceA > 0) || !(varianceB > 0)) return 0;
  return covariance / Math.sqrt(varianceA * varianceB);
}
export function fingerprintChannels(
  channels: Float32Array[],
  sampleRate: number
): TimbreFingerprint {
  const mono = channelMix(channels);
  const energies = bandEnergies(mono, sampleRate);
  let totalEnergy = 0;
  for (let k = 0; k < TIMBRE_BAND_COUNT; k++) totalEnergy += energies[k];
  const bandDb: number[] = new Array<number>(TIMBRE_BAND_COUNT);
  for (let k = 0; k < TIMBRE_BAND_COUNT; k++) {
    const ratio = totalEnergy > 0 ? energies[k] / totalEnergy : 0;
    bandDb[k] = 10 * Math.log10(Math.max(ratio, ENERGY_RATIO_FLOOR));
  }
  let weightedCentres = 0;
  let energySum = 0;
  for (let k = 0; k < TIMBRE_BAND_COUNT; k++) {
    weightedCentres += energies[k] * TIMBRE_BAND_CENTRES_HZ[k];
    energySum += energies[k];
  }
  const centroidHz = energySum > 0 ? weightedCentres / energySum : 0;
  let rolloffBand = 0;
  if (totalEnergy > 0) {
    let cumulative = 0;
    for (let k = 0; k < TIMBRE_BAND_COUNT; k++) {
      cumulative += energies[k];
      rolloffBand = k;
      if (cumulative >= ROLLOFF_ENERGY_FRACTION * totalEnergy) break;
    }
  }
  const correlation = channels.length < 2 ? 1 : pearsonCorrelation(channels[0], channels[1]);
  let rmsDb = SILENCE_RMS_DB;
  if (mono.length > 0) {
    let sumSquares = 0;
    for (let i = 0; i < mono.length; i++) sumSquares += mono[i] * mono[i];
    const meanSquare = sumSquares / mono.length;
    if (meanSquare > 0) rmsDb = 20 * Math.log10(Math.sqrt(meanSquare));
  }
  return { bandDb, centroidHz, rolloffBand, correlation, rmsDb };
}
export function fingerprintDistance(a: TimbreFingerprint, b: TimbreFingerprint): number {
  const n = Math.min(a.bandDb.length, b.bandDb.length);
  if (n === 0) return 0;
  let sum = 0;
  for (let k = 0; k < n; k++) sum += Math.abs(a.bandDb[k] - b.bandDb[k]);
  return sum / n;
}
