import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
type Measure = { blocks: number; sameFile: number; crossFile: number; longest: number; atLeast24: number; top: string[]; };
const CAP: Measure = { blocks: 37, sameFile: 20, crossFile: 17, longest: 19, atLeast24: 0, top: [] };
function measure(): Measure {
  const out = execFileSync("node", ["scripts/check_duplication.mjs"], { encoding: "utf8" });
  return JSON.parse(out.slice(0, out.lastIndexOf("}") + 1)) as Measure;
}
describe("duplicated logic blocks", () => {
  it("⭐ stays at or under the measured budget, in every bucket", () => {
    const m = measure();
    expect({
      blocks: m.blocks <= CAP.blocks,
      sameFile: m.sameFile <= CAP.sameFile,
      crossFile: m.crossFile <= CAP.crossFile,
      longest: m.longest <= CAP.longest,
      atLeast24: m.atLeast24 <= CAP.atLeast24,
    }).toEqual({ blocks: true, sameFile: true, crossFile: true, longest: true, atLeast24: true });
  }, 60000);
  it("⭐ still finds the blocks at all, so a silent measurement failure cannot pass", () => {
    const m = measure();
    expect({ found: m.blocks > 0, top: m.top.length > 0 }).toEqual({ found: true, top: true });
  }, 60000);
});
