import { describe, it, expect } from "vitest";
import { isNoteInScale, quantizePitchToScale, quantizeTrackPitches, parseScaleString, normalizeRootNote, getScaleDegree, SCALES } from "../utils/scaleTheory";
describe("Scale Theory Engine (P6-02)", () => {
  describe("Root normalization and scale parsing", () => {
    it("normalizes flat notes to sharp notes", () => {
      expect(normalizeRootNote("Eb")).toBe("D#");
      expect(normalizeRootNote("Bb")).toBe("A#");
      expect(normalizeRootNote("Gb")).toBe("F#");
      expect(normalizeRootNote("C")).toBe("C");
    });
    it("parses diverse genre scale strings", () => {
      expect(parseScaleString("C minor")).toEqual({ root: "C", scaleId: "minor" });
      expect(parseScaleString("Eb major")).toEqual({ root: "D#", scaleId: "major" });
      expect(parseScaleString("A minor_pentatonic")).toEqual({ root: "A", scaleId: "minor_pentatonic" });
      expect(parseScaleString("F# Dorian")).toEqual({ root: "F#", scaleId: "dorian" });
      expect(parseScaleString("E blues")).toEqual({ root: "E", scaleId: "blues" });
      expect(parseScaleString("D Phrygian Dominant")).toEqual({ root: "D", scaleId: "phrygian_dominant" });
    });
  });
  describe("In-scale pitch validation", () => {
    it("validates C Natural Minor (C, D, D#, F, G, G#, A#)", () => {
      expect(isNoteInScale(48, "C", "minor")).toBe(true);
      expect(isNoteInScale(50, "C", "minor")).toBe(true);
      expect(isNoteInScale(51, "C", "minor")).toBe(true);
      expect(isNoteInScale(52, "C", "minor")).toBe(false);
      expect(isNoteInScale(53, "C", "minor")).toBe(true);
      expect(isNoteInScale(55, "C", "minor")).toBe(true);
      expect(isNoteInScale(58, "C", "minor")).toBe(true);
      expect(isNoteInScale(59, "C", "minor")).toBe(false);
    });
    it("validates A Minor Pentatonic (A, C, D, E, G)", () => {
      expect(isNoteInScale(57, "A", "minor_pentatonic")).toBe(true);
      expect(isNoteInScale(58, "A", "minor_pentatonic")).toBe(false);
      expect(isNoteInScale(60, "A", "minor_pentatonic")).toBe(true);
      expect(isNoteInScale(62, "A", "minor_pentatonic")).toBe(true);
      expect(isNoteInScale(64, "A", "minor_pentatonic")).toBe(true);
      expect(isNoteInScale(66, "A", "minor_pentatonic")).toBe(false);
      expect(isNoteInScale(67, "A", "minor_pentatonic")).toBe(true);
    });
    it("treats chromatic as always in-scale", () => {
      for (let note = 36; note <= 84; note++) {
        expect(isNoteInScale(note, "C", "chromatic")).toBe(true);
      }
    });
  });
  describe("Pitch quantization", () => {
    it("keeps already in-scale notes unchanged", () => {
      expect(quantizePitchToScale(48, "C", "minor")).toBe(48);
      expect(quantizePitchToScale(51, "C", "minor")).toBe(51);
    });
    it("quantizes out-of-scale E4 (64) to nearest in-scale note in C Minor", () => {
      const quantized = quantizePitchToScale(64, "C", "minor");
      expect([63, 65]).toContain(quantized);
      expect(isNoteInScale(quantized, "C", "minor")).toBe(true);
    });
    it("quantizes an entire track's pitch array", () => {
      const raw = [48, 49, null, 52, 55];
      const result = quantizeTrackPitches(raw, "C", "minor");
      expect(result[0]).toBe(48);
      expect(isNoteInScale(result[1]!, "C", "minor")).toBe(true);
      expect(result[2]).toBeNull();
      expect(isNoteInScale(result[3]!, "C", "minor")).toBe(true);
      expect(result[4]).toBe(55);
    });
  });
  describe("Scale degree calculation", () => {
    it("returns R for root and correct degree labels", () => {
      expect(getScaleDegree(48, "C", "minor")).toBe("R");
      expect(getScaleDegree(51, "C", "minor")).toBe("b3");
      expect(getScaleDegree(55, "C", "minor")).toBe("5");
      expect(getScaleDegree(52, "C", "minor")).toBeNull();
    });
  });
});
