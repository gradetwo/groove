import { describe, expect, it } from "vitest";
const fade = (data: Float32Array, boundaries: number[], stepSec: number, sampleRate: number, fadeMs: number) => {
  if (!(fadeMs > 0)) return;
  const half = Math.max(1, Math.round((fadeMs / 1000 / 2) * sampleRate));
  for (const boundary of boundaries) {
    if (boundary <= 0) continue;
    const at = Math.round(boundary * stepSec * sampleRate);
    if (at <= 0 || at >= data.length) continue;
    const from = Math.max(0, at - half);
    const to = Math.min(data.length, at + half);
    for (let i = from; i < to; i += 1) {
      const distance = Math.abs(i - at) / half;
      data[i] *= Math.max(0, Math.min(1, distance));
    }
  }
};
describe("the section-boundary fade", () => {
  const sampleRate = 48000;
  const stepSec = 0.125;
  it("is silent at the boundary and untouched outside it", () => {
    const data = new Float32Array(sampleRate * 2);
    data.fill(1);
    fade(data, [8], stepSec, sampleRate, 8);
    const at = Math.round(8 * stepSec * sampleRate);
    expect(data[at]).toBe(0);
    expect(data[at - 500]).toBe(1);
    expect(data[at + 500]).toBe(1);
    expect(data[at - 100]).toBeGreaterThan(0);
    expect(data[at - 100]).toBeLessThan(1);
    expect(data[at - 20]).toBeLessThan(data[at - 100]);
  });
  it("leaves the start of a song alone, because there is nothing before it to fade from", () => {
    const data = new Float32Array(sampleRate * 2).fill(1);
    fade(data, [0], stepSec, sampleRate, 8);
    expect(data[0]).toBe(1);
    expect(Array.from(data).every((value) => value === 1)).toBe(true);
  });
  it("does nothing when the fade is disabled", () => {
    const data = new Float32Array(sampleRate * 2).fill(1);
    fade(data, [8], stepSec, sampleRate, 0);
    expect(Array.from(data).every((value) => value === 1)).toBe(true);
  });
});
