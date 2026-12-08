import { describe, it, expect } from "vitest";
import { TIMBRE_BAND_CENTRES_HZ, TIMBRE_BAND_COUNT, bandEnergies, fingerprintChannels, fingerprintDistance, type TimbreFingerprint } from "./helpers/timbre";
function sine(
  freq: number,
  peak: number,
  seconds: number,
  sampleRate: number,
  phase = 0
): Float32Array {
  const out = new Float32Array(Math.round(seconds * sampleRate));
  for (let i = 0; i < out.length; i++) {
    out[i] = peak * Math.sin((2 * Math.PI * freq * i) / sampleRate + phase);
  }
  return out;
}
function argmaxBand(fingerprint: TimbreFingerprint): number {
  let index = 0;
  for (let k = 1; k < fingerprint.bandDb.length; k++) {
    if (fingerprint.bandDb[k] > fingerprint.bandDb[index]) index = k;
  }
  return index;
}
const SAMPLE_RATE = 48000;
describe("timbre fingerprint (V-10)", () => {
  it("exposes 13 two-thirds-octave band centres from 31.5 Hz", () => {
    expect(TIMBRE_BAND_CENTRES_HZ).toHaveLength(TIMBRE_BAND_COUNT);
    expect(TIMBRE_BAND_CENTRES_HZ[0]).toBe(31.5);
    expect(TIMBRE_BAND_CENTRES_HZ[TIMBRE_BAND_COUNT - 1]).toBeCloseTo(8064, 6);
    for (let k = 1; k < TIMBRE_BAND_COUNT; k++) {
      const ratio = TIMBRE_BAND_CENTRES_HZ[k] / TIMBRE_BAND_CENTRES_HZ[k - 1];
      expect(ratio, `band ${k}/${k - 1} ratio`).toBeCloseTo(Math.pow(2, 2 / 3), 3);
    }
  });
  it("is level independent: −20 dB of gain moves bandDb < 0.5 dB while rmsDb moves 20 dB", () => {
    const loud = fingerprintChannels([sine(1000, 0.5, 0.5, SAMPLE_RATE)], SAMPLE_RATE);
    const quiet = fingerprintChannels([sine(1000, 0.05, 0.5, SAMPLE_RATE)], SAMPLE_RATE);
    let maxDelta = 0;
    for (let k = 0; k < TIMBRE_BAND_COUNT; k++) {
      maxDelta = Math.max(maxDelta, Math.abs(loud.bandDb[k] - quiet.bandDb[k]));
    }
    expect(
      maxDelta,
      `max bandDb delta across a −20 dB gain change = ${maxDelta.toFixed(4)} dB`
    ).toBeLessThan(0.5);
    expect(
      loud.rmsDb - quiet.rmsDb,
      `rmsDb loud = ${loud.rmsDb.toFixed(3)} dBFS, quiet = ${quiet.rmsDb.toFixed(3)} dBFS`
    ).toBeCloseTo(20, 1);
  });
  it("puts a 1 kHz sine in the band nearest 1 kHz", () => {
    const f = fingerprintChannels([sine(1000, 0.5, 1, SAMPLE_RATE)], SAMPLE_RATE);
    const argmax = argmaxBand(f);
    expect(argmax, `argmax band = ${argmax} (centre ${TIMBRE_BAND_CENTRES_HZ[argmax]} Hz)`).toBe(7);
    expect(
      f.bandDb[8],
      `band 7 (800.1 Hz) = ${f.bandDb[7].toFixed(3)} dB, band 8 (1270 Hz) = ${f.bandDb[8].toFixed(3)} dB`
    ).toBeLessThan(f.bandDb[7]);
    expect(f.bandDb[6]).toBeLessThan(f.bandDb[7]);
  });
  it("discriminates 100 Hz from 5 kHz far more than two takes of the same tone", () => {
    const takeA = fingerprintChannels([sine(100, 0.5, 1, SAMPLE_RATE)], SAMPLE_RATE);
    const takeB = fingerprintChannels([sine(100, 0.5, 1, SAMPLE_RATE, 0.37)], SAMPLE_RATE);
    const other = fingerprintChannels([sine(5000, 0.5, 1, SAMPLE_RATE)], SAMPLE_RATE);
    const sameTimbre = fingerprintDistance(takeA, takeB);
    const differentTimbre = fingerprintDistance(takeA, other);
    expect(sameTimbre, `same-timbre distance = ${sameTimbre.toFixed(4)} dB`).toBeLessThan(0.5);
    expect(
      differentTimbre,
      `different-timbre distance = ${differentTimbre.toFixed(4)} dB`
    ).toBeGreaterThan(5);
    expect(
      differentTimbre,
      `different = ${differentTimbre.toFixed(4)} dB, same = ${sameTimbre.toFixed(4)} dB ` +
        `(ratio ${(differentTimbre / sameTimbre).toFixed(1)}x)`
    ).toBeGreaterThan(sameTimbre * 10);
  });
  it("orders centroid by frequency and keeps it within one band of the tone", () => {
    const low = fingerprintChannels([sine(200, 0.5, 1, SAMPLE_RATE)], SAMPLE_RATE);
    const high = fingerprintChannels([sine(4000, 0.5, 1, SAMPLE_RATE)], SAMPLE_RATE);
    expect(low.centroidHz, `200 Hz centroid = ${low.centroidHz.toFixed(1)} Hz`).toBeLessThan(
      high.centroidHz
    );
    const lowErrorOctaves = Math.abs(Math.log2(low.centroidHz / 200));
    const highErrorOctaves = Math.abs(Math.log2(high.centroidHz / 4000));
    expect(
      lowErrorOctaves,
      `200 Hz centroid = ${low.centroidHz.toFixed(1)} Hz (${lowErrorOctaves.toFixed(3)} octave error)`
    ).toBeLessThan(0.5);
    expect(
      highErrorOctaves,
      `4 kHz centroid = ${high.centroidHz.toFixed(1)} Hz (${highErrorOctaves.toFixed(3)} octave error)`
    ).toBeLessThan(0.5);
  });
  it("rolls off low for a lowest-band tone and high for a highest-band tone", () => {
    const lowest = fingerprintChannels([sine(31.5, 0.5, 1, SAMPLE_RATE)], SAMPLE_RATE);
    const highest = fingerprintChannels([sine(8064, 0.5, 1, SAMPLE_RATE)], SAMPLE_RATE);
    expect(lowest.rolloffBand, `31.5 Hz rolloff band = ${lowest.rolloffBand}`).toBeLessThanOrEqual(
      3
    );
    expect(
      highest.rolloffBand,
      `8064 Hz rolloff band = ${highest.rolloffBand}`
    ).toBeGreaterThanOrEqual(10);
    expect(highest.rolloffBand).toBeGreaterThan(lowest.rolloffBand);
  });
  it("reports Pearson correlation of the channel pair (identical, inverted, mono, silent)", () => {
    const left = sine(440, 0.5, 0.5, SAMPLE_RATE);
    const inverted = new Float32Array(left.length);
    for (let i = 0; i < left.length; i++) inverted[i] = -left[i];
    expect(fingerprintChannels([left, left.slice()], SAMPLE_RATE).correlation).toBeCloseTo(1, 6);
    expect(fingerprintChannels([left, inverted], SAMPLE_RATE).correlation).toBeLessThanOrEqual(-0.99);
    expect(fingerprintChannels([left], SAMPLE_RATE).correlation).toBe(1);
    const silence = new Float32Array(left.length);
    expect(fingerprintChannels([silence, new Float32Array(left.length)], SAMPLE_RATE).correlation).toBe(0);
  });
  it("exposes per-band linear energies for single-band gate reasoning", () => {
    const energies = bandEnergies(sine(1000, 0.5, 0.5, SAMPLE_RATE), SAMPLE_RATE);
    expect(energies).toHaveLength(TIMBRE_BAND_COUNT);
    for (const energy of energies) {
      expect(Number.isFinite(energy)).toBe(true);
      expect(energy).toBeGreaterThanOrEqual(0);
    }
    let argmax = 0;
    for (let k = 1; k < energies.length; k++) {
      if (energies[k] > energies[argmax]) argmax = k;
    }
    expect(argmax).toBe(argmaxBand(fingerprintChannels([sine(1000, 0.5, 0.5, SAMPLE_RATE)], SAMPLE_RATE)));
  });
  it("stays finite and NaN-free on degenerate buffers, with the documented floors", () => {
    const cases: Array<[string, Float32Array[]]> = [
      ["all-zero stereo", [new Float32Array(1024), new Float32Array(1024)]],
      ["single sample", [Float32Array.of(0.5)]],
      ["8-sample buffer, below the filter settling time", [sine(1000, 0.5, 8 / SAMPLE_RATE, SAMPLE_RATE)]],
    ];
    for (const [name, channels] of cases) {
      const f = fingerprintChannels(channels, SAMPLE_RATE);
      expect(f.bandDb, `${name}: band count`).toHaveLength(TIMBRE_BAND_COUNT);
      for (const value of f.bandDb)
        expect(Number.isFinite(value), `${name}: bandDb = ${value}`).toBe(true);
      expect(Number.isFinite(f.centroidHz), `${name}: centroid = ${f.centroidHz}`).toBe(true);
      expect(Number.isFinite(f.correlation), `${name}: correlation = ${f.correlation}`).toBe(true);
      expect(Number.isFinite(f.rmsDb), `${name}: rmsDb = ${f.rmsDb}`).toBe(true);
      expect(Number.isFinite(f.rolloffBand), `${name}: rolloff = ${f.rolloffBand}`).toBe(true);
    }
    const silence = fingerprintChannels([new Float32Array(1024), new Float32Array(1024)], SAMPLE_RATE);
    expect(silence.rmsDb, "all-zero rmsDb floor").toBe(-200);
  });
  it("is deterministic: the same buffer fingerprints byte-identically twice", () => {
    const buffer = sine(440, 0.5, 0.25, SAMPLE_RATE);
    const first = fingerprintChannels([buffer, buffer], SAMPLE_RATE);
    const second = fingerprintChannels([buffer, buffer], SAMPLE_RATE);
    expect(second).toEqual(first);
    const third = fingerprintChannels([sine(440, 0.5, 0.25, SAMPLE_RATE), sine(440, 0.5, 0.25, SAMPLE_RATE)], SAMPLE_RATE);
    expect(third).toEqual(first);
  });
  it("zeroes bands at or above Nyquist instead of producing NaNs (8 kHz)", () => {
    const rate = 8000;
    const f = fingerprintChannels([sine(1000, 0.5, 1, rate)], rate);
    const fields = [...f.bandDb, f.centroidHz, f.rolloffBand, f.correlation, f.rmsDb];
    for (const value of fields) expect(Number.isFinite(value), `finite: ${value}`).toBe(true);
    expect(f.bandDb[11]).toBeCloseTo(-120, 6);
    expect(f.bandDb[12]).toBeCloseTo(-120, 6);
    expect(f.bandDb[10]).toBeGreaterThan(-120);
  });
});
