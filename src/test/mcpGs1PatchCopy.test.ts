import { registrySource } from "./helpers/registrySource";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const source = registrySource();
const start = source.indexOf('name: "apply_gs1_patch"');
const block = source.slice(start, source.indexOf('name: "', start + 10));
const description = /\bdescription:\s*\n?\s*"((?:[^"\\]|\\.)*)"/s.exec(block)![1];
describe("apply_gs1_patch's description", () => {
  it("⭐ still carries the sentences the split kept", () => {
    for (const anchor of [
      "Overrides the instrument table for that ",
      "Values are the engine's own. The engine ",
      "Set or clear one lane's own GS-1 sound, ",
      "And write **individual parameters and mo",
    ])
      expect({ anchor, present: description.includes(anchor) }).toEqual({ anchor, present: true });
  });
  it("⭐ and no sentence is over three hundred characters", () => {
    const longest = Math.max(...description.split(/(?<=[.!?])\s+/).map((part) => part.length));
    expect({ longest, under: longest < 300 }).toEqual({ longest, under: true });
  });
});
