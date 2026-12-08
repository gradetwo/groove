import { describe, expect, it } from "vitest";
import { DEFAULT_BARS, createArrangement, setArrangementBars, setArrangementTempo, addTrack } from "../data/arrangementEdits";
import { compileArrangementToSongInput } from "../data/arrangementCompile";
import { totalSeconds } from "../data/tempoMap";
const note = (pitch: number, startBeats: number) => ({ pitch, startBeats, lengthBeats: 0.25, velocity: 100 });
const withSampler = (bars: number) => {
  const added = addTrack(createArrangement("song"), "sampler", "Drums");
  const id = added.tracks[0]!.id;
  return { arrangement: setArrangementBars(added, bars), id };
};
describe("the arrangement reaches the engine with its own length and tempo", () => {
  it("hands the engine the arrangement's length, which one bar used to swallow", () => {
    const { arrangement, id } = withSampler(4);
    const song = compileArrangementToSongInput(arrangement, { [id]: [note(36, 0), note(36, 8)] });
    expect(song.sections[0]!.bars).toBe(4);
    expect(song.clips.A.tracks[0]!.steps).toHaveLength(64);
    expect((song.clips.A.tracks[0]!.steps ?? [])[32]).not.toBe(0);
  });
  it("says how long the arrangement is rather than one bar", () => {
    const { arrangement } = withSampler(6);
    const song = compileArrangementToSongInput(arrangement, {});
    expect(song.sections[0]!.bars).toBe(6);
    expect(DEFAULT_BARS).toBe(8);
  });
  it("carries the arrangement's tempo instead of the hardcoded 120", () => {
    const { arrangement } = withSampler(2);
    expect(compileArrangementToSongInput(arrangement, {}).bpm).toBe(120);
    const faster = setArrangementTempo(arrangement, 140);
    expect(compileArrangementToSongInput(faster, {}).bpm).toBe(140);
    const noTempo = { ...arrangement } as Record<string, unknown>;
    delete noTempo.bpm;
    expect(compileArrangementToSongInput(noTempo as never, {}).bpm).toBe(120);
  });
  it("clamps a tempo rather than refusing one, and rounds it", () => {
    const arrangement = createArrangement("song");
    expect(setArrangementTempo(arrangement, 0).bpm).toBe(20);
    expect(setArrangementTempo(arrangement, 9999).bpm).toBe(300);
    expect(setArrangementTempo(arrangement, 133.6).bpm).toBe(134);
    expect(setArrangementTempo(arrangement, Number.NaN).bpm).toBe(120);
  });
});
describe("the arrangement's tempo map reaches the engine", () => {
  it("carries the map, and two bars at 60 bpm take twice as long as two at 120", () => {
    const { arrangement, id } = withSampler(4);
    const notes = { [id]: [note(36, 0)] };
    const flat = compileArrangementToSongInput(arrangement, notes);
    const mapped = compileArrangementToSongInput({ ...arrangement, tempoTrack: [{ atBar: 0, bpm: 120 }, { atBar: 2, bpm: 60 }] }, notes);
    expect(mapped.tempoTrack).toEqual([{ atBar: 0, bpm: 120 }, { atBar: 2, bpm: 60 }]);
    const slowHalf = totalSeconds({ bpm: mapped.bpm, tempoTrack: mapped.tempoTrack }, 4);
    const allFlat = totalSeconds({ bpm: mapped.bpm }, 4);
    expect(slowHalf).toBeCloseTo(12, 1);
    expect(allFlat).toBeCloseTo(8, 1);
    expect(slowHalf).toBeGreaterThan(allFlat);
    expect(flat.tempoTrack).toBeUndefined();
  });
});
describe("the step grid follows the arrangement's time signature", () => {
  it("gives a 3/4 arrangement twelve steps a bar, and leaves 4/4 alone", () => {
    const { arrangement, id } = withSampler(2);
    const notes = { [id]: [note(36, 0)] };
    const common = compileArrangementToSongInput(arrangement, notes);
    expect(common.clips.A.tracks[0]!.steps, "two bars of an unstated signature").toHaveLength(32);
    const waltz = compileArrangementToSongInput({ ...arrangement, timeSignature: "3/4" }, notes);
    expect(waltz.clips.A.tracks[0]!.steps, "two bars of 3/4").toHaveLength(24);
    const compound = compileArrangementToSongInput({ ...arrangement, timeSignature: "6/8" }, notes);
    expect(compound.clips.A.tracks[0]!.steps, "two bars of 6/8").toHaveLength(24);
  });
});
