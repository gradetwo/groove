import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
type Entry = { name: string; file: string; line: number };
type Measure = { productionFiles: number; exports: number; dead: Entry[]; testOnly: Entry[] };
const CAP = { dead: 0, testOnly: 125 };
function measure(): Measure {
  const out = execFileSync("node", ["scripts/check_dead_exports.mjs"], { encoding: "utf8" });
  const line = out.split("\n")[0];
  const m = /production files (\d+) \| exports (\d+) \| dead (\d+) \| testOnly (\d+)/.exec(line);
  if (!m) throw new Error(`could not read the measurement: ${line}`);
  const dead: Entry[] = [];
  for (const l of out.split("\n").slice(1)) {
    const e = /^\s+dead\s+(\S+)\s+(\S+):(\d+)$/.exec(l);
    if (e) dead.push({ name: e[1], file: e[2], line: Number(e[3]) });
  }
  return { productionFiles: Number(m[1]), exports: Number(m[2]), dead, testOnly: new Array(Number(m[4])) };
}
describe("exports nothing refers to", () => {
  it("⭐ stays under the measured budget", () => {
    const m = measure();
    expect({ dead: m.dead.length <= CAP.dead, testOnly: m.testOnly.length <= CAP.testOnly }) .toEqual({ dead: true, testOnly: true });
  }, 60000);
  it("⭐ still measures, so a silent failure cannot pass", () => {
    const m = measure();
    expect({ files: m.productionFiles > 400, exports: m.exports > 1900 }) .toEqual({ files: true, exports: true });
  }, 60000);
});
