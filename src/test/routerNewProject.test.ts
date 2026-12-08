import { describe, expect, it } from "vitest";
import { parseUrlToRoute } from "../app/router";
describe("the new-project route", () => {
  it("parses /new to a project route with no genre at all", () => {
    const route = parseUrlToRoute("/new", "", "");
    expect(route.newProject).toBe(true);
    expect(route.genreId).toBeUndefined();
  });
  it("does not hand it a genre even when one is in the query", () => {
    const route = parseUrlToRoute("/new", "?genre=chicago-house", "");
    expect(route.newProject).toBe(true);
    expect(route.genreId).toBeUndefined();
  });
  it("still gives every other route its genre behaviour, so this is one route and not a new regime", () => {
    expect(parseUrlToRoute("/studio", "?genre=techno", "").genreId).toBe("techno");
    expect(parseUrlToRoute("/", "", "").newProject).toBeUndefined();
  });
});
