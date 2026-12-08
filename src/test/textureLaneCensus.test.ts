import { describe, expect, it } from "vitest";
import { GENRES_MAP } from "../data/genres";
import { patternFromGenre } from "../data/genreMix";
const TEXTURE = /(^|[^a-z])(fx|riser|texture|sweep|noise)([^a-z]|$)/;
const idOf = (genre: unknown) => (genre as { id: string }).id;
describe("which catalogued clips carry a texture lane (A4's content census)", () => {
  it("reports the list, and the count is the number ③b has to work with", () => {
    const genres = Object.values(GENRES_MAP) as unknown[];
    const withLane: string[] = [];
    for (const genre of genres) {
      const pattern = patternFromGenre(genre as never);
      const lane = pattern?.tracks?.find((track) =>
        TEXTURE.test(`${track.track_id ?? ""} ${track.name ?? ""}`.toLowerCase())
      );
      if (lane) withLane.push(`${idOf(genre)}:${lane.track_id}`);
    }
    let withNotes = 0;
    const silent: string[] = [];
    for (const genre of genres) {
      const pattern = patternFromGenre(genre as never);
      const lane = pattern?.tracks?.find((track) =>
        TEXTURE.test(`${track.track_id ?? ""} ${track.name ?? ""}`.toLowerCase())
      );
      if (!lane) continue;
      const hits = (lane.steps ?? []).reduce((sum: number, value: number) => sum + (value > 0 ? 1 : 0), 0);
      if (hits > 0) withNotes += 1;
      else silent.push(idOf(genre));
    }
    console.log(`texture lanes: ${withLane.length}/${genres.length} clips — ${withLane.join(", ") || "(none)"}`);
    console.log(`with material: ${withNotes}/${withLane.length} — silent: ${silent.length} (${silent.slice(0, 6).join(", ")}…)`);
    expect(genres.length).toBeGreaterThan(100);
  });
});
