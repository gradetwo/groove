import { describe, it, expect } from "vitest";
import { filterTimelineStories } from "../utils/timelineFilter";
const CATALOGUE: Record<string, { id: string; name: string; category: string }> = {
  "chicago-house": { id: "chicago-house", name: "Chicago House", category: "House" },
  "deep-house": { id: "deep-house", name: "Deep House", category: "House" },
  "detroit-techno": { id: "detroit-techno", name: "Detroit Techno", category: "Techno" },
  bebop: { id: "bebop", name: "Bebop", category: "Jazz" },
};
const STORIES = [{ id: "warehouse", genre_ids: ["chicago-house", "deep-house", "detroit-techno"] }, { id: "jazz-club", genre_ids: ["bebop"] }];
const keeps = (id: string) => Boolean(CATALOGUE[id]);
const nameKeeps = (needle: string) => (id: string) => (CATALOGUE[id]?.name || "").toLowerCase().includes(needle);
describe("the home timeline under a search", () => {
  it("⭐ keeps only the matching genres, and drops a story that has none left", () => {
    const nodes = filterTimelineStories(STORIES, nameKeeps("house"));
    expect(nodes.map((n) => n.story.id)).toEqual(["warehouse"]);
    expect(nodes[0]!.genreIds.sort()).toEqual(["chicago-house", "deep-house"]);
  });
  it("⭐ an empty result is empty, not the whole catalogue", () => {
    expect(filterTimelineStories(STORIES, nameKeeps("polka"))).toEqual([]);
  });
  it("⭐ no query means the whole timeline, and the category chip still applies", () => {
    expect(filterTimelineStories(STORIES, keeps)).toHaveLength(2);
    const jazz = filterTimelineStories(STORIES, (id) => keeps(id) && CATALOGUE[id]!.category === "Jazz");
    expect(jazz.map((n) => n.story.id)).toEqual(["jazz-club"]);
  });
});
