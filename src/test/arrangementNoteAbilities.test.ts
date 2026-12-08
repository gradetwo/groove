import { beforeEach, describe, expect, it } from "vitest";
import { clearMcpArrangements, getMcpArrangement } from "../../mcp/arrangement";
import { TOOLS } from "../../mcp/registry";
const call = async (name: string, args: Record<string, unknown>) => {
  const tool = TOOLS.find((candidate) => candidate.name === name);
  expect(tool, `${name} must be on the surface`).toBeTruthy();
  return (await tool!.handler(args, {} as never)) as Record<string, unknown>;
};
const setup = async () => {
  const created = await call("create_arrangement", { blankKind: "synth" });
  const id = String(created.arrangementId);
  const track = await call("add_arrangement_track", { arrangementId: id, kind: "sampler", name: "part" });
  const trackId = String((((track.summary as { tracks?: Array<{ id: string }> })?.tracks ?? []).at(-1) as { id: string }).id);
  return { id, trackId };
};
const notesOf = (id: string, trackId: string) =>
  (getMcpArrangement(id)?.notesByTrack ?? {})[trackId] ?? [];
describe("the abilities the section tool carried, in arrangement terms", () => {
  beforeEach(() => clearMcpArrangements());
  it("carries a velocity ramp as the velocities of consecutive notes", async () => {
    const { id, trackId } = await setup();
    const ramp = [0.25, 0.5, 0.75, 1];
    for (const [index, velocity] of ramp.entries()) {
      await call("add_arrangement_note", { arrangementId: id, trackId, pitch: 60, startBeats: index, lengthBeats: 1, velocity });
    }
    expect(notesOf(id, trackId).map((note) => note.velocity)).toEqual(ramp);
  });
  it("carries a fill as a run of notes on consecutive beats", async () => {
    const { id, trackId } = await setup();
    for (let index = 0; index < 4; index += 1) {
      await call("add_arrangement_note", { arrangementId: id, trackId, pitch: 60 + index, startBeats: index, lengthBeats: 1, velocity: 0.9 });
    }
    const fill = notesOf(id, trackId);
    expect(fill.length).toBe(4);
    expect(fill.map((note) => note.startBeats)).toEqual([0, 1, 2, 3]);
  });
  it("carries a transposition as every note moved to another pitch", async () => {
    const { id, trackId } = await setup();
    for (let index = 0; index < 3; index += 1) {
      await call("add_arrangement_note", { arrangementId: id, trackId, pitch: 60 + index, startBeats: index, lengthBeats: 1, velocity: 0.8 });
    }
    for (const note of notesOf(id, trackId)) {
      await call("move_arrangement_note", { arrangementId: id, trackId, pitch: note.pitch, startBeats: note.startBeats, toPitch: note.pitch - 2, toStartBeats: note.startBeats });
    }
    expect(notesOf(id, trackId).map((note) => note.pitch).sort((a, b) => a - b)).toEqual([58, 59, 60]);
  });
});
  it("⭐ reports the pitch range a call wrote, and whether it widened the track", async () => {
    const { id, trackId } = await setup();
    const first = await call("add_arrangement_notes", { arrangementId: id, trackId, notes: [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }] });
    const firstAdded = first.addedPitchRange as { lowest: number; highest: number; lowestName: string };
    expect(firstAdded.lowest).toBe(60);
    expect(firstAdded.highest).toBe(60);
    expect(firstAdded.lowestName).toBe("C4");
    expect(first.widenedTrackRange).toBe(false);
    const second = await call("add_arrangement_notes", { arrangementId: id, trackId, notes: [{ pitch: 36, startBeats: 4, lengthBeats: 1, velocity: 100 }] });
    const secondAdded = second.addedPitchRange as { lowest: number };
    const trackRange = second.trackPitchRange as { lowest: number; highest: number };
    expect(secondAdded.lowest).toBe(36);
    expect(trackRange.lowest).toBe(36);
    const firstTrackRange = first.trackPitchRange as { highest: number };
    expect(trackRange.highest).toBe(firstTrackRange.highest);
    expect(second.widenedTrackRange).toBe(true);
    const pitches = notesOf(id, trackId).map((note) => note.pitch);
    expect(pitches).toContain(36);
    expect(pitches).toContain(60);
  });
  it("⭐ says what pitch range a region covers, and the track's own range beside it", async () => {
    const { id, trackId } = await setup();
    await call("add_arrangement_notes", { arrangementId: id, trackId, notes: [{ pitch: 48, startBeats: 0, lengthBeats: 1, velocity: 100 }, { pitch: 72, startBeats: 8, lengthBeats: 1, velocity: 100 }] });
    const first = await call("set_arrangement_region", { arrangementId: id, trackId, startBar: 0, endBar: 1 });
    expect((first.regionPitchRange as { lowest: number }).lowest).toBe(48);
    expect((first.regionPitchRange as { highest: number }).highest).toBe(48);
    expect((first.trackPitchRange as { highest: number }).highest).toBe(72);
    const empty = await call("set_arrangement_region", { arrangementId: id, trackId, startBar: 20, endBar: 21 });
    expect(empty.regionPitchRange).toBeNull();
    expect((empty.trackPitchRange as { lowest: number }).lowest).toBe(48);
    const cleared = await call("set_arrangement_region", { arrangementId: id, trackId, startBar: null, endBar: null });
    expect((cleared.regionPitchRange as { lowest: number }).lowest).toBe(48);
    expect((cleared.regionPitchRange as { highest: number }).highest).toBe(72);
  });
describe("transpose_arrangement_notes", () => {
  it("moves the notes inside the window and leaves the rest alone", async () => {
    const { id, trackId } = await setup();
    await call("add_arrangement_note", { arrangementId: id, trackId, pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 0.9 });
    await call("add_arrangement_note", { arrangementId: id, trackId, pitch: 64, startBeats: 8, lengthBeats: 1, velocity: 0.9 });
    await call("transpose_arrangement_notes", { arrangementId: id, trackId, fromBeats: 0, toBeats: 4, semitones: 12 });
    expect(notesOf(id, trackId).map((n) => n.pitch).sort((a, b) => a - b)).toEqual([64, 72]);
    await call("transpose_arrangement_notes", { arrangementId: id, trackId, fromBeats: 100, toBeats: 104, semitones: -12 });
    expect(notesOf(id, trackId).map((n) => n.pitch).sort((a, b) => a - b)).toEqual([64, 72]);
  });
});
