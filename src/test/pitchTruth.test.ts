import { describe, expect, it } from "vitest";
import { DEFAULT_NOTE_CONVENTION, centsBetween, describePitch, isMidiNote, noteFrequency, noteName, type NoteConvention } from "../data/pitchTruth";
describe("one pitch truth", () => {
  it("gives note 60 as C4 at 261.6256 Hz, and note 69 as A4 at 440 Hz, by default", () => {
    expect(DEFAULT_NOTE_CONVENTION).toBe("C4");
    expect(noteName(60)).toBe("C4");
    expect(noteName(69)).toBe("A4");
    expect(noteFrequency(60)).toBeCloseTo(261.6255653, 6);
    expect(noteFrequency(69)).toBe(440);
    expect(noteFrequency(72)).toBeCloseTo(523.2511306, 6);
  });
  it("spells every pitch class, and counts octaves the way scientific notation does", () => {
    expect(noteName(61)).toBe("C#4");
    expect(noteName(59)).toBe("B3");
    expect(noteName(0)).toBe("C-1");
    expect(noteName(127)).toBe("G9");
    expect(isMidiNote(0)).toBe(true);
    expect(isMidiNote(127)).toBe(true);
    expect(isMidiNote(128)).toBe(false);
    expect(isMidiNote(60.5)).toBe(false);
    expect(isMidiNote("60")).toBe(false);
  });
  it("changes the name across conventions and never the frequency — which is the whole point", () => {
    const conventions: NoteConvention[] = ["C4", "C3", "C5"];
    const names = conventions.map((convention) => noteName(60, convention));
    expect(names).toEqual(["C4", "C3", "C5"]);
    for (const convention of conventions) {
      expect(noteFrequency(60)).toBeCloseTo(261.6255653, 6);
      const report = describePitch({ midi: 60, convention });
      expect(report.name).toBe(noteName(60, convention));
      expect(report.frequencyHz).toBeCloseTo(261.6255653, 6);
      expect(report.soundingFrequencyHz).toBeCloseTo(261.6255653, 6);
      expect(report.convention).toBe(convention);
    }
  });
  it("lists transpositions instead of summing them into a number nobody can trace", () => {
    const report = describePitch({
      midi: 60,
      transpositions: [
        { source: "track transpose", semitones: -12, reversible: true, detail: "song.ts:90" },
        { source: "SFZ tune", semitones: 0.02, reversible: false, detail: "tune=+20 cents" },
      ],
    });
    expect(report.transposed).toBe(true);
    expect(report.totalSemitones).toBeCloseTo(-11.98, 6);
    expect(report.soundingMidi).toBeCloseTo(48.02, 6);
    expect(report.soundingFrequencyHz).toBeCloseTo(noteFrequency(48.02), 6);
    expect(report.midi).toBe(60);
    expect(report.frequencyHz).toBeCloseTo(261.6255653, 6);
    expect(report.transpositions.map((item) => item.source)).toEqual(["track transpose", "SFZ tune"]);
    expect(report.transpositions.every((item) => typeof item.reversible === "boolean")).toBe(true);
    const plain = describePitch({ midi: 60 });
    expect(plain.transposed).toBe(false);
    expect(plain.totalSemitones).toBe(0);
    expect(plain.transpositions).toEqual([]);
  });
  it("reports the sound source's own account, in the shape render_instrument_note already returns", () => {
    const report = describePitch({ midi: 60, source: { samplePath: "Strings/Violin Section/susVib/VlnEns_susVib_B2_v2.wav", rootKey: 59, ratio: 2 ** (1 / 12) } });
    expect(report.source?.rootKey).toBe(59);
    expect(report.source?.ratioCents).toBeCloseTo(100, 6);
    expect(report.source?.rootFrequencyHz).toBeCloseTo(246.9416506, 6);
    expect(centsBetween(report.source!.rootFrequencyHz, report.frequencyHz)).toBeCloseTo(100, 6);
    expect(describePitch({ midi: 60 }).source).toBeUndefined();
  });
  it("treats micro-tuning as cents in the exponent, not as a re-tuning of the formula", () => {
    expect(noteFrequency(69, 100)).toBeCloseTo(466.1637615, 6);
    expect(noteFrequency(69, -100)).toBeCloseTo(415.3046976, 6);
    expect(noteFrequency(69, 1200)).toBeCloseTo(880, 6);
    expect(noteFrequency(69, -1200)).toBeCloseTo(220, 6);
    expect(noteFrequency(60, 0)).toBeCloseTo(noteFrequency(60), 12);
    expect(centsBetween(noteFrequency(60), noteFrequency(60, 1))).toBeCloseTo(1, 6);
  });
});
