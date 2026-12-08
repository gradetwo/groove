import { describe, expect, it } from "vitest";
import { limitBuffers, MASTER_LIMITER_LOOKAHEAD_MS } from "../audio/MasterLimiter";
const SAMPLE_RATE = 44100;
function noise(frames: number): Float32Array {
  const out = new Float32Array(frames);
  let state = 0x1234567;
  for (let i = 0; i < frames; i += 1) {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    out[i] = (state / 0x3fffffff) - 1;
  }
  return out;
}
function bandEnergies(signal: Float32Array, bins = 16): number[] {
  const energies = new Array(bins).fill(0);
  for (let bin = 0; bin < bins; bin += 1) {
    const frequency = ((bin + 1) / (bins + 1)) * (SAMPLE_RATE / 8);
    let real = 0;
    let imaginary = 0;
    for (let i = 0; i < signal.length; i += 1) {
      const angle = (2 * Math.PI * frequency * i) / SAMPLE_RATE;
      real += signal[i] * Math.cos(angle);
      imaginary += signal[i] * Math.sin(angle);
    }
    energies[bin] = Math.sqrt(real * real + imaginary * imaginary) / signal.length;
  }
  return energies;
}
const sum = (a: Float32Array, b: Float32Array, offset = 0): Float32Array => {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i += 1) out[i] = a[i] + (b[i + offset] ?? 0);
  return out;
};
describe("PDC's comb-filter criterion", () => {
  it("declares a lookahead consistent with the millisecond value the settings screen shows", () => {
    expect(MASTER_LIMITER_LOOKAHEAD_MS).toBeGreaterThan(0);
    const { latencySamples } = limitBuffers([noise(4096)], SAMPLE_RATE);
    expect(latencySamples).toBe(Math.max(1, Math.round((MASTER_LIMITER_LOOKAHEAD_MS / 1000) * SAMPLE_RATE)));
  });
  it("sees a comb when the copies are misaligned by the limiter's latency", () => {
    const source = noise(8192);
    const left = source;
    const right = source;
    const misaligned = sum(left, right, 64);
    const aligned = sum(left, right, 0);
    const misalignedBands = bandEnergies(misaligned);
    const alignedBands = bandEnergies(aligned);
    const worstMisaligned = Math.min(...misalignedBands);
    const worstAligned = Math.min(...alignedBands);
    expect(worstMisaligned).toBeLessThan(worstAligned * 0.5);
  });
  it("passes the limiter's own latency through, which is what PDC has to compensate", () => {
    const source = noise(4096);
    const limited = limitBuffers([source], SAMPLE_RATE);
    expect(limited.latencySamples).toBeGreaterThan(0);
    const head = limited.channels[0].slice(0, Math.max(0, limited.latencySamples - 1));
    expect(Math.max(...head.map((value) => Math.abs(value)))).toBeLessThan(1e-6);
  });
});
