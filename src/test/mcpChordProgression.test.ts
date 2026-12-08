import { describe, expect, it } from "vitest";
import { applyChordProgression } from "../../mcp/progression";
import type { SequencerPattern } from "../types/genre";
function blank(): SequencerPattern {
  return {
    genre_id: "test",
    bpm: 120,
    swing: 0,
    scale: "minorPentatonic",
    totalSteps: 16,
    tracks: [
      { name: "Kick", instrument: "kick", track_id: "kick", steps: new Array(16).fill(0) },
      { name: "Chords", instrument: "synth", track_id: "chords", steps: new Array(16).fill(0), velocity: new Array(16).fill(0), pitch: new Array(16).fill(null), gate: new Array(16).fill(1) },
    ],
  };
}
const chordTrack = (pattern: SequencerPattern) => pattern.tracks.find((track) => track.track_id === "chords")!;
describe("apply_chord_progression", () => {
  it("writes one chord per bar with the length of a bar", () => {
    const result = applyChordProgression(blank(), { roman: "i-VI-III-VII", tonic: 60, mode: "minor" });
    expect(result.written).toBe(4);
    const track = chordTrack(result.pattern);
    expect(track.steps.filter((step) => step === 1).length).toBe(4);
    expect(track.steps.map((step, index) => (step ? index : -1)).filter((index) => index >= 0)).toEqual([0, 4, 8, 12]);
    for (const step of [0, 4, 8, 12]) expect(track.gate![step]).toBe(4);
  });
  it("uses the key it was given rather than a fixed one", () => {
    const inC = applyChordProgression(blank(), { roman: "I", tonic: 60 });
    const inG = applyChordProgression(blank(), { roman: "I", tonic: 67 });
    const root = (result: ReturnType<typeof applyChordProgression>) => chordTrack(result.pattern).pitch![0]!;
    expect(root(inC)).toBe(48);
    expect(root(inG)).toBe(root(inC) + 7);
    expect(inC.chords[0]!.length).toBeGreaterThan(1);
  });
  it("takes a library progression by id, and says what the library has when the id is wrong", () => {
    const listed = applyChordProgression(blank(), { progressionId: "i-VI-III-VII" });
    expect(listed.written > 0 || (listed.problems[0] ?? "").includes("the library has")).toBe(true);
    const missing = applyChordProgression(blank(), { progressionId: "no-such-progression" });
    expect(missing.written).toBe(0);
    expect(missing.problems.join(" ")).toContain("the library has");
    expect(missing.pattern).toEqual(blank());
  });
  it("says which chords did not fit instead of quietly writing fewer", () => {
    const result = applyChordProgression(blank(), { roman: "i-VI-III-VII-i-VI-III-VII", chordBeats: 4 });
    expect(result.written).toBe(4);
    expect(result.skipped.length).toBe(4);
    expect(result.skipped[0]).toContain("past the pattern's 16");
  });
  it("creates the chord lane when the pattern has none", () => {
    const noChords: SequencerPattern = { ...blank(), tracks: [blank().tracks[0]!] };
    const result = applyChordProgression(noChords, { roman: "I-IV-V-I" });
    expect(result.pattern.tracks.some((track) => track.track_id === "chords")).toBe(true);
    expect(result.written).toBe(4);
  });
  it("writes to the lane the caller names, by the same rule every other tool uses", () => {
    const result = applyChordProgression(blank(), { roman: "I", track: "kick" });
    const kick = result.pattern.tracks.find((track) => track.track_id === "kick")!;
    expect(kick.steps[0]).toBe(1);
    expect(chordTrack(result.pattern).steps.every((step) => step === 0)).toBe(true);
  });
  it("carries the velocity it was given, clamped to the model's range", () => {
    expect(chordTrack(applyChordProgression(blank(), { roman: "I", velocity: 70 }).pattern).velocity![0]).toBe(70);
    expect(chordTrack(applyChordProgression(blank(), { roman: "I", velocity: 900 }).pattern).velocity![0]).toBe(127);
  });
  it("returns the pattern untouched when there is nothing to apply", () => {
    const result = applyChordProgression(blank(), {});
    expect(result.written).toBe(0);
    expect(result.problems.join(" ")).toContain("nothing to apply");
    expect(result.pattern).toEqual(blank());
  });
  it("reports numerals it cannot read rather than silently dropping them", () => {
    const result = applyChordProgression(blank(), { roman: "I-XYZ-V" });
    expect(result.problems.join(" ")).toContain("XYZ");
  });
});
describe("apply_chord_progression replaces what it writes over", () => {
  it("clears the notes inside its own span and reports how many it replaced", () => {
    const pattern = blank();
    const chords = pattern.tracks.find((track) => track.track_id === "chords")!;
    chords.steps[0] = 1;
    chords.steps[4] = 1;
    chords.steps[8] = 1;
    chords.steps[15] = 1;
    const result = applyChordProgression(pattern, { roman: "i-VI", chordBeats: 4 });
    const track = result.pattern.tracks.find((candidate) => candidate.track_id === "chords")!;
    expect(result.cleared).toBe(2);
    expect(track.steps[8]).toBe(1);
    expect(track.steps[15]).toBe(1);
    expect(track.steps.filter((step) => step === 1).length).toBe(4);
  });
});
