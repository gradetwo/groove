import { describe, expect, it } from "vitest";
import { examplesFor, hasExamples, listExamples, EXAMPLE_GENRES } from "../../mcp/examples";
import { allGenreIds } from "../../mcp/library";
import { validatePattern } from "../../mcp/pattern";
import { TOOLS } from "../../mcp/registry";
describe("the example library", () => {
  it("says which genres have examples, and only those", () => {
    expect(EXAMPLE_GENRES.length).toBeGreaterThan(0);
    for (const genreId of EXAMPLE_GENRES) expect(hasExamples(genreId)).toBe(true);
    expect(hasExamples("no-such-genre")).toBe(false);
    expect(examplesFor("no-such-genre")).toEqual([]);
  });
  it("gives each example a recipe, a title and a pattern that validates", () => {
    for (const genreId of EXAMPLE_GENRES) {
      const examples = examplesFor(genreId);
      expect(examples.length).toBeGreaterThanOrEqual(2);
      for (const example of examples) {
        expect(example.recipe.length).toBeGreaterThan(0);
        expect(example.title.en.length).toBeGreaterThan(0);
        expect(example.notes.length).toBeGreaterThan(0);
        const validation = validatePattern(example.pattern as never);
        expect(validation.ok, `${example.id}: ${JSON.stringify(validation.problems)}`).toBe(true);
      }
    }
  });
  it("makes the second example genuinely different, so a few-shot prompt shows a change rather than a copy", () => {
    for (const genreId of EXAMPLE_GENRES) {
      const [base, variation] = examplesFor(genreId);
      expect(JSON.stringify(base.pattern)).not.toBe(JSON.stringify(variation.pattern));
    }
  });
});
describe("the example list and get_example agree", () => {
  type Reply = Record<string, unknown>;
  const call = (name: string, args: Record<string, unknown>): Reply => {
    const tool = TOOLS.find((candidate) => candidate.name === name);
    if (!tool) throw new Error(`no tool named ${name}`);
    return tool.handler(args as never) as unknown as Reply;
  };
  it(
    "lists exactly what get_example can serve, and every listed id fetches that same example",
    () => {
      const served = new Map<string, { genreId: string; index: number }>();
      for (const genreId of allGenreIds()) {
        const reply = call("get_example", { genreId });
        expect(Array.isArray(reply.examples), genreId).toBe(true);
        (reply.examples as Array<{ id: string }>).forEach((row, index) => served.set(row.id, { genreId, index }));
      }
      expect(served.size).toBeGreaterThan(0);
      const listed = new Map<string, { genreId: string; index: number }>();
      let offset = 0;
      for (;;) {
        const page = call("list_examples", { limit: 200, offset }) as { total: number; returned: number; examples: Array<{ id: string; genreId: string; index: number }>; };
        expect(page.returned).toBe(page.examples.length);
        for (const row of page.examples) {
          expect(served.get(row.id), `listed ${row.id} is not served by get_example`).toEqual({ genreId: row.genreId, index: row.index });
          listed.set(row.id, { genreId: row.genreId, index: row.index });
        }
        offset += page.returned;
        if (offset >= page.total) break;
        expect(page.returned).toBeGreaterThan(0);
      }
      expect([...listed.keys()].sort()).toEqual([...served.keys()].sort());
      for (const [id, location] of served) expect(listed.get(id), id).toEqual(location);
    },
    120_000
  );
  it("filters by genre and pages without losing or repeating a row", () => {
    const filtered = listExamples({ genreId: "chicago-house" });
    expect(filtered.total).toBe(2);
    expect(filtered.genres).toEqual(["chicago-house"]);
    expect(filtered.examples.every((example) => example.genreId === "chicago-house")).toBe(true);
    const first = listExamples({ limit: 3 });
    const second = listExamples({ limit: 3, offset: 3 });
    expect(first.total).toBeGreaterThan(first.examples.length);
    expect(second.offset).toBe(3);
    expect(first.examples.map((example) => example.id)).not.toEqual(second.examples.map((example) => example.id));
    expect(listExamples({ genreId: "no-such-genre" }).total).toBe(0);
  });
});
