import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { expandIncludes } from "../audio/sfz/includes";
import { existsSync } from "node:fs";
import { parseSfz } from "../audio/sfz/parse";
import { readControlDefaults, regionSoundsAtCc, regionsAtCc } from "../audio/sfz/ccGate";
import { ccTuneCents } from "../audio/sfz/parse";
const region = (opcodes: string) => parseSfz(`<region> sample=tone.wav pitch_keycenter=60 ${opcodes}`)[0]!;
describe("the CC gates", () => {
  it("lets a region without any gate sound, whatever the controllers are", () => {
    expect(regionSoundsAtCc(region("lokey=0 hikey=127"), new Map())).toBe(true);
    expect(regionSoundsAtCc(region("lokey=0 hikey=127"), new Map([[1, 0]]))).toBe(true);
  });
  it("applies `locc` as `cc >= value`, both ends inclusive", () => {
    const gated = region("locc1=64");
    expect(regionSoundsAtCc(gated, new Map([[1, 63]]))).toBe(false);
    expect(regionSoundsAtCc(gated, new Map([[1, 64]]))).toBe(true);
    expect(regionSoundsAtCc(gated, new Map([[1, 127]]))).toBe(true);
  });
  it("applies `hicc` as `cc <= value`, both ends inclusive", () => {
    const gated = region("hicc1=64");
    expect(regionSoundsAtCc(gated, new Map([[1, 0]]))).toBe(true);
    expect(regionSoundsAtCc(gated, new Map([[1, 64]]))).toBe(true);
    expect(regionSoundsAtCc(gated, new Map([[1, 65]]))).toBe(false);
  });
  it("reads `set_ccN` only inside `<control>`, which is where sfizz honours it", () => {
    expect(readControlDefaults("<control>\nset_cc1=127\n").get(1)).toBe(127);
    expect(readControlDefaults("<global>\nset_cc1=127\n").has(1)).toBe(false);
    expect(readControlDefaults("<master>\nset_cc1=127\n").has(1)).toBe(false);
    expect(readControlDefaults("<region> sample=t.wav set_cc1=127\n").has(1)).toBe(false);
  });
  it("treats a controller nobody has set as zero", () => {
    expect(regionSoundsAtCc(region("locc1=64"), new Map())).toBe(false);
    expect(regionSoundsAtCc(region("hicc1=0"), new Map())).toBe(true);
  });
  it("reads initial values from `<control>`, including on the header line, and lets later ones win", () => {
    const defaults = readControlDefaults("<control> set_cc1=64\nset_cc4=63.5\n<control>\nset_cc1=127\n");
    expect(defaults.get(1)).toBe(127);
    expect(defaults.get(4)).toBe(63.5);
    expect(defaults.has(7)).toBe(false);
  });
  it("gates each region by its own conditions, keeping the ones that pass", () => {
    const regions = parseSfz("<region> sample=always.wav pitch_keycenter=60\n<region> sample=high.wav pitch_keycenter=60 locc1=64\n<region> sample=low.wav pitch_keycenter=60 hicc1=63\n");
    expect(regionsAtCc(regions, new Map([[1, 64]])).map((entry) => entry.sample)).toEqual(["always.wav", "high.wav"]);
    expect(regionsAtCc(regions, new Map([[1, 0]])).map((entry) => entry.sample)).toEqual(["always.wav", "low.wav"]);
  });
  it("keeps a real library's gated regions at the defaults that library declares", () => {
    const ROOT = "src/test/fixtures/sfz/virtuosity-drums";
    const read = (relative: string) => {
      const full = path.join(ROOT, relative);
      return existsSync(full) ? readFileSync(full, "utf8") : undefined;
    };
    const program = readFileSync(path.join(ROOT, "01-basic-kit.sfz"), "utf8");
    const expanded = expandIncludes(program, read);
    const defaults = readControlDefaults(program);
    expect(defaults.get(101)).toBe(127);
    const regions = parseSfz(expanded.text);
    expect(regions.length).toBeGreaterThan(0);
    expect(regions.every((entry) => entry.opcodes.locc101 === "1")).toBe(true);
    expect(regionsAtCc(regions, defaults)).toHaveLength(regions.length);
    expect(regionsAtCc(regions, new Map())).toHaveLength(0);
  });
});
describe("controller-driven tuning", () => {
  it("is linear from zero, with no centre, which sfizz settled", () => {
    const region = parseSfz("<region> sample=tone.wav pitch_keycenter=60 tune_cc90=1200")[0]!;
    expect(region.tuneCents).toBe(0);
    expect(ccTuneCents(region.opcodes, new Map([[90, 127]]))).toBe(1200);
    expect(ccTuneCents(region.opcodes, new Map([[90, 63.5]]))).toBeCloseTo(600, 6);
    expect(ccTuneCents(region.opcodes, new Map([[90, 0]]))).toBe(0);
  });
  it("reads the file's own `<control>` defaults, so a region's cents are the cents it plays", () => {
    const regions = parseSfz("<control>\nset_cc90=63.5\n<global>\ntune_cc90=1200\n<region> sample=tone.wav pitch_keycenter=60");
    expect(regions[0]!.tuneCents).toBeCloseTo(600, 6);
  });
  it("adds to a plain `tune` rather than replacing it", () => {
    const regions = parseSfz("<control>\nset_cc1=127\n<region> sample=tone.wav pitch_keycenter=60 tune=100 tune_cc1=200");
    expect(regions[0]!.tuneCents).toBe(300);
  });
  it("reads `tune_curveccN=1` as bipolar about 64, which is what the shipped kit needs", () => {
    const regions = parseSfz("<control>\nset_cc90=64\n<region> sample=tone.wav pitch_keycenter=60 tune_cc90=1200 tune_curvecc90=1");
    expect(regions[0]!.tuneCents).toBeCloseTo(9.45, 1);
    const low = parseSfz("<control>\nset_cc90=0\n<region> sample=tone.wav pitch_keycenter=60 tune_cc90=1200 tune_curvecc90=1")[0]!;
    expect(low.tuneCents).toBe(-1200);
    const high = parseSfz("<control>\nset_cc90=127\n<region> sample=tone.wav pitch_keycenter=60 tune_cc90=1200 tune_curvecc90=1")[0]!;
    expect(high.tuneCents).toBeCloseTo(1200, 6);
  });
  it("treats a curve it does not model as linear, and says so in the code rather than in silence", () => {
    const regions = parseSfz("<control>\nset_cc90=127\n<region> sample=tone.wav pitch_keycenter=60 tune_cc90=1200 tune_curvecc90=2");
    expect(regions[0]!.tuneCents).toBe(1200);
  });
  it("leaves an instrument with no controller tuning at exactly zero", () => {
    expect(parseSfz("<region> sample=tone.wav pitch_keycenter=60")[0]!.tuneCents).toBe(0);
  });
});
describe("the normalised controller defaults", () => {
  const region = '<region> sample=x.wav pitch_keycenter=60 locc20=1';
  it("reads `set_hdccN` as the 0–127 value the gates compare in", () => {
    expect(readControlDefaults("<control>\nset_hdcc20=0.5\n").get(20)).toBe(64);
    expect(readControlDefaults("<control>\nset_hdcc20=0\n").get(20)).toBe(0);
    expect(readControlDefaults("<control>\nset_hdcc20=1\n").get(20)).toBe(127);
  });
  it("lets a region sound that only `set_hdccN` had switched on", () => {
    const audible = regionsAtCc(parseSfz(region), readControlDefaults("<control>\nset_hdcc20=0.5\n"));
    expect(audible).toHaveLength(1);
  });
  it("still silences the region when the normalised default is zero", () => {
    const audible = regionsAtCc(parseSfz(region), readControlDefaults("<control>\nset_hdcc20=0\n"));
    expect(audible).toHaveLength(0);
  });
  it("takes the last of the two forms, because a control block is read in order", () => {
    const both = "<control>\nset_hdcc20=1\nset_cc20=0\n";
    expect(readControlDefaults(both).get(20)).toBe(0);
    const other = "<control>\nset_cc20=0\nset_hdcc20=1\n";
    expect(readControlDefaults(other).get(20)).toBe(127);
  });
  it("clamps a normalised value that a file got wrong, rather than letting it silence everything", () => {
    expect(readControlDefaults("<control>\nset_hdcc20=2\n").get(20)).toBe(127);
    expect(readControlDefaults("<control>\nset_hdcc20=-1\n").get(20)).toBe(0);
  });
});
