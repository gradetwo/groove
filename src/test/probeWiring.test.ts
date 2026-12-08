import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const root = join(__dirname, "..", "..");
const probeSource = readFileSync(join(root, "scripts/probe_arrangement_audio.mjs"), "utf8");
const probeCode = probeSource.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
function evaluateCall(source: string) {
  const open = source.indexOf("page.evaluate(async ({");
  expect(open, "the page.evaluate call moved; this criterion is looking in the wrong place").toBeGreaterThan(0);
  const destructured = source.slice(open + "page.evaluate(async ({".length).split("}")[0]!;
  const names = destructured .split(",")
    .map((part) => part.split(":")[0]!.trim())
    .filter(Boolean);
  const tail = source.slice(open);
  const passedMatch = tail.match(/\n {2}\}, \{([^}]*)\}\);/);
  expect(passedMatch, "the page.evaluate call tail moved").not.toBeNull();
  const passedBlock = passedMatch![1]!;
  const passed = passedBlock .split(",")
    .map((part) => part.split(":")[0]!.trim())
    .filter(Boolean);
  return { names, passed };
}
describe("the arrangement probe threads its flags through", () => {
  it("hands the page every name the page destructures", () => {
    const { names, passed } = evaluateCall(probeSource);
    const missing = names.filter((name) => !passed.includes(name));
    expect(missing, `the page destructures ${missing.join(", ")} but the call passes only ${passed.join(", ")}`).toEqual([]);
  });
  it("passes the two flags the lane-curve caller depends on", () => {
    const { passed } = evaluateCall(probeSource);
    expect(passed).toContain("only");
    expect(passed).toContain("laneCount");
  });
  it("returns a lane-only run before it reads the full summary", () => {
    const early = probeCode.indexOf('measured.only === "lane"');
    const full = probeCode.indexOf("measured.fillBars");
    expect(early, "the lane-only early path is gone").toBeGreaterThan(0);
    expect(full, "the full-summary path moved; check this criterion still means something").toBeGreaterThan(0);
    expect(early, "the early path must come before the full summary is read").toBeLessThan(full);
  });
});
describe("the lane curve survives a browser that dies after the render", () => {
  const outerSource = readFileSync(join(root, "scripts/measure_lane_curve.mjs"), "utf8");
  it("announces each point from the page, because the summary is what gets lost", () => {
    expect(probeCode).toContain("LANE_CURVE");
    expect(outerSource, "the caller stopped reading the announcements, so a dead browser loses the curve again").toContain("LANE_CURVE");
  });
  it("writes the marker the caller parses, character for character", () => {
    const producer = /console\.log\(`([A-Z_]+) \$\{JSON\.stringify\(point\)\}`\)/.exec(probeSource);
    expect(producer, "the probe no longer announces a point in the shape the caller expects").not.toBeNull();
    const consumer = /match\(\/([A-Z_]+) \(\\n?\{\.\*\\\}\)/.exec(outerSource) ?? /match\(\/([A-Z_]+) /.exec(outerSource);
    expect(consumer, "the caller no longer parses the announcement").not.toBeNull();
    expect(consumer![1]).toBe(producer![1]);
  });
  it("still reads the summary as a fallback", () => {
    expect(outerSource).toContain("renderLaneCurve?.points?.[0]");
  });
});
