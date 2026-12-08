import { describe, expect, it } from "vitest";
import { createArrangementFromTemplate, addTrackNotes } from "../data/arrangementEdits";
import { compileArrangementToPattern, compileArrangementToSongInput } from "../data/arrangementCompile";
import { createSong } from "../types/song";
import { flattenSong } from "../data/songFlatten";
import type { ArrangementV2 } from "../types/arrangementV2";
const seeded = (): ArrangementV2 => {
  let arrangement = createArrangementFromTemplate("blank", "parity-probe");
  const trackId = arrangement.tracks[0]!.id;
  arrangement = addTrackNotes(arrangement, trackId, [
    { pitch: 36, startBeats: 0, lengthBeats: 0.25, velocity: 100 },
    { pitch: 38, startBeats: 1, lengthBeats: 0.25, velocity: 90 },
    { pitch: 42, startBeats: 2, lengthBeats: 0.25, velocity: 80 },
  ]);
  return arrangement;
};
describe("the v1 flattening route and the v2 compile describe the same music", () => {
  it("⭐ agree on the playable length", () => {
    const arrangement = seeded();
    const notes = arrangement.notesByTrack ?? {};
    const direct = compileArrangementToPattern(arrangement, notes);
    const songInput = compileArrangementToSongInput(arrangement, notes);
    const clip = { genre_id: "custom", bpm: songInput.bpm, scale: "chromatic", resolution: "1/16" as const, tracks: songInput.clips.A.tracks };
    const viaSong = flattenSong(createSong({ id: arrangement.songId, genreId: "custom", bpm: songInput.bpm, clip }));
    expect(direct.totalSteps).toBeGreaterThan(0);
    expect(viaSong.totalSteps).toBeGreaterThan(0);
    expect(direct.totalSteps).toBe(viaSong.totalSteps);
  });
});
