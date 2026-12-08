import { describe, it, expect } from "vitest";
import { createArrangement, humanizeArrangementNoteVelocity } from "../data/arrangementEdits";
import type { ArrangementV2, NoteEvent } from "../types/arrangementV2";
const withNotes = (notes: Partial<NoteEvent>[]): { arrangement: ArrangementV2; trackId: string } => {
  const base = createArrangement("s1");
  const trackId = base.tracks[0]!.id;
  const landed: NoteEvent[] = notes.map((over, index) => ({ pitch: over.pitch ?? 60 + index, startBeats: over.startBeats ?? index * 0.25, lengthBeats: over.lengthBeats ?? 0.25, velocity: over.velocity ?? 100 }));
  return { arrangement: { ...base, notesByTrack: { [trackId]: landed } }, trackId };
};
const velocitiesOf = (arrangement: ArrangementV2, trackId: string) =>
  (arrangement.notesByTrack?.[trackId] ?? []).map((note) => note.velocity);
describe("humanizeArrangementNoteVelocity", () => {
  it("⭐ moves velocities and leaves them playable", () => {
    const { arrangement, trackId } = withNotes([{ pitch: 60 }, { pitch: 62 }, { pitch: 64 }, { pitch: 65 }]);
    const after = humanizeArrangementNoteVelocity(arrangement, trackId);
    const velocities = velocitiesOf(after, trackId);
    expect(velocities, "something changed, or the control does nothing").not.toEqual([100, 100, 100, 100]);
    for (const velocity of velocities) {
      expect(velocity).toBeGreaterThanOrEqual(1);
      expect(velocity).toBeLessThanOrEqual(127);
    }
  });
  it("⭐ is reproducible: the same bars humanise the same way every time", () => {
    const { arrangement, trackId } = withNotes([{ pitch: 60 }, { pitch: 63 }, { pitch: 67 }]);
    const once = velocitiesOf(humanizeArrangementNoteVelocity(arrangement, trackId), trackId);
    const twice = velocitiesOf(humanizeArrangementNoteVelocity(arrangement, trackId), trackId);
    expect(once).toEqual(twice);
    const compounded = velocitiesOf(humanizeArrangementNoteVelocity(humanizeArrangementNoteVelocity(arrangement, trackId), trackId), trackId);
    expect(compounded).toEqual(once.map((velocity, index) => velocity + (once[index]! - 100)));
  });
  it("⚠️ clamps to playable, so a humanisation cannot silence a note", () => {
    const { arrangement, trackId } = withNotes([{ pitch: 60, velocity: 1 }, { pitch: 61, velocity: 127 }, { pitch: 62, velocity: 126 }]);
    const velocities = velocitiesOf(humanizeArrangementNoteVelocity(arrangement, trackId, { amount: 40 }), trackId);
    for (const velocity of velocities) {
      expect(velocity, "a velocity of 0 would mute the note").toBeGreaterThanOrEqual(1);
      expect(velocity).toBeLessThanOrEqual(127);
    }
  });
  it("⭐ touches exactly the marked notes, and the whole lane when nothing is marked", () => {
    const { arrangement, trackId } = withNotes([{ pitch: 60 }, { pitch: 62 }, { pitch: 64 }]);
    const only = (arrangement.notesByTrack![trackId] ?? []).slice(0, 1).map((note) => ({ pitch: note.pitch, startBeats: note.startBeats }));
    const marked = humanizeArrangementNoteVelocity(arrangement, trackId, { only });
    const untouched = velocitiesOf(arrangement, trackId);
    const after = velocitiesOf(marked, trackId);
    expect(after.slice(1), "the unmarked notes are exactly as they were").toEqual(untouched.slice(1));
    const whole = humanizeArrangementNoteVelocity(arrangement, trackId, {});
    expect(velocitiesOf(whole, trackId).filter((velocity) => velocity !== 100).length, "more than one note moved").toBeGreaterThan(1);
  });
  it("⭐ amount 0 is a no-op, and an unknown lane or an empty lane changes nothing", () => {
    const { arrangement, trackId } = withNotes([{ pitch: 60 }, { pitch: 62 }]);
    expect(humanizeArrangementNoteVelocity(arrangement, trackId, { amount: 0 })).toEqual(arrangement);
    expect(humanizeArrangementNoteVelocity(arrangement, "no-such-track")).toEqual(arrangement);
    const baseline = createArrangement("s1");
    const baselineId = baseline.tracks[0]!.id;
    const emptyLane: ArrangementV2 = { ...baseline, notesByTrack: { [baselineId]: [] } };
    const after = humanizeArrangementNoteVelocity(emptyLane, baselineId);
    expect(after, "returned unchanged, not given an empty entry").toEqual(emptyLane);
    expect(after.notesByTrack?.[baselineId], "and the lane is still the empty array it was").toEqual([]);
    const spread = (amount: number) => {
      const values = velocitiesOf(humanizeArrangementNoteVelocity(arrangement, trackId, { amount }), trackId);
      return Math.max(...values) - Math.min(...values);
    };
    expect(spread(20)).toBeGreaterThan(spread(2));
  });
});
