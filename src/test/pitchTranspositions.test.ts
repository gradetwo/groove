import { describe, expect, it } from "vitest";
import { GS1_PITCH_PARAMETERS, collectTranspositions, describePitch } from "../data/pitchTruth";
describe("the transposition report", () => {
  it("names each source instead of summing them into a number nobody can trace", () => {
    const report = collectTranspositions({ overridesTranspose: -12 });
    expect(report.map((item) => item.source)).toEqual(["section transpose"]);
    expect(report.map((item) => item.semitones)).toEqual([-12]);
    expect(report.every((item) => item.reversible)).toBe(true);
    expect(report[0]!.detail).toContain("src/types/song.ts:65");
    expect(report).toHaveLength(1);
  });
  it("keeps the GS-1 units apart — semitones are semitones and cents are hundredths", () => {
    const report = collectTranspositions({ gs1Parameters: { OSC1_PITCH: 12, OSC1_DETUNE: 50 } });
    expect(report.map((item) => item.source)).toEqual(["GS-1 OSC1_PITCH", "GS-1 OSC1_DETUNE"]);
    expect(report[0]!.semitones).toBe(12);
    expect(report[1]!.semitones).toBeCloseTo(0.5, 9);
    const byId = collectTranspositions({ gs1Parameters: { "4": 25 } });
    expect(byId).toHaveLength(1);
    expect(byId[0]!.semitones).toBeCloseTo(0.25, 9);
    const master = collectTranspositions({ gs1Parameters: { MASTER_TUNE: -35 } });
    expect(master[0]!.semitones).toBeCloseTo(-0.35, 9);
  });
  it("leaves out what is not a transposition, and says so in the table", () => {
    expect(GS1_PITCH_PARAMETERS.map((item) => item.id)).not.toContain(38);
    expect(collectTranspositions({ gs1Parameters: { PITCH_BEND_RANGE: 12 } })).toEqual([]);
    expect(collectTranspositions({ overridesTranspose: 0, gs1Parameters: { OSC1_PITCH: 0 } })).toEqual([]);
    expect(collectTranspositions({})).toEqual([]);
  });
  it("marks the library's own tuning as one we cannot undo from here", () => {
    const report = collectTranspositions({ sfz: { tuneCents: -20, rootKey: 59 } });
    expect(report).toHaveLength(1);
    expect(report[0]!.source).toBe("SFZ tune");
    expect(report[0]!.semitones).toBeCloseTo(-0.2, 9);
    expect(report[0]!.reversible).toBe(false);
    expect(report.some((item) => item.source === "rootKey")).toBe(false);
  });
  it("reaches the report a caller reads, with the total beside the list", () => {
    const transpositions = collectTranspositions({ overridesTranspose: -12, gs1Parameters: { OSC1_DETUNE: 50 } });
    const report = describePitch({ midi: 60, transpositions });
    expect(report.midi).toBe(60);
    expect(report.frequencyHz).toBeCloseTo(261.6255653, 6);
    expect(report.totalSemitones).toBeCloseTo(-11.5, 9);
    expect(report.soundingMidi).toBeCloseTo(48.5, 9);
    expect(report.transposed).toBe(true);
    expect(report.name).toBe("C4");
    expect(report.transpositions).toHaveLength(2);
  });
});
