import { describe, it, expect } from "vitest";
import { measureLoudnessRange } from "./helpers/loudness";
const SAMPLE_RATE = 44100;
const tone = (amplitude: number, seconds: number): Float32Array => {
  const frames = Math.round(SAMPLE_RATE * seconds);
  const signal = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) signal[i] = amplitude * Math.sin((2 * Math.PI * 220 * i) / SAMPLE_RATE);
  return signal;
};
describe("measureLoudnessRange · EBU R128 LRA", () => {
  it("reads about zero for a signal that never moves", () => {
    expect(measureLoudnessRange([tone(0.5, 12)], SAMPLE_RATE)).toBeLessThan(0.5);
  });
  it("reads a programmed 6 dB step as about 6 LU", () => {
    const quiet = tone(0.25, 6);
    const loud = tone(0.5, 6);
    const joined = new Float32Array(quiet.length + loud.length);
    joined.set(quiet, 0);
    joined.set(loud, quiet.length);
    const lra = measureLoudnessRange([joined], SAMPLE_RATE);
    expect(lra).toBeGreaterThan(4);
    expect(lra).toBeLessThan(7);
  });
  it("returns 0 rather than NaN for a clip shorter than one block", () => {
    expect(measureLoudnessRange([tone(0.5, 1)], SAMPLE_RATE)).toBe(0);
    expect(measureLoudnessRange([], SAMPLE_RATE)).toBe(0);
  });
});
