import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { declaredSwitchDefault, parseSfz, regionsForNote } from "../audio/sfz/parse";
import { techniqueSwitchFor } from "../audio/sfz/keyswitch";
import { resolveInstrumentNote } from "../audio/sfz/instrument";
import type { StringTechnique } from "../data/stringTechniques";
const FIXTURES = join(__dirname, "fixtures", "sfz", "vsco2ce");
const CELLO_KS = readFileSync(join(FIXTURES, "CelloEns-KS.sfz"), "utf8");
const VSCO_PIN = "6dd651d55dde97fd4028699be9d4481f26917891";
const VIOLIN_KS_RAW = `https://raw.githubusercontent.com/schollz/VSCO-2-CE/${VSCO_PIN}/ViolinEns-KS.sfz`;
const cello = { assetId: "vsco2ce:CelloEns-KS", sfz: { url: "https://example.test/CelloEns-KS.sfz" } };
describe("sw_label — a string value that contains spaces, read the reference engine's way", () => {
  it("reads the whole name instead of the first word", () => {
    const [group] = parseSfz("<group> sw_label=C6 Sustain Vibrato\n<region> sample=sus.wav lokey=60 hikey=60");
    expect(group!.opcodes.sw_label).toBe("C6 Sustain Vibrato");
  });
  it("still cuts at the next opcode on the same line, which is the other half of the rule", () => {
    const [region] = parseSfz("<region> sw_last=36 sw_label=Sine lokey=41 sample=*sine");
    expect(region!.opcodes.sw_label).toBe("Sine");
    expect(region!.lokey).toBe(41);
    expect(region!.sample).toBe("*sine");
  });
  it("does not change an ordinary opcode's value, which still ends at whitespace", () => {
    const [region] = parseSfz("<region> sample=a.wav lokey=60 hikey=64 pitch_keycenter=62");
    expect(region).toMatchObject({ lokey: 60, hikey: 64, pitchKeycenter: 62, sample: "a.wav" });
  });
  it("reads the four real labels of the vendored program, which is the file's own vocabulary", () => {
    const labels = [...new Set(parseSfz(CELLO_KS).map((region) => region.opcodes.sw_label))];
    expect(labels.sort()).toEqual(["C#6 Tremolo", "C6 Sustain Vibrato", "D#6 Pizzicato", "D6 Spiccato"]);
  });
});
describe("techniqueSwitchFor — a name in, the file's own switch value out", () => {
  it("maps each of the file's four articulations to its own sw_last value", () => {
    const regions = parseSfz(CELLO_KS);
    expect(techniqueSwitchFor(regions, "sustain")).toMatchObject({ ok: true, switch: 84, label: "C6 Sustain Vibrato" });
    expect(techniqueSwitchFor(regions, "tremolo")).toMatchObject({ ok: true, switch: 85, label: "C#6 Tremolo" });
    expect(techniqueSwitchFor(regions, "spiccato")).toMatchObject({ ok: true, switch: 86, label: "D6 Spiccato" });
    expect(techniqueSwitchFor(regions, "pizzicato")).toMatchObject({ ok: true, switch: 87, label: "D#6 Pizzicato" });
  });
  it("matches on whole words, so a name cannot be found inside another one", () => {
    const text = "<group> sw_last=60 sw_label=Sustain Vibrato\n<region> sample=v.wav lokey=60 hikey=60";
    expect(techniqueSwitchFor(parseSfz(text), "vibrato")).toMatchObject({ ok: true, switch: 60 });
    expect(techniqueSwitchFor(parseSfz(text), "non-vibrato")).toMatchObject({ ok: false });
  });
  it("returns undefined when the file has no keyswitches, because then a name is not a keyswitch question", () => {
    const plain = parseSfz("<region> sample=spic_c4.wav lokey=60 hikey=60");
    expect(techniqueSwitchFor(plain, "spiccato")).toBeUndefined();
  });
  it("breaks a tie between two articulations with the file's own sw_default, and refuses when it cannot", () => {
    const tied = "<group> sw_default=c2 sw_last=36 sw_label=C2 Sustain Non-Vibrato\n<region> sample=a.wav lokey=60 hikey=60\n<group> sw_last=37 sw_label=C#2 Sustain Vibrato\n<region> sample=b.wav lokey=60 hikey=60";
    expect(techniqueSwitchFor(parseSfz(tied), "sustain")).toMatchObject({ ok: true, switch: 36, label: "C2 Sustain Non-Vibrato" });
    const noDefault = "<group> sw_last=36 sw_label=C2 Sustain Non-Vibrato\n<region> sample=a.wav lokey=60 hikey=60\n<group> sw_last=37 sw_label=C#2 Sustain Vibrato\n<region> sample=b.wav lokey=60 hikey=60";
    const refused = techniqueSwitchFor(parseSfz(noDefault), "sustain");
    expect(refused).toMatchObject({ ok: false });
    if (refused && !refused.ok) expect(refused.reason).toContain("sw_default does not choose between them");
  });
});
describe("resolveInstrumentNote — the chosen articulation decides the region", () => {
  it("⭐ answers with the spiccato sample when the caller asks for spiccato, where the file's default answers sustain", () => {
    const before = resolveInstrumentNote(cello, CELLO_KS, 60);
    expect(before.ok).toBe(true);
    expect(before.note!.samplePath).toContain("susvib_");
    expect(before.note!.switchLabel).toBe("C6 Sustain Vibrato");
    const after = resolveInstrumentNote(cello, CELLO_KS, 60, { technique: "spiccato" });
    expect(after.ok).toBe(true);
    expect(after.note!.samplePath).toContain("spic_");
    expect(after.note!.switchState).toBe(86);
    expect(after.note!.switchLabel).toBe("D6 Spiccato");
  });
  it("reaches the other two articulations the file folds in, through their own names", () => {
    expect(resolveInstrumentNote(cello, CELLO_KS, 60, { technique: "pizzicato" }).note!.samplePath).toContain("pizzT_");
    expect(resolveInstrumentNote(cello, CELLO_KS, 60, { technique: "tremolo" }).note!.samplePath).toContain("trem_");
  });
  it("refuses a name the file's labels do not carry, and names the labels it does", () => {
    const refused = resolveInstrumentNote(cello, CELLO_KS, 60, { technique: "harmonics" });
    expect(refused.ok).toBe(false);
    expect(refused.reason).toContain("harmonics");
    expect(refused.reason).toContain("C6 Sustain Vibrato");
    expect(refused.reason).toContain("D6 Spiccato");
  });
  it("leaves a caller that names no technique byte-for-byte where it was", () => {
    const withOption = resolveInstrumentNote(cello, CELLO_KS, 60, { technique: "sustain" });
    const without = resolveInstrumentNote(cello, CELLO_KS, 60);
    expect(withOption.note!.samplePath).toBe("susvib_C3_v3_1.wav");
    expect(withOption.note!.samplePath).toBe(without.note!.samplePath);
    expect(withOption.note!.ratio).toBe(without.note!.ratio);
  });
  it("does not touch a file with no keyswitches at all, whichever technique is named", () => {
    const plain = { assetId: "plain", sfz: { url: "https://example.test/plain.sfz" } };
    const text = "<region> sample=spic_c4.wav lokey=60 hikey=60 pitch_keycenter=60";
    const before = resolveInstrumentNote(plain, text, 60);
    const after = resolveInstrumentNote(plain, text, 60, { technique: "spiccato" });
    expect(after.ok).toBe(true);
    expect(after.note!.samplePath).toBe(before.note!.samplePath);
    expect(after.note!.switchState).toBeUndefined();
  });
});
describe("declaredSwitchDefault — the last declaration wins, which is the reference engine's rule", () => {
  it("takes the later of two different defaults", () => {
    const text = [
      "<global> sw_default=24",
      "<group> sw_last=24",
      "<region> sample=ss.wav lokey=60 hikey=60",
      "<group> sw_default=26 sw_last=26",
      "<region> sample=sus.wav lokey=60 hikey=60",
    ].join("\n");
    const regions = parseSfz(text);
    expect(declaredSwitchDefault(regions)).toBe(26);
    const answer = resolveInstrumentNote({ assetId: "x", sfz: { url: "https://example.test/x.sfz" } }, text, 60);
    expect(answer.note!.samplePath).toBe("sus.wav");
  });
  it("costs the pinned programs nothing, because each repeats one value", () => {
    expect(declaredSwitchDefault(parseSfz(CELLO_KS))).toBe(84);
  });
});
describe("the pinned `-KS` programs, fetched from their pin — the reading this change is about", () => {
  it("⭐ reads 6 articulation groups from the real ViolinEns-KS, and reaches the spiccato one that no note could before", async () => {
    const response = await fetch(VIOLIN_KS_RAW);
    expect(response.ok).toBe(true);
    const text = await response.text();
    const regions = parseSfz(text);
    const labels = [...new Set(regions.map((region) => region.opcodes.sw_label))];
    expect(labels).toEqual(["C2 Sustain Vibrato", "C#2 Tremolo", "D2 Spiccato", "D#2 Pizzicato"]);
    const gated = regions.filter((region) => region.swLast !== undefined);
    expect(gated.length).toBeGreaterThan(0);
    expect(new Set(gated.map((region) => region.swLast))).toEqual(new Set([36, 37, 38, 39]));
    const byDefault = resolveInstrumentNote({ assetId: "vsco2ce:ViolinEns-KS", sfz: { url: VIOLIN_KS_RAW } }, text, 60);
    expect(byDefault.ok).toBe(true);
    expect(byDefault.note!.samplePath).toContain("susVib_");
    expect(byDefault.note!.switchLabel).toBe("C2 Sustain Vibrato");
    const byName = resolveInstrumentNote({ assetId: "vsco2ce:ViolinEns-KS", sfz: { url: VIOLIN_KS_RAW } }, text, 60, { technique: "spiccato" });
    expect(byName.ok).toBe(true);
    expect(byName.note!.samplePath).toContain("Spic_");
    expect(byName.note!.switchLabel).toBe("D2 Spiccato");
    expect(byName.note!.samplePath).not.toBe(byDefault.note!.samplePath);
  });
});
describe("the inverse: nothing about the ordinary path moved", () => {
  it("leaves the region search for a keyswitch file identical when no technique is named", () => {
    const regions = parseSfz(CELLO_KS);
    const selected = regionsForNote(regions, 60, 100, 1, { switchDefault: declaredSwitchDefault(regions) });
    expect(selected.length).toBeGreaterThan(0);
    expect(selected.every((region) => region.swLast === 84)).toBe(true);
  });
  it("names only the techniques the string table actually has, so the vocabulary cannot drift", () => {
    const techniques: StringTechnique[] = ["sustain", "non-vibrato", "quiet", "pizzicato", "spiccato", "tremolo", "col-legno", "harmonics"];
    const regions = parseSfz(CELLO_KS);
    const reached = techniques.filter((technique) => techniqueSwitchFor(regions, technique)?.ok === true);
    expect(reached.sort()).toEqual(["pizzicato", "spiccato", "sustain", "tremolo"]);
  });
});
