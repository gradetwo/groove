import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const registry = readFileSync("mcp/registryAnalysis.ts", "utf8");
describe("analyze_audio", () => {
  it("⭐ warns that dense material reports many discontinuities", () => {
    const start = registry.indexOf('name: "analyze_audio"');
    expect(start, "analyze_audio is gone").toBeGreaterThan(-1);
    const block = registry.slice(start, registry.indexOf("readOnly:", start));
    expect({ warns: /dense material/i.test(block) }).toEqual({ warns: true });
  });
});
