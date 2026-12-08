import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const registry = readFileSync("mcp/registryArrangement.ts", "utf8");
const start = registry.indexOf('name: "validate_arrangement"');
const block = start < 0 ? "" : registry.slice(start, registry.indexOf("\n  },", start));
describe("validate_arrangement", () => {
  it("⭐ is declared, and is read only", () => {
    expect({ present: start > -1 }).toEqual({ present: true });
    expect({ readOnly: /readOnly: true/.test(block) }).toEqual({ readOnly: true });
  });
  it("⭐ returns its own report and claims no audio", () => {
    expect({ own: /\.\.\.report/.test(block) }).toEqual({ own: true });
    expect({ noAudio: !/truePeakDb|integratedLufs|bytes:/.test(block) }).toEqual({ noAudio: true });
  });
  it("⭐ says that a cold cache still pays for the fetch", () => {
    expect({ caveat: /cold one still pays for the fetch/i.test(block) }).toEqual({ caveat: true });
  });
  it("answers what a render will cost, from the constants the project measured", () => {
    const source = readFileSync("mcp/registryArrangement.ts", "utf8");
    expect(source).toContain("renderEstimate: estimateRenderCost(");
    expect(source).toContain('from "./render/estimate"');
  });
});
