import { describe, expect, it } from "vitest";
import { ALL_GENRES } from "../data/genres";
import { patternFromGenre } from "../data/genreMix";
import { projectSongToV2, v1TrackKeys } from "../data/arrangementProjection";
const songFor = (genre: (typeof ALL_GENRES)[number]) => {
  const clip = patternFromGenre(genre);
  return { id: `probe-${genre.id}`, clips: { A: clip } };
};
describe("projecting real songs into the v2 arrangement", () => {
  it("keeps every v1 lane, for every genre the app ships", () => {
    let genresChecked = 0;
    let lanesChecked = 0;
    for (const genre of ALL_GENRES) {
      const song = songFor(genre);
      const arrangement = projectSongToV2(song);
      const expected = v1TrackKeys(song);
      expect(arrangement.tracks.map((track) => track.id).sort(), `genre ${genre.id}`).toEqual([...expected].sort());
      genresChecked += 1;
      lanesChecked += expected.length;
    }
    expect(genresChecked).toBeGreaterThan(0);
    expect(lanesChecked).toBeGreaterThan(0);
  });
  it("maps the ninth kind to a sampler track, which is the one the owner wants to hear", () => {
    const song = { id: "s", clips: { A: { tracks: [{ track_id: "audio", name: "Lane", sample: { assetId: "virtuosity-drums-basic" } }] } } } as never;
    const [track] = projectSongToV2(song).tracks;
    expect(track!.kind).toBe("sampler");
    expect(track!.sample).toEqual({ assetId: "virtuosity-drums-basic" });
    expect(track!.fromTrackId).toBe("audio");
  });
  it("keeps two lanes of one kind apart, because that is what laneId exists for", () => {
    const song = { id: "s", clips: { A: { tracks: [{ track_id: "lead", name: "Lead A", laneId: "a" }, { track_id: "lead", name: "Lead B", laneId: "b" }] } } } as never;
    const tracks = projectSongToV2(song).tracks;
    expect(tracks).toHaveLength(2);
    expect(tracks.map((track) => track.name).sort()).toEqual(["Lead A", "Lead B"]);
  });
});
