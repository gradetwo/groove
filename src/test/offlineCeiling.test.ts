import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
import { describe, it, expect } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { applyOfflineCeiling } from "../audio/WavExporter";
import { limitBuffers, MASTER_LIMITER_CEILING_DB, MASTER_LIMITER_DETECTOR_MARGIN_DB, MASTER_LIMITER_INTERNAL_CEILING_DB, MASTER_LIMITER_LOOKAHEAD_MS } from "../audio/MasterLimiter";
import { truePeakDbChannels } from "./helpers/loudness";
const SAMPLE_RATE = 44100;
const CEILING_TOLERANCE_DB = 0.01;
const HOT_AMPLITUDE = 1.0;
function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}
function hotInterSampleSignal(frames: number, amplitude = HOT_AMPLITUDE): Float32Array {
  const out = new Float32Array(frames);
  for (let i = 0; i < out.length; i++) {
    out[i] = amplitude * Math.sin((Math.PI / 2) * i + Math.PI / 4);
  }
  return out;
}
function sine(freq: number, amplitude: number, frames: number): Float32Array {
  const out = new Float32Array(frames);
  for (let i = 0; i < out.length; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * freq * i) / SAMPLE_RATE);
  }
  return out;
}
function seamAtCeiling(channels: Float32Array[]): number {
  return truePeakDbChannels(channels);
}
describe("applyOfflineCeiling", () => {
  it("pulls hot material under the ceiling (the case the fallback used to leak)", () => {
    const frames = Math.round(SAMPLE_RATE * 0.5);
    const input = hotInterSampleSignal(frames);
    const before = seamAtCeiling([input]);
    expect(before).toBeGreaterThan(MASTER_LIMITER_CEILING_DB + 0.5);
    expect(before).toBeGreaterThan(MASTER_LIMITER_INTERNAL_CEILING_DB + 0.5);
    const { channels } = applyOfflineCeiling([input], SAMPLE_RATE);
    const after = seamAtCeiling(channels);
    expect(after).toBeLessThanOrEqual(MASTER_LIMITER_INTERNAL_CEILING_DB + CEILING_TOLERANCE_DB);
    expect(after).toBeLessThanOrEqual(MASTER_LIMITER_CEILING_DB + CEILING_TOLERANCE_DB);
  });
  it("reports the reduction it applied, so a caller can log it", () => {
    const frames = Math.round(SAMPLE_RATE * 0.5);
    const { gainReductionDb } = applyOfflineCeiling([hotInterSampleSignal(frames)], SAMPLE_RATE);
    expect(gainReductionDb).toBeGreaterThan(0);
    expect(Number.isFinite(gainReductionDb)).toBe(true);
  });
  it("leaves quiet material essentially untouched", () => {
    const frames = Math.round(SAMPLE_RATE * 0.5);
    const input = sine(220, dbToLinear(-20), frames);
    const before = seamAtCeiling([input]);
    const { channels, gainReductionDb } = applyOfflineCeiling([input], SAMPLE_RATE);
    const after = seamAtCeiling(channels);
    expect(before).toBeLessThan(MASTER_LIMITER_INTERNAL_CEILING_DB);
    expect(Math.abs(after - before)).toBeLessThan(0.05);
    expect(gainReductionDb).toBeLessThan(0.1);
  });
  it("is idempotent — limiting an already-limited buffer changes nothing", () => {
    const frames = Math.round(SAMPLE_RATE * 0.5);
    const once = applyOfflineCeiling([hotInterSampleSignal(frames)], SAMPLE_RATE);
    const twice = applyOfflineCeiling(once.channels, SAMPLE_RATE);
    expect(seamAtCeiling(twice.channels)).toBeLessThanOrEqual(MASTER_LIMITER_INTERNAL_CEILING_DB + CEILING_TOLERANCE_DB);
    expect(Math.abs(seamAtCeiling(twice.channels) - seamAtCeiling(once.channels))).toBeLessThan(0.02);
    expect(twice.gainReductionDb).toBeLessThanOrEqual(0.05);
  });
  it("does not mutate the buffers it is handed", () => {
    const frames = 4096;
    const input = hotInterSampleSignal(frames);
    const snapshot = Float32Array.from(input);
    applyOfflineCeiling([input], SAMPLE_RATE);
    expect(Array.from(input)).toEqual(Array.from(snapshot));
  });
  it("preserves length and channel count, and delays by the worklet's own lookahead", () => {
    const frames = 8192;
    const left = hotInterSampleSignal(frames);
    const right = sine(220, dbToLinear(-6), frames);
    const { channels } = applyOfflineCeiling([left, right], SAMPLE_RATE);
    expect(channels).toHaveLength(2);
    for (const channel of channels) expect(channel).toHaveLength(frames);
    const expectedLatency = Math.round((MASTER_LIMITER_LOOKAHEAD_MS / 1000) * SAMPLE_RATE);
    const limited = limitBuffers([Float32Array.from(left), Float32Array.from(right)], SAMPLE_RATE, { ceilingDb: MASTER_LIMITER_INTERNAL_CEILING_DB });
    expect(limited.latencySamples).toBe(expectedLatency);
    expect(channels[0].length).toBe(limited.channels[0].length);
  });
  it("keeps a quieter channel quieter (no blanket gain smash across the pair)", () => {
    const frames = Math.round(SAMPLE_RATE * 0.5);
    const loud = hotInterSampleSignal(frames);
    const quiet = sine(220, dbToLinear(-30), frames);
    const before = seamAtCeiling([quiet]);
    const { channels } = applyOfflineCeiling([loud, quiet], SAMPLE_RATE);
    expect(seamAtCeiling([channels[0]])).toBeLessThanOrEqual(MASTER_LIMITER_INTERNAL_CEILING_DB + CEILING_TOLERANCE_DB);
    expect(seamAtCeiling([channels[1]])).toBeLessThanOrEqual(before + 0.05);
  });
  it("keeps the public contract consistent with the internal ceiling it is given", () => {
    expect(MASTER_LIMITER_INTERNAL_CEILING_DB).toBeCloseTo(MASTER_LIMITER_CEILING_DB - MASTER_LIMITER_DETECTOR_MARGIN_DB, 6);
    expect(MASTER_LIMITER_INTERNAL_CEILING_DB).toBeLessThan(MASTER_LIMITER_CEILING_DB);
  });
});
describe("renderPatternOffline wiring", () => {
  const source = fs.readFileSync(path.join(process.cwd(), "src/audio/WavExporter.ts"), "utf8");
  it("defines the guard on the worklet's own kernel and ceiling", () => {
    expect(source).toMatch(/export function applyOfflineCeiling\(/);
    expect(source).toMatch(/import\s*\{[\s\S]*?limitBuffers[\s\S]*?\}\s*from\s*"\.\/MasterLimiter"/);
    expect(source).toMatch(/limitBuffers\([\s\S]*?ceilingDb:\s*MASTER_LIMITER_INTERNAL_CEILING_DB/);
  });
  it("compensates latency on both paths and guards only the fallback", () => {
    expect(source).toMatch(/if\s*\(\s*limiterKind\s*===\s*"worklet"\s*\)\s*\{((?!\}\s*else)[\s\S])*?asRequested\(compensate\(/);
    expect(source).toMatch(/if\s*\(\s*limiterKind\s*===\s*"worklet"\s*\)\s*\{((?!\}\s*else)[\s\S])*?(return\s+)?finish\(/);
    expect(source).toMatch(/applyOfflineCeiling\(\s*channels\s*,\s*rendered\.sampleRate\s*\)/);
    expect(source).toMatch(/asRequested\(compensate\(out,\s*guarded\.latencySamples\)\)\s+as\s+AudioBuffer;/);
    expect(source).toMatch(/asRequested\(compensate\(out,\s*guarded\.latencySamples\)\)[\s\S]{0,400}?(return\s+)?finish\(/);
  });
});
setGs1OfflineCapability("usable");
