import { describe, expect, it, vi } from "vitest";
vi.mock("../../mcp/melody", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../mcp/melody")>();
  return { ...actual, generateMelody: vi.fn(actual.generateMelody) };
});
import { listExamples } from "../../mcp/examples";
import { allGenreIds } from "../../mcp/library";
import * as melody from "../../mcp/melody";
describe("the worked-example cache", () => {
  it("builds each genre's examples once, not once per list_examples call", () => {
    const producer = vi.mocked(melody.generateMelody);
    const genreCount = allGenreIds().length;
    expect(genreCount).toBeGreaterThan(100);
    listExamples({ limit: 500 });
    const afterFirst = producer.mock.calls.length;
    listExamples({ limit: 500 });
    const afterSecond = producer.mock.calls.length;
    expect(afterFirst).toBe(genreCount);
    expect(afterSecond).toBe(afterFirst);
  });
  it("keys the cache on the cleaned genre id, so aliased spellings share one build", () => {
    const producer = vi.mocked(melody.generateMelody);
    listExamples({ genreId: "Chicago House" });
    const afterAlias = producer.mock.calls.length;
    listExamples({ genreId: "chicago-house" });
    expect(producer.mock.calls.length).toBe(afterAlias);
    expect(listExamples({ genreId: "Chicago House" }).genres).toEqual(["chicago-house"]);
  });
});
