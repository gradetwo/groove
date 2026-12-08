import { describe, expect, it } from "vitest";
import { DEFAULT_SAMPLER_ASSET, defaultContentFor } from "../data/defaultContent";
import { notesFromSteps } from "../data/noteEvents";
import { compileArrangementToLanes } from "../data/arrangementCompile";
import { createArrangement, addTrack, starterNotesFor } from "../data/arrangementEdits";
import { collapsedNoteColumns } from "../data/noteEvents";
import { DRUM_ROLE_NOTES, DRUM_ROLE_IDS } from "../audio/drumRoles";
import { percussionPlanNotices } from "../components/arrangement/percussionStaff";
describe("default content for a new track", () => {
  it("gives a sounding kind a pattern, and the sampler an asset as well", () => {
    const kit = defaultContentFor("drumkit");
    expect(kit.steps.some((step) => step === 1)).toBe(true);
    expect(defaultContentFor("sampler").sample).toEqual({ assetId: DEFAULT_SAMPLER_ASSET });
    expect(defaultContentFor("synth").sample).toBeUndefined();
  });
  it("gives a folder and an effect rack nothing, because neither sounds", () => {
    expect(defaultContentFor("folder").steps.every((step) => step === 0)).toBe(true);
    expect(defaultContentFor("folder").sample).toBeUndefined();
    expect(defaultContentFor("fx").sample).toBeUndefined();
  });
  it("compiles a default sampler track into a lane that still names its asset", () => {
    const lanes = compileArrangementToLanes({ songId: "s", sourceSlots: [], tracks: [{ id: "t", kind: "sampler", name: "S" }] }, { t: notesFromSteps(defaultContentFor("sampler").steps) });
    expect(lanes[0]!.track.sample).toBeUndefined();
    const withAsset = compileArrangementToLanes({ songId: "s", sourceSlots: [], tracks: [{ id: "t", kind: "sampler", name: "S", sample: { assetId: DEFAULT_SAMPLER_ASSET } }] }, { t: notesFromSteps(defaultContentFor("sampler").steps) });
    expect(withAsset[0]!.track.sample).toEqual({ assetId: DEFAULT_SAMPLER_ASSET });
  });
});
describe("what a new drum track holds", () => {
  it("writes kick, snare and hat on their own GM numbers — three different instruments, not one repeated", () => {
    const notes = starterNotesFor("drumkit");
    const byBeat = notes.map((note) => `${note.startBeats}:${note.pitch}`);
    expect(byBeat).toEqual(["0:36", "0.5:42", "1:38", "1.5:42", "2:36", "2.5:42", "3:38", "3.5:42"]);
    const mapped = new Set(DRUM_ROLE_IDS.map((role) => DRUM_ROLE_NOTES[role]!.note));
    for (const note of notes) expect(mapped, `pitch ${note.pitch} is not a DRUM_ROLE_NOTES note`).toContain(note.pitch);
    expect(new Set(notes.map((note) => note.pitch))).toEqual(new Set([36, 38, 42]));
  });
  it("starts the staff clean: no note falls outside the percussion table", () => {
    expect(percussionPlanNotices(starterNotesFor("drumkit"))).toEqual([]);
  });
  it("gives every creation route the same pattern, because they all read one default", () => {
    const fromCreate = createArrangement("s", "drumkit");
    const created = fromCreate.notesByTrack![fromCreate.tracks[0]!.id]!;
    const added = addTrack({ songId: "s", tracks: [], sourceSlots: [] }, "drumkit", "Drums");
    const appended = added.notesByTrack![added.tracks[added.tracks.length - 1]!.id]!;
    expect(created).toEqual(starterNotesFor("drumkit"));
    expect(appended).toEqual(starterNotesFor("drumkit"));
  });
  it("puts no two instruments on one square, which is what keeps the step grid from dropping a note", () => {
    const starter = starterNotesFor("drumkit");
    expect(collapsedNoteColumns(starter, 16)).toEqual([]);
    const stacked = [...starter, { pitch: 42, startBeats: 0, lengthBeats: 0.25, velocity: 100 }];
    expect(collapsedNoteColumns(stacked, 16)).toHaveLength(1);
  });
});
describe("what a new melodic track holds, which is deliberately unchanged", () => {
  it("keeps a synth's and a sampler's starter content exactly as it was", () => {
    const expected = [0, 1, 2, 3].map((beat) => ({ pitch: 60, startBeats: beat, lengthBeats: 0.25, velocity: 100 }));
    expect(starterNotesFor("synth")).toEqual(expected);
    expect(starterNotesFor("sampler")).toEqual(expected);
    expect(defaultContentFor("synth").pitches).toBeUndefined();
    expect(defaultContentFor("sampler").pitches).toBeUndefined();
  });
});
