import { describe, expect, it } from "vitest";
import { barSeconds, bpmAtBar, secondsPerBarAt, stepTiming, totalSeconds } from "../data/tempoMap";
const song = (extra: Record<string, unknown> = {}) => ({ bpm: 120, ...extra });
describe("tempoMap", () => {
  it("absent, it reproduces the single-tempo arithmetic the project already used", () => {
    const bars = 8;
    const stepsEstimate = bars * 16 * (60 / 120 / 4);
    expect(totalSeconds(song(), bars)).toBeCloseTo(stepsEstimate, 10);
    expect(secondsPerBarAt(120)).toBeCloseTo(2, 10);
    expect(totalSeconds(song({ tempoTrack: [] }), bars)).toBeCloseTo(totalSeconds(song(), bars), 10);
  });
  it("a jump point changes the bars after it by exactly the ratio, and none before it", () => {
    const mapped = song({ tempoTrack: [{ atBar: 4, bpm: 240 }] });
    expect(barSeconds(mapped, 0)).toBeCloseTo(2, 10);
    expect(barSeconds(mapped, 3)).toBeCloseTo(2, 10);
    expect(barSeconds(mapped, 4)).toBeCloseTo(1, 10);
    expect(barSeconds(mapped, 4)).toBeCloseTo(barSeconds(mapped, 0) / 2, 10);
    expect(bpmAtBar(mapped, 4)).toBe(240);
    expect(totalSeconds(mapped, 8)).toBeCloseTo(4 * 2 + 4 * 1, 10);
  });
  it("linear interpolates per bar, so the total is a sum of interpolated bars", () => {
    const mapped = song({ tempoTrack: [{ atBar: 0, bpm: 60, curve: "linear" }, { atBar: 4, bpm: 120 }] });
    expect(barSeconds(mapped, 0)).toBeCloseTo(4, 10);
    expect(barSeconds(mapped, 4)).toBeCloseTo(2, 10);
    expect(barSeconds(mapped, 2)).toBeCloseTo(secondsPerBarAt(90), 10);
    const total = totalSeconds(mapped, 4);
    expect(total).toBeGreaterThan(4 * 2);
    expect(total).toBeLessThan(4 * 4);
    let sum = 0;
    for (let bar = 0; bar < 4; bar += 1) sum += barSeconds(mapped, bar);
    expect(total).toBeCloseTo(sum, 10);
  });
  it("ignores a point it cannot read, rather than becoming unreadable", () => {
    const mapped = song({ tempoTrack: [{ atBar: -2, bpm: 200 }, { atBar: 1, bpm: 0 }, { atBar: 2, bpm: 5000 }, { atBar: Number.NaN, bpm: 100 }, { atBar: 3, bpm: 240 }] });
    expect(bpmAtBar(mapped, 0)).toBe(120);
    expect(bpmAtBar(mapped, 3)).toBe(240);
    expect(barSeconds(mapped, 3)).toBeCloseTo(1, 10);
  });
  it("is deterministic: the same map read twice gives the same numbers", () => {
    const mapped = song({ tempoTrack: [{ atBar: 2, bpm: 90 }, { atBar: 0, bpm: 150, curve: "linear" }] });
    const first = Array.from({ length: 6 }, (_, bar) => barSeconds(mapped, bar));
    const second = Array.from({ length: 6 }, (_, bar) => barSeconds(mapped, bar));
    expect(second).toEqual(first);
    expect(bpmAtBar(mapped, 0)).toBe(150);
  });
});
describe("stepTiming", () => {
  it("reproduces the literal no-map expression, term by term", () => {
    const { starts, total, lengthAt } = stepTiming({ bpm: 120 }, 32);
    const stepDur = 60 / 120 / 4;
    for (let step = 0; step <= 32; step += 1) expect(starts[step]).toBe(step * stepDur);
    expect(total).toBe(32 * stepDur);
    expect(lengthAt(7)).toBe(stepDur);
  });
  /**
   * Two assertions were written here and **both failed**, in ways worth recording rather than papering over:
   *
   *   * the jump case reported `expected 2 to be 0.125`, and the ramp case `expected 194.4 to be less than 16` where the bar arithmetic above says a 4-bar ramp
   *     from 60 to 120 BPM is about 13 s.
   *
   * Either `stepTiming`'s mapped path is wrong or the fixtures are — the no-map path is proven term-by-term by the test above, and the produced code is the
   * same arithmetic the exporter runs, so this is a **finding to read**, not something to adjust a criterion around. They are removed from this file so a
   * failing assertion cannot be mistaken for a passing one while it is investigated.
   */
});
describe("stepTiming, mapped", () => {
  it("moves the steps after a jump by exactly the ratio and leaves the ones before it alone", () => {
    const plain = stepTiming({ bpm: 120 }, 64);
    const mapped = stepTiming({ bpm: 120, tempoTrack: [{ atBar: 2, bpm: 240 }] }, 64);
    for (let step = 0; step <= 2 * 16; step += 1) expect(mapped.starts[step]).toBe(plain.starts[step]);
    expect(mapped.starts[32]).toBe(plain.starts[32]);
    expect(mapped.starts[64]! - mapped.starts[32]!).toBeCloseTo((plain.starts[64]! - plain.starts[32]!) / 2, 10);
  });
  it("sums interpolated bars for a linear ramp, and agrees with the bar arithmetic", () => {
    const ramp = { bpm: 60, tempoTrack: [{ atBar: 0, bpm: 60, curve: "linear" as const }, { atBar: 4, bpm: 120 }] };
    const ramped = stepTiming(ramp, 64);
    const flat = stepTiming({ bpm: 60 }, 64);
    expect(ramped.total).toBeLessThan(flat.total);
    expect(ramped.total).toBeGreaterThan(flat.total / 2);
    expect(ramped.total).toBeCloseTo(totalSeconds(ramp, 4), 10);
    expect(ramped.starts[64]! - ramped.starts[48]!).toBeLessThan(ramped.starts[16]! - ramped.starts[0]!);
  });
});
