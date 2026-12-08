import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
function reading(): { files: number; cycles: number; reverseValueDependencies: number; cycleMembers: string[] } {
  const out = execFileSync("node", ["scripts/check_module_boundaries.mjs", "--json"], { encoding: "utf8" });
  return JSON.parse(out);
}
describe("module boundaries", () => {
  it("⭐ holds: the gate itself exits zero", () => {
    const out = execFileSync("node", ["scripts/check_module_boundaries.mjs"], { encoding: "utf8" });
    expect(out).toContain("✅ module boundaries hold");
  });
  it("⭐ names every cycle, so the ceiling cannot hide a new one in a total", () => {
    const current = reading();
    expect({ cycles: current.cycles, named: current.cycleMembers.length }).toEqual({ cycles: 3, named: 3 });
    expect(current.reverseValueDependencies).toBe(0);
  });
  it("⭐ still measures, so an empty scan cannot pass quietly", () => {
    const current = reading();
    expect({ manyFiles: current.files > 300, hasMembers: current.cycleMembers.every((m) => m.includes("/src/")) })
      .toEqual({ manyFiles: true, hasMembers: true });
  });
});
