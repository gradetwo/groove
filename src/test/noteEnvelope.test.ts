import { describe, it, expect } from "vitest";
import { MIN_DECLICK_SEC, noteEnvelopeTimes, scheduleNoteEnvelope } from "../audio/noteEnvelope";
const GATES = [0.01, 0.02, 0.044, 0.125, 0.25, 0.5, 1.2, 2.4];
describe("note envelope scheduling", () => {
  it("keeps every stage in order for every gate length", () => {
    for (const gate of GATES) {
      const times = noteEnvelopeTimes(10, gate);
      expect(times.attackAt, `gate ${gate}`).toBeGreaterThan(10);
      expect(times.dropAt, `gate ${gate}`).toBeGreaterThan(times.attackAt);
      expect(times.releaseAt, `gate ${gate}`).toBeGreaterThan(times.dropAt);
      expect(times.stopAt, `gate ${gate}`).toBeGreaterThan(times.releaseAt);
    }
  });
  it("always leaves a real de-click release", () => {
    for (const gate of GATES) {
      const times = noteEnvelopeTimes(0, gate);
      expect(times.releaseAt - times.dropAt, `gate ${gate}`).toBeGreaterThanOrEqual(MIN_DECLICK_SEC - 1e-9);
    }
  });
  it("keeps the articulation: the note is silent by its own gate (when the gate allows room)", () => {
    for (const gate of [0.05, 0.125, 0.25, 0.5, 1.2, 2.4]) {
      const times = noteEnvelopeTimes(0, gate);
      expect(Math.abs(times.releaseAt - gate), `gate ${gate}`).toBeLessThan(0.002);
      expect(times.stopAt).toBeGreaterThan(times.releaseAt);
    }
  });
  it("shrinks the drop rather than overlapping the release when the gate is short", () => {
    const short = noteEnvelopeTimes(0, 0.05);
    const long = noteEnvelopeTimes(0, 1.0);
    expect(short.dropAt - short.attackAt).toBeLessThan(long.dropAt - long.attackAt);
    const oldDropAt = 0.006 + 0.22;
    expect(short.releaseAt).toBeLessThan(oldDropAt);
    expect(short.dropAt).toBeLessThan(short.releaseAt);
  });
  it("applies a monotonic ramp with no step in it", () => {
    const events: Array<{ type: string; value: number; time: number }> = [];
    const param = {
      setValueAtTime: (value: number, time: number) => events.push({ type: "set", value, time }),
      linearRampToValueAtTime: (value: number, time: number) => events.push({ type: "linear", value, time }),
      exponentialRampToValueAtTime: (value: number, time: number) => events.push({ type: "exp", value, time }),
    };
    const times = scheduleNoteEnvelope(param, { now: 5, peak: 0.8, gateSec: 0.125 });
    expect(events.map((event) => event.type)).toEqual(["set", "linear", "exp", "exp"]);
    for (let i = 1; i < events.length; i += 1) {
      expect(events[i].time, `event ${i}`).toBeGreaterThan(events[i - 1].time);
    }
    expect(events[0].value).toBeCloseTo(0.0001, 6);
    expect(events[1].value).toBeCloseTo(0.8, 6);
    expect(events[2].value).toBeLessThan(events[1].value);
    expect(events[3].value).toBeLessThan(events[2].value);
    expect(events[3].time).toBeCloseTo(times.releaseAt, 9);
  });
  it("never asks an exponential ramp for zero", () => {
    const values: number[] = [];
    const param = {
      setValueAtTime: (value: number) => values.push(value),
      linearRampToValueAtTime: (value: number) => values.push(value),
      exponentialRampToValueAtTime: (value: number) => values.push(value),
    };
    scheduleNoteEnvelope(param, { now: 0, peak: 0, gateSec: 0.1 });
    for (const value of values) expect(value).toBeGreaterThan(0);
  });
});
