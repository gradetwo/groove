import { registrySource } from "./helpers/registrySource";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const TOOL = "add_arrangement_track";
const source = registrySource();
const start = source.indexOf('name: "' + TOOL + '"');
const block = source.slice(start, source.indexOf('name: "', start + 10));
const description = /\bdescription:\s*\n?\s*"((?:[^"\\]|\\.)*)"/s.exec(block)![1];
describe(TOOL + "'s description, after two hand splits", () => {
  it("⭐ still says how to name a recorded instrument", () => {
    for (const anchor of [
      "for any other kind.** The kind is called",
      "**Choose the kind by what makes the soun",
      "Pass `instrument:\\\"piano_lead\\\"` (or ano",
      "**`assetId` is accepted on `kind:\\\"sampl",
    ])
      expect({ anchor, present: description.includes(anchor) }).toEqual({ anchor, present: true });
  });
  it("⭐ and no sentence is over one hundred and ninety characters", () => {
    const longest = Math.max(...description.replace(/\*/g, "").split(/(?<=[.!?])\s+/).map((part) => part.length));
    expect({ longest, under: longest < 190 }).toEqual({ longest, under: true });
  });
});
