import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const registry = readFileSync("mcp/registryAnalysis.ts", "utf8");
describe("the analysis tools", () => {
  it("⭐ says out loud that spectral_balance and analyze_audio are one analysis", () => {
    const start = registry.indexOf('name: "spectral_balance"');
    expect(start, "spectral_balance is gone").toBeGreaterThan(-1);
    const block = registry.slice(start, registry.indexOf("readOnly: true", start));
    expect({ overlaps: /analyze_audio/.test(block) }).toEqual({ overlaps: true });
  });
});
