import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
const root = path.resolve(__dirname, "..", "..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");
describe("P0.2 · the groove gate measures the pattern the user hears", () => {
  const analyser = read("scripts/analyze_export_audio.mjs");
  it("renders the genre-entry pattern, not the authored skeleton", () => {
    expect(analyser).toMatch(/const pattern = mixModule\.patternFromGenre\(genre\)/);
    expect(analyser).not.toMatch(/renderPatternOffline\(\s*genre\.sequencer_pattern/);
    expect(analyser).not.toMatch(/const pattern = genre\.sequencer_pattern/);
  });
  it("resolves the mix the render used instead of a helper that does not exist", () => {
    expect(analyser).not.toMatch(/getGenreMix/);
    expect(analyser).toMatch(/mixModule\.resolveGenreMix\(/);
  });
  it("reports unmatched sample ids rather than dropping them", () => {
    expect(analyser).toMatch(/do not exist and were skipped/);
  });
});
describe("P0.2 · the duck is measured as a duck", () => {
  const analyser = read("scripts/analyze_export_audio.mjs");
  it("compares a paired render whose kick triggers but does not sound", () => {
    expect(analyser).toMatch(/only\(\["bass", "kick"\]\)/);
    expect(analyser).toMatch(/kickSilentStates/);
    expect(analyser).toMatch(/volume: t\.track_id === "kick" \? 0/);
    expect(analyser).toMatch(/only\(\["bass"\]\)/);
  });
  it("only counts onsets where the bass is actually sounding", () => {
    expect(analyser).toMatch(/duckOnsets/);
    expect(analyser).toMatch(/rms\(unducked, 0, unducked\.length\) \* 0\.15/);
    expect(analyser).toMatch(/reference <= floor/);
  });
  it("anchors the window to the scheduled kick, not to a detected peak", () => {
    expect(analyser).toMatch(/patternSteps \* barsArg/);
    expect(analyser).toMatch(/effectiveSwing \* 0\.5 \* stepDur/);
    expect(analyser).toMatch(/noteEvents\.probabilityPasses/);
    expect(analyser).toMatch(/kickOnsets: energyOnsets/);
  });
  it("measures the deepest short window, so the release length cannot flatter the depth", () => {
    expect(analyser).toMatch(/rate \* 0\.005/);
    expect(analyser).toMatch(/rate \* 0\.06/);
    expect(analyser).toMatch(/deepest = deepest === null \? ratio : Math\.min\(deepest, ratio\)/);
    expect(analyser).toMatch(/duckMedianDb/);
  });
  it("separates the sidechain from the mastering chain's give-back", () => {
    expect(analyser).toMatch(/masterBusCompEnabled: busComp/);
    expect(analyser).toMatch(/duckMasterMedianDb/);
    expect(analyser).toMatch(/duckErasedInMaster/);
  });
  it("does not fall back to the kick's own onset level", () => {
    expect(analyser).not.toMatch(/const kick = withKick\.getChannelData/);
  });
});
describe("P0.2 · the tail claim cannot fail on the render's nondeterminism", () => {
  const analyser = read("scripts/analyze_export_audio.mjs");
  it("re-renders once before reporting a cut tail", () => {
    expect(analyser).toMatch(/TAIL_CLAIM_DB/);
    expect(analyser).toMatch(/tailRenders = 2/);
    expect(analyser).toMatch(/tailRmsDb = Math\.max\(tailRmsDb, confirmed\)/);
  });
});
describe("P0.2 · the gate and the analyser agree on what a claim is", () => {
  const gate = read("scripts/check_groove.mjs");
  const analyser = read("scripts/analyze_export_audio.mjs");
  it("counts the audible-sidechain claim over measurable onsets", () => {
    expect(gate).toMatch(/duck\.duckOnsets > 0/);
    expect(gate).not.toMatch(/duck\.kickOnsets > 0/);
  });
  it("budgets every claim the analyser defines for the musical ratchet", () => {
    for (const claim of ["flatTracks", "thinDynamics", "weakDuck", "narrowStereo", "thinMids", "staticHarmony", "cutTail"]) {
      expect(analyser, `${claim} must exist in the analyser`).toMatch(new RegExp(`\\b${claim}: \\(row\\)`));
      expect(gate, `${claim} must have a budget`).toMatch(new RegExp(`\\b${claim}: \\d+`));
    }
  });
  it("uses one dynamics floor for P1.1, in both files", () => {
    const analyserFloor = /MIN_LANE_SPREAD = (\d+)/.exec(analyser)?.[1];
    const gateFloor = /lane\.max[^\n]*lane\.min\s*<\s*(\d+)/.exec(gate)?.[1];
    expect(analyserFloor, "the analyser must name the floor").toBeTruthy();
    expect(gateFloor, "the gate must use it").toBe(analyserFloor);
  });
  it("keeps the gate's accumulator able to fail", () => {
    expect(gate).toMatch(/const tally = \{/);
    expect(gate).toMatch(/spec\.worse\(measured\[claim\], budget\)/);
  });
});
describe("P0.9 · the loudness reference is measured on a warm page", () => {
  const script = read("scripts/measure_genre_loudness.mjs");
  it("recycles the page before it takes the sentinel's reference", () => {
    const recycle = script.indexOf("await recyclePage(");
    const reference = script.indexOf('await checkSentinel("reference (warm page)")');
    expect(recycle, "the reference must be preceded by a page recycle").toBeGreaterThan(-1);
    expect(reference).toBeGreaterThan(recycle);
  });
  it("keeps the reload in one place, so the reference and the checks cannot drift apart", () => {
    expect((script.match(/await page\.reload\(/g) ?? []).length).toBe(1);
    expect(script).toMatch(/const recyclePage = async/);
    expect(script).toMatch(/await recyclePage\(`after \$\{reloadEvery\} measurement\(s\)`\)/);
  });
  it("creates the directory it was told to write into", () => {
    const mkdir = script.indexOf("fs.mkdirSync(path.dirname(outPath), { recursive: true })");
    const firstWrite = script.indexOf("fs.writeFileSync(`${outPath}.progress.json`");
    expect(mkdir, "the report's directory must be created").toBeGreaterThan(-1);
    expect(mkdir, "…before anything is written into it").toBeLessThan(firstWrite);
  });
  it("kills the dev server on the abort path too", () => {
    expect(script).toMatch(/process\.on\("exit"/);
    expect(script.indexOf('process.on("exit"')).toBeLessThan(script.indexOf("await checkSentinel("));
  });
});
setGs1OfflineCapability("usable");
