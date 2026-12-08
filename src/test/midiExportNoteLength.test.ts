import { describe, expect, it } from "vitest";
import { generateMidiBytes } from "../audio/MidiExporter";
import { fromMidi } from "../data/midiToArrangement";
import type { SequencerPattern } from "../types/genre";
const STEP_BEATS = 0.25;
const BEATS_PER_BAR = 4;
const patternWith = (gate: number): SequencerPattern => ({
  genre_id: "custom",
  bpm: 120,
  swing: 0,
  scale: "chromatic",
  resolution: "1/16",
  timeSignature: "4/4",
  totalSteps: 64,
  tracks: [
    {
      track_id: "lead",
      name: "Lead",
      instrument: "synth",
      steps: [1, ...new Array(63).fill(0)],
      velocity: [100, ...new Array(63).fill(0)],
      pitch: [48, ...new Array(63).fill(0)],
      gate: [gate, ...new Array(63).fill(0)],
      pan: 0,
      mute: false,
      solo: false,
    },
  ],
});
const longestImportedBeats = (gate: number): number => {
  const { parts } = fromMidi(generateMidiBytes({ bpm: 120, pattern: patternWith(gate), genreName: "custom" }));
  const notes = parts.flatMap((part) => part.notes ?? []);
  expect(notes.length, "the round trip must produce notes at all").toBeGreaterThan(0);
  return Math.max(...notes.map((note) => note.lengthBeats));
};
describe("a note's length through MIDI export and back", () => {
  it("⭐ keeps a four-bar note four bars long, where the grid's cap used to cut it to one", () => {
    expect(longestImportedBeats(4 * BEATS_PER_BAR / STEP_BEATS)).toBeCloseTo(4 * BEATS_PER_BAR, 6);
  });
  it("⭐ and the cap's own length is the discriminator: sixteen steps must stay sixteen", () => {
    expect(longestImportedBeats(1 * BEATS_PER_BAR / STEP_BEATS)).toBeCloseTo(BEATS_PER_BAR, 6);
    expect(longestImportedBeats(2 * BEATS_PER_BAR / STEP_BEATS)).toBeCloseTo(2 * BEATS_PER_BAR, 6);
  });
  it("holds a floor without a ceiling: a degenerate gate still exports as something audible", () => {
    expect(longestImportedBeats(0)).toBeGreaterThan(0);
  });
});
