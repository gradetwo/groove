import { describe, expect, it } from "vitest";
import { notesInBarRange } from "../../mcp/arrangement";
import type { NoteEvent } from "../../src/types/arrangementV2";
const note = (startBeats: number, lengthBeats: number): NoteEvent => ({ pitch: 60, startBeats, lengthBeats, velocity: 100 });
const starts = (kept: Record<string, NoteEvent[]>): number[] => (kept.lead ?? []).map((n) => n.startBeats);
const BEATS_PER_BAR = 4;
describe("the notes that sound inside a bar span", () => {
  it("⭐ keeps exactly the bars asked for, with the end exclusive", () => {
    const all = { lead: [note(0, 1), note(16, 1), note(20, 1)] };
    expect(starts(notesInBarRange(all, { startBar: 0, endBar: 1 }, BEATS_PER_BAR))).toEqual([0]);
    expect(starts(notesInBarRange(all, { startBar: 4, endBar: 5 }, BEATS_PER_BAR))).toEqual([16]);
    expect(starts(notesInBarRange(all, { startBar: 0, endBar: 5 }, BEATS_PER_BAR))).toEqual([0, 16]);
  });
  it("⭐ keeps a note that began earlier and is still sounding in the span", () => {
    const all = { lead: [note(12, 16)] };
    expect(starts(notesInBarRange(all, { startBar: 4, endBar: 5 }, BEATS_PER_BAR))).toEqual([12]);
    expect(starts(notesInBarRange(all, { startBar: 5, endBar: 6 }, BEATS_PER_BAR))).toEqual([12]);
    expect(starts(notesInBarRange(all, { startBar: 0, endBar: 3 }, BEATS_PER_BAR))).toEqual([]);
    expect(starts(notesInBarRange(all, { startBar: 8, endBar: 9 }, BEATS_PER_BAR))).toEqual([]);
  });
  it("keeps the note's own start rather than clipping it to the span", () => {
    const kept = notesInBarRange({ lead: [note(12, 16)] }, { startBar: 5, endBar: 6 }, BEATS_PER_BAR);
    expect(kept.lead![0]!.startBeats).toBe(12);
    expect(kept.lead![0]!.lengthBeats).toBe(16);
  });
  it("drops tracks with nothing in the span, and keeps the ones with something", () => {
    const all = { lead: [note(0, 1)], pad: [note(400, 4)] };
    const kept = notesInBarRange(all, { startBar: 0, endBar: 1 }, BEATS_PER_BAR);
    expect(Object.keys(kept)).toEqual(["lead"]);
  });
  it("refuses a range that does not end after it starts, rather than returning nothing", () => {
    expect(() => notesInBarRange({}, { startBar: 4, endBar: 4 }, BEATS_PER_BAR)).toThrow(/end after it starts/);
    expect(() => notesInBarRange({}, { startBar: 4, endBar: 2 }, BEATS_PER_BAR)).toThrow(/end after it starts/);
    expect(() => notesInBarRange({}, { startBar: 0, endBar: 1 }, 0)).toThrow(/positive bar length/);
  });
});
