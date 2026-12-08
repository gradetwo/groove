import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expandIncludes } from "../audio/sfz/includes";
import { parseSfz, unresolvedVariables } from "../audio/sfz/parse";
const ROOT = "src/test/fixtures/sfz/virtuosity-drums";
const read = (relative: string) => {
  const full = path.join(ROOT, relative);
  return existsSync(full) ? readFileSync(full, "utf8") : undefined;
};
function parseProgram(file = "01-basic-kit.sfz") {
  const expanded = expandIncludes(readFileSync(path.join(ROOT, file), "utf8"), read);
  return { expanded, regions: parseSfz(expanded.text) };
}
describe("a real library's include chain", () => {
  it("reaches the regions through the includes, and the program file itself has none of its own", () => {
    const program = readFileSync(path.join(ROOT, "01-basic-kit.sfz"), "utf8");
    expect(program).not.toMatch(/<region>/);
    const { expanded, regions } = parseProgram();
    expect(expanded.included).toContain("keymaps/keymap_basic.sfz");
    expect(expanded.included).toContain("mappings/kickmic_basic.sfz");
    expect(expanded.included).toContain("mappings/kickmic/kick_snoff_map.sfz");
    expect(expanded.included).toContain("mappings/kick_dampen.sfz");
    expect(regions.length).toBe(16);
    expect(expanded.problems.length).toBeGreaterThan(0);
    expect(expanded.problems.every((problem) => problem.includes("included file") && problem.includes("was not found"))).toBe(true);
  });
  it("keeps every region's sample distinct, and relative to the program as it was written", () => {
    const { regions } = parseProgram();
    const samples = regions.map((region) => region.sample);
    expect(new Set(samples).size).toBe(samples.length);
    expect(samples.every((sample) => sample.startsWith("../Samples/"))).toBe(true);
  });
  it("reads the round-robin fields the mappings use, on the regions that declare them", () => {
    const { regions } = parseProgram();
    const text = readFileSync(path.join(ROOT, "mappings/kickmic/kick_snoff_map.sfz"), "utf8");
    const declared = (text.match(/^seq_length=/gm) ?? []).length;
    expect(declared).toBeGreaterThan(0);
    expect(regions.filter((region) => region.opcodes.seq_length !== undefined)).toHaveLength(declared);
  });
});
describe("what the parser already does with this library", () => {
  it("substitutes the keymap's definitions, so the regions carry note numbers rather than variable names", () => {
    const { regions } = parseProgram();
    const keys = new Set(regions.map((region) => region.opcodes.key));
    expect([...keys]).toEqual(["35"]);
    expect(unresolvedVariables(regions)).toEqual({ variables: [], regions: 0 });
  });
  it("resolves the key to a note number, the velocity layers, and the round-robin length", () => {
    const { regions } = parseProgram();
    expect(new Set(regions.map((region) => `${region.lokey}/${region.hikey}`))).toEqual(new Set(["35/35"]));
    expect(new Set(regions.map((region) => region.hivel))).toEqual(new Set([31, 63, 95, 127]));
    expect(new Set(regions.map((region) => region.opcodes.seq_length))).toEqual(new Set(["4"]));
  });
  it("inherits `<master>` and `<group>` downward, and keeps the CC opcodes it does not act on", () => {
    const { regions } = parseProgram();
    const first = regions[0]!;
    expect(first.opcodes.ampeg_hold).toBe("0.2");
    expect(first.opcodes.tune_cc72).toBe("1200");
    expect(first.opcodes.tune_curvecc72).toBe("1");
  });
  it("carries the program's own `<global>` values into regions declared inside an included `<master>`", () => {
    const program = readFileSync(path.join(ROOT, "01-basic-kit.sfz"), "utf8");
    expect(program).toMatch(/^locc101=1$/m);
    expect(program).toMatch(/^tune_cc90=1200$/m);
    const { regions } = parseProgram();
    expect(regions[0]!.opcodes.locc101).toBe("1");
    expect(regions[0]!.opcodes.tune_cc90).toBe("1200");
  });
  it("still resets the global scope on a second `<global>`, which sfizz does and `<master>` does not", () => {
    const regions = parseSfz("<global>\ntune_cc90=1200\n<global>\nampeg_release=0.5\n<region> sample=tone.wav pitch_keycenter=60\n");
    expect(regions[0]!.opcodes.tune_cc90).toBeUndefined();
    expect(regions[0]!.opcodes.ampeg_release).toBe("0.5");
  });
});
