import { describe, it, expect } from "vitest";
import { AUTOMATION_DEFAULT_VALUE, AUTOMATION_RANGES, clampForParameter, clampGainDb, isAutomated, samplePerStep, valueAt, type AutomationPoint } from "../data/automation";
const FADE: AutomationPoint[] = [{ atBeats: 0, value: 0 }, { atBeats: 8, value: -12 }, { atBeats: 16, value: 0 }];
describe("an automation envelope", () => {
  it("⭐ holds its value outside the points instead of running away", () => {
    expect(valueAt(FADE, -5), "before the curve begins").toBe(0);
    expect(valueAt(FADE, 0)).toBe(0);
    expect(valueAt(FADE, 16)).toBe(0);
    expect(valueAt(FADE, 24), "after the curve ends it stays").toBe(0);
  });
  it("⭐ is a straight line in the parameter's own unit between two points", () => {
    expect(valueAt(FADE, 4), "half of 0 → −12").toBeCloseTo(-6, 10);
    expect(valueAt(FADE, 2)).toBeCloseTo(-3, 10);
    expect(valueAt(FADE, 12), "half of −12 → 0").toBeCloseTo(-6, 10);
    expect(valueAt([{ atBeats: 4, value: -3 }], 0)).toBe(-3);
    expect(valueAt([{ atBeats: 4, value: -3 }], 99)).toBe(-3);
  });
  it("⭐ treats an empty lane as 'not automated' rather than as a failure", () => {
    expect(valueAt([], 7)).toBe(AUTOMATION_DEFAULT_VALUE);
    expect(isAutomated(undefined)).toBe(false);
    expect(isAutomated({ parameter: "gainDb", points: [] })).toBe(false);
    expect(isAutomated({ parameter: "gainDb", points: [{ atBeats: 0, value: 0 }] })).toBe(true);
  });
  it("⭐ sorts unsorted input and lets the later point win where two share a beat", () => {
    const messy: AutomationPoint[] = [{ atBeats: 8, value: -12 }, { atBeats: 0, value: 0 }, { atBeats: 4, value: -99 }, { atBeats: 4, value: -6 }];
    expect(valueAt(messy, 4), "the later of two points at one beat is the one that counts").toBe(-6);
    expect(valueAt(messy, 8)).toBe(-12);
    expect(valueAt(messy, 2), "and the sorted line still reads correctly").toBeCloseTo(-3, 10);
    expect(valueAt([...messy, { atBeats: Number.NaN, value: 5 }], 8)).toBe(-12);
  });
  it("⭐ samples per step on the grid the caller names, not on an assumed one", () => {
    expect(samplePerStep(FADE, 4, 2)).toEqual([0, -3, -6, -9]);
    const whole = samplePerStep(FADE, 9, 2);
    expect(whole[4], "beat 8, the bottom of the fade").toBe(-12);
    expect(whole[8], "beat 16, back to unity").toBe(0);
    const eighths = samplePerStep(FADE, 4, 1);
    expect(eighths[1], "one beat in").toBeCloseTo(-1.5, 10);
    expect(samplePerStep([], 3, 1), "an empty lane samples as the default").toEqual([0, 0, 0]);
  });
  it("clamps a gain envelope to the range the mixer itself honours", () => {
    expect(clampGainDb(99)).toBe(6);
    expect(clampGainDb(-99)).toBe(-60);
    expect(clampGainDb(-6)).toBe(-6);
  });
});
describe("the automatable fields", () => {
  it("⭐ carries a range per parameter, each the one its own static setter honours", () => {
    expect(AUTOMATION_RANGES.gainDb).toEqual({ min: -60, max: 6, step: 1 });
    expect(AUTOMATION_RANGES.pan, "the scale the console's pan knob and the strips use").toEqual({ min: -1, max: 1, step: 0.05 });
    expect(AUTOMATION_RANGES.sendA).toEqual({ min: 0, max: 1, step: 0.05 });
    expect(AUTOMATION_RANGES.sendB).toEqual({ min: 0, max: 1, step: 0.05 });
  });
  it("⭐ clamps each parameter by its own range, so a pan lane is not clamped like a level", () => {
    expect(clampForParameter("pan", -3)).toBe(-1);
    expect(clampForParameter("pan", 0.25)).toBe(0.25);
    expect(clampForParameter("sendA", 4)).toBe(1);
    expect(clampForParameter("sendB", -1)).toBe(0);
    expect(clampForParameter("gainDb", 99)).toBe(6);
    expect(clampForParameter("pan", Number.NaN)).toBe(-1);
  });
});
