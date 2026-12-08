import { describe, expect, it } from "vitest";
import { compileArrangementToSongInput } from "../data/arrangementCompile";
import type { ArrangementV2, NoteEvent } from "../types/arrangementV2";
const BEATS_PER_BAR = 4;
const BARS = 4;
const STEPS_FOR_FOUR_BARS = 64;
const pad = (startBeats: number, lengthBeats: number): NoteEvent => ({ pitch: 48, startBeats, lengthBeats, velocity: 90 });
const arrangementWith = (kinds: Array<{ id: string; kind: string }>, notes: Record<string, NoteEvent[]>): ArrangementV2 =>
  ({
    id: "a",
    name: "pad test",
    bpm: 120,
    bars: BARS,
    timeSignature: "4/4",
    tracks: kinds.map(({ id, kind }) => ({ id, name: id, kind })),
    notesByTrack: notes,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  }) as any;
describe("an arrangement note's length reaching the compiled lanes", () => {
  it("⭐ gives every lane the note's length, not only the sampler lane", () => {
    const long = pad(0, BARS * BEATS_PER_BAR);
    const { clips } = compileArrangementToSongInput(
      arrangementWith([{ id: "samplerTrack", kind: "sampler" }, { id: "synthTrack", kind: "synth" }], { samplerTrack: [long], synthTrack: [long] }),
      { samplerTrack: [long], synthTrack: [long] }
    );
    const lanes = clips.A.tracks;
    expect(lanes).toHaveLength(2);
    expect(lanes[0]!.gate?.[0] ?? 0).toBeGreaterThanOrEqual(STEPS_FOR_FOUR_BARS);
    expect(lanes[1]!.gate?.[0] ?? 0).toBeGreaterThanOrEqual(STEPS_FOR_FOUR_BARS);
  });
  it("does not shorten the note to a bar, which is what the sequencer's own cap would do", () => {
    const long = pad(0, BARS * BEATS_PER_BAR);
    const { clips } = compileArrangementToSongInput(arrangementWith([{ id: "synthTrack", kind: "synth" }], { synthTrack: [long] }), { synthTrack: [long] });
    expect(clips.A.tracks[0]!.gate?.[0] ?? 0).toBe(STEPS_FOR_FOUR_BARS);
  });
  it("still places a short note where it belongs, so the change is not a blunt one", () => {
    const short = pad(4, 1);
    const { clips } = compileArrangementToSongInput(arrangementWith([{ id: "synthTrack", kind: "synth" }], { synthTrack: [short] }), { synthTrack: [short] });
    const gate = clips.A.tracks[0]!.gate ?? [];
    expect(gate[0]).toBe(0);
    expect(gate[4]).toBe(0);
    expect(gate[16]).toBe(4);
  });
});
