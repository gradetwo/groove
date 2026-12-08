import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const ROOT = path.resolve(__dirname, "..", "..");
const run = (script: string, args: string[]) => {
  try {
    const stdout = execFileSync("node", [script, ...args], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    return { code: 0, stdout, stderr: "" };
  } catch (error) {
    const failure = error as { status?: number; stdout?: string; stderr?: string };
    return { code: failure.status ?? 1, stdout: failure.stdout ?? "", stderr: failure.stderr ?? "" };
  }
};
const TABLE = `export const GENRE_MIX = {
  "category-first": { category: "Electronic", loudnessTrimDb: 0 },
  "humanise-first": { humanise: 0.2, category: "Hip Hop", loudnessTrimDb: 0 },
  "duck-first": { duck: { duckDb: 4, releaseMs: 200 }, category: "Latin/World", loudnessTrimDb: 0 },
};
`;
const REPORT = JSON.stringify({ subset: false, trimRangeDb: { min: -9, max: 9 }, genres: { "category-first": { trimDb: 1.5 }, "humanise-first": { trimDb: -2.5 }, "duck-first": { trimDb: 3 } } });
const fixture = (): { dir: string; mix: string; report: string } => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "groove-trims-"));
  const mix = path.join(dir, "genreMix.ts");
  const report = path.join(dir, "report.json");
  fs.writeFileSync(mix, TABLE);
  fs.writeFileSync(report, REPORT);
  return { dir, mix, report };
};
describe("the trim scripts read every genre, whatever order its fields are in", () => {
  it("rewrites all three shapes, and leaves their other fields alone", () => {
    const { mix, report } = fixture();
    const result = run("scripts/apply_loudness_trims.mjs", [`--mix=${mix}`, `--report=${report}`]);
    expect(result.stderr).toBe("");
    expect(result.code).toBe(0);
    const written = fs.readFileSync(mix, "utf8");
    expect(written).toContain('"category-first": { category: "Electronic", loudnessTrimDb: 1.5 }');
    expect(written).toContain('"humanise-first": { humanise: 0.2, category: "Hip Hop", loudnessTrimDb: -2.5 }');
    expect(written).toContain('"duck-first": { duck: { duckDb: 4, releaseMs: 200 }, category: "Latin/World", loudnessTrimDb: 3 }');
  });
  it("is idempotent, and `--check` agrees afterwards", () => {
    const { mix, report } = fixture();
    run("scripts/apply_loudness_trims.mjs", [`--mix=${mix}`, `--report=${report}`]);
    const first = fs.readFileSync(mix, "utf8");
    const again = run("scripts/apply_loudness_trims.mjs", [`--mix=${mix}`, `--report=${report}`]);
    expect(again.code).toBe(0);
    expect(fs.readFileSync(mix, "utf8")).toBe(first);
    const checked = run("scripts/apply_loudness_trims.mjs", ["--check", `--mix=${mix}`, `--report=${report}`]);
    expect(checked.code).toBe(0);
    expect(checked.stdout).toContain("3 trims match");
  });
  it("refuses a report whose genre the table does not have, and says which", () => {
    const { mix, report } = fixture();
    fs.writeFileSync(report, JSON.stringify({ ...JSON.parse(REPORT), genres: { ...JSON.parse(REPORT).genres, ghost: { trimDb: 1 } } }));
    const checked = run("scripts/apply_loudness_trims.mjs", ["--check", `--mix=${mix}`, `--report=${report}`]);
    expect(checked.code).toBe(1);
    expect(checked.stderr).toContain("1 report genre(s) missing from the table");
  });
  it("the loudness gate sees all 159 committed trims", () => {
    const result = run("scripts/check_loudness_spread.mjs", []);
    expect(result.stdout + result.stderr).toContain("all 159 trims match the report");
  });
  it("the gate fails when a `humanise:`-first line drifts, so those lines are really read", () => {
    const real = fs.readFileSync(path.join(ROOT, "src/data/genreMix.ts"), "utf8");
    const drifted = real.replace(
      /(\n\s{2}"ambient": \{ humanise: [^}]*?loudnessTrimDb: )(-?[\d.]+)/,
      (_match, prefix) => `${prefix}4.5`
    );
    expect(drifted, "the fixture must actually have changed a trim").not.toBe(real);
    const { mix } = fixture();
    fs.writeFileSync(mix, drifted);
    const result = run("scripts/check_loudness_spread.mjs", [`--mix=${mix}`]);
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain("ambient");
  });
});
