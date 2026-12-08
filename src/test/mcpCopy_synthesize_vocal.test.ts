import { registrySource } from "./helpers/registrySource";
import { describe, expect, it } from "vitest";
const TOOL = "synthesize_vocal";
const source = registrySource();
const start = source.indexOf('name: "' + TOOL + '"');
const block = source.slice(start, source.indexOf('name: "', start + 10));
const description = /\bdescription:\s*\n?\s*"((?:[^"\\]|\\.)*)"/s.exec(block)![1];
describe(TOOL + "'s description, now that it voices a lane", () => {
  it("⭐ names the patches a caller may choose, so the voices are discoverable from the tool itself", () => {
    for (const id of ["vocalah", "vocaloh", "vocalee", "vocaloo", "vocalhum"]) {
      expect({ id, named: description.includes(id) }).toEqual({ id, named: true });
    }
  });
  it("⭐ keeps the half that says it does not sing, which is the claim a later edit would tidy away", () => {
    expect({ sings: /does not synthesi[sz]e singing/i.test(description) }).toEqual({ sings: true });
    expect({ points: description.includes("set_arrangement_vocal_melody") }).toEqual({ points: true });
  });
  it("⭐ no longer claims to be reserved or unimplemented, which is what it was", () => {
    expect({ reserved: /reserved/i.test(description) }).toEqual({ reserved: false });
    expect({ notImplemented: /not implemented/i.test(description) }).toEqual({ notImplemented: false });
  });
  it("⭐ and no sentence is over two hundred characters, so the copy stays readable", () => {
    const longest = Math.max(...description.split(/(?<=[.!?])\s+/).map((part) => part.length));
    expect({ under: longest < 200 }).toEqual({ under: true });
  });
});
