import { beforeEach, describe, expect, it } from "vitest";
import { ABLETON_NOTE_NAMES, TRACK_MIDI_MAPPINGS } from "../audio/AbletonExporter";
import { noteName } from "../data/pitchTruth";
describe("the Ableton export's note naming", () => {
  it("names the convention its labels use, and shows that the same numbers read differently under C4", () => {
    expect(ABLETON_NOTE_NAMES).toBe("C3");
    expect(noteName(36, ABLETON_NOTE_NAMES)).toBe("C1");
    expect(noteName(60, ABLETON_NOTE_NAMES)).toBe("C3");
    expect(noteName(72, ABLETON_NOTE_NAMES)).toBe("C4");
    expect(noteName(36, "C4")).toBe("C2");
    expect(noteName(60, "C4")).toBe("C4");
  });
  it("keeps the base notes exactly where they are, because they are what the export transposes by", () => {
    expect(TRACK_MIDI_MAPPINGS.map((row) => row.baseNote)).toEqual([36, 38, 42, 39, 36, 48, 60, 72]);
  });
});
