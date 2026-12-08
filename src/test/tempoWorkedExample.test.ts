import { describe, expect, it } from "vitest";
import { barSeconds, bpmAtBar } from "../data/tempoMap";
const march = { bpm: 66, tempoTrack: [{ atBar: 0, bpm: 66 }, { atBar: 32, bpm: 84 }, { atBar: 64, bpm: 66 }] };
const ritardando = { bpm: 96, tempoTrack: [{ atBar: 0, bpm: 96, curve: "linear" as const }, { atBar: 8, bpm: 72 }] };
describe("the worked tempo example", () => {
  it("reads 66 for bars 0-31, 84 for 32-63, and 66 again from 64", () => {
    expect(bpmAtBar(march, 0)).toBe(66);
    expect(bpmAtBar(march, 31)).toBe(66);
    expect(bpmAtBar(march, 32)).toBe(84);
    expect(bpmAtBar(march, 63)).toBe(84);
    expect(bpmAtBar(march, 64)).toBe(66);
    expect(bpmAtBar(march, 100)).toBe(66);
  });
  it("lands a jump **on** the bar rather than sliding into it", () => {
    expect(barSeconds(march, 31)).toBeCloseTo((4 * 60) / 66, 10);
    expect(barSeconds(march, 32)).toBeCloseTo((4 * 60) / 84, 10);
  });
  it("ramps between two points when the curve asks for it, rather than at the second", () => {
    expect(bpmAtBar(ritardando, 0)).toBe(96);
    expect(bpmAtBar(ritardando, 4)).toBeCloseTo(84, 10);
    expect(bpmAtBar(ritardando, 8)).toBe(72);
    expect(barSeconds(ritardando, 1)).toBeGreaterThan(barSeconds(ritardando, 0));
  });
  it("is independent of sections, so the example's bars are absolute", () => {
    expect(barSeconds({ ...march, bpm: 120 }, 32)).toBeCloseTo((4 * 60) / 84, 10);
  });
});
