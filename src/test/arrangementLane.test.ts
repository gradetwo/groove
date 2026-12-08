import { describe, expect, it } from "vitest";
import { deriveArrangementRegions, deriveNoteMiniatures, miniaturesFor, type NoteMiniature } from "../data/arrangementLanes";
import type { ArrangementV2, NoteEvent } from "../types/arrangementV2";
const note = (pitch: number, startBeats: number, lengthBeats = 0.5, velocity = 100): NoteEvent => ({ pitch, startBeats, lengthBeats, velocity });
const arrangement = (overrides: Partial<ArrangementV2> = {}): ArrangementV2 => ({
  songId: "s",
  tracks: [{ id: "bass", kind: "synth", name: "Bass" }, { id: "keys", kind: "sampler", name: "Keys" }],
  notesByTrack: { bass: [note(40, 0), note(45, 2)], keys: [note(60, 1)] },
  bars: 4,
  sourceSlots: ["A"],
  ...overrides,
});
describe("one region per track, over the arrangement's own bars", () => {
  it("spans the whole declared length, for every track", () => {
    const regions = deriveArrangementRegions(arrangement());
    expect(regions.map((region) => region.trackId)).toEqual(["bass", "keys"]);
    for (const region of regions) {
      expect(region.startBar).toBe(0);
      expect(region.endBar).toBe(4);
      expect(region.startBeats).toBe(0);
      expect(region.endBeats).toBe(16);
    }
  });
  it("falls back to the default length when the arrangement does not declare one", () => {
    const regions = deriveArrangementRegions(arrangement({ bars: undefined }));
    expect(regions[0]!.endBar).toBe(8);
  });
  it("gives a track with nothing on it a region with no notes, rather than no region", () => {
    const regions = deriveArrangementRegions(arrangement({ notesByTrack: { bass: [note(40, 0)] } }));
    expect(regions).toHaveLength(2);
    expect(regions[1]!.notes).toEqual([]);
  });
});
describe("the miniature's coordinates", () => {
  it("places x at the note's beat and width at its length, both as fractions of the region", () => {
    const [bass] = deriveArrangementRegions(arrangement());
    const [first, second] = bass!.miniatures;
    expect(first!.x).toBe(0);
    expect(second!.x).toBeCloseTo(2 / 16, 10);
    expect(first!.width).toBeCloseTo(0.5 / 16, 10);
  });
  it("normalises the pitch to the track's own range, with the highest note at the top", () => {
    const [bass] = deriveArrangementRegions(arrangement());
    const [low, high] = bass!.miniatures;
    expect(low!.y).toBe(1);
    expect(high!.y).toBe(0);
  });
  it("puts a track whose notes are all one pitch in the middle, not at an edge", () => {
    const [region] = deriveArrangementRegions(arrangement({ notesByTrack: { bass: [note(40, 0), note(40, 4)] } }));
    expect(region!.miniatures.map((miniature) => miniature.y)).toEqual([0.5, 0.5]);
  });
  it("carries the velocity through as the alpha the lane draws with", () => {
    const [region] = deriveArrangementRegions(arrangement({ notesByTrack: { bass: [note(40, 0, 0.5, 127), note(41, 1, 0.5, 1)] } }));
    expect(region!.miniatures[0]!.alpha).toBeCloseTo(1, 10);
    expect(region!.miniatures[1]!.alpha).toBeGreaterThan(0);
    expect(region!.miniatures[1]!.alpha).toBeLessThan(0.2);
  });
  it("keeps a note that starts before the region and one that runs past its end inside it", () => {
    const miniatures = deriveNoteMiniatures([note(40, -1, 2), note(41, 15.75, 4)], 0, 16);
    expect(miniatures[0]!.x).toBe(0);
    expect(miniatures[0]!.width).toBeCloseTo(1 / 16, 10);
    expect(miniatures[1]!.x).toBeCloseTo(15.75 / 16, 10);
    expect(miniatures[1]!.x + miniatures[1]!.width).toBeCloseTo(1, 10);
  });
  it("draws nothing at all for a region with no length", () => {
    expect(deriveNoteMiniatures([note(40, 0)], 4, 4)).toEqual([]);
  });
  it("sorts nothing and reorders nothing — the notes are drawn where the model put them", () => {
    const notes = [note(45, 8), note(40, 0)];
    const miniatures: NoteMiniature[] = deriveNoteMiniatures(notes, 0, 16);
    expect(miniatures.map((miniature) => miniature.pitch)).toEqual([45, 40]);
  });
});
describe("reading one track's miniatures", () => {
  it("answers with the region the track id names", () => {
    expect(miniaturesFor(arrangement(), "bass")).toHaveLength(2);
    expect(miniaturesFor(arrangement(), "keys")).toHaveLength(1);
  });
  it("answers with nothing for a track that is not there, rather than throwing", () => {
    expect(miniaturesFor(arrangement(), "gone")).toEqual([]);
  });
});
