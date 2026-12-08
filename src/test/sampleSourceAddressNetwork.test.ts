import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MIRROR_ROOT, SOURCE_ADDRESS_PINS } from "./sampleSourceAddressPins";
import { parseManifest, sourceSfzUrl, sourceRelativePath, type SampleManifest } from "../data/sampleManifest";
const manifest = (): SampleManifest => {
  const parsed = parseManifest(readFileSync("public/samples/manifest.json", "utf8"));
  expect(parsed.ok, `the shipped manifest must parse: ${parsed.errors.join("; ")}`).toBe(true);
  return parsed.manifest!;
};
async function status(url: string): Promise<number | undefined> {
  try {
    const response = await fetch(url);
    await response.arrayBuffer();
    return response.status;
  } catch {
    return undefined;
  }
}
async function ranged(url: string): Promise<number | undefined> {
  try {
    const response = await fetch(url, { headers: { Range: "bytes=0-0" } });
    await response.arrayBuffer();
    return response.status;
  } catch {
    return undefined;
  }
}
const reachable = async (): Promise<boolean> => (await status("https://raw.githubusercontent.com/")) !== undefined;
const EMILY_PIN = "b4920dc662fd9cad6dcaccdeecffdd91c8725d8c";
const MEATBASS_PIN = "ac9e859564bda286ab5ec672d00ff1aa2fef2895";
describe("the source hosts and the mirror serve opposite layouts, measured", () => {
  it("serves emilyguitar and meatbass at the repository root and 404s the release archive's own directory", async () => {
    if (!(await reachable())) {
      console.warn("[sampleSourceAddress] raw.githubusercontent.com is unreachable from this machine — the network criteria are skipped, not passed");
      return;
    }
    const git = "https://raw.githubusercontent.com";
    const cases: [string, number][] = [
      [`${git}/sfzinstruments/karoryfer.emilyguitar/${EMILY_PIN}/notes/c6_mf_rr1.wav`, 200],
      [`${git}/sfzinstruments/karoryfer.emilyguitar/${EMILY_PIN}/Emilyguitar/notes/c6_mf_rr1.wav`, 404],
      [`${git}/sfzinstruments/karoryfer.emilyguitar/${EMILY_PIN}/emily_basic.sfz`, 200],
      [`${git}/sfzinstruments/karoryfer.emilyguitar/${EMILY_PIN}/Emilyguitar/emily_basic.sfz`, 404],
      [`${git}/sfzinstruments/karoryfer.meatbass/${MEATBASS_PIN}/Programs/01_arco_modwheel.sfz`, 200],
      [`${git}/sfzinstruments/karoryfer.meatbass/${MEATBASS_PIN}/Meatbass/Programs/01_arco_modwheel.sfz`, 404],
    ];
    for (const [url, expected] of cases) {
      expect(await status(url), url).toBe(expected);
    }
  }, 120_000);
  it("serves the mirror with the layer and 404s the address the source wants", async () => {
    const withLayer = `${MIRROR_ROOT}/karoryfer-emilyguitar/Emilyguitar/notes/c6_mf_rr1.wav`;
    const withoutLayer = `${MIRROR_ROOT}/karoryfer-emilyguitar/notes/c6_mf_rr1.wav`;
    if ((await status(MIRROR_ROOT)) === undefined) {
      console.warn(`[sampleSourceAddress] ${MIRROR_ROOT} is unreachable from this machine — the mirror criterion is skipped, not passed`);
      return;
    }
    expect(await status(withLayer), withLayer).toBe(200);
    expect(await status(withoutLayer), withoutLayer).toBe(404);
    expect(await status(`${MIRROR_ROOT}/karoryfer-meatbass/Meatbass/Programs/01_arco_modwheel.sfz`)).toBe(200);
    expect(await status(`${MIRROR_ROOT}/karoryfer-meatbass/Programs/01_arco_modwheel.sfz`)).toBe(404);
  }, 120_000);
  it("answers every one of the 33 libraries' pinned source programs, so no library depends on the mirror to sound", async () => {
    if (!(await reachable())) {
      console.warn("[sampleSourceAddress] raw.githubusercontent.com is unreachable from this machine — the coverage criterion is skipped, not passed");
      return;
    }
    const parsed = manifest();
    const failures: string[] = [];
    let asked = 0;
    for (const entry of parsed.entries) {
      const pin = SOURCE_ADDRESS_PINS[entry.id]!;
      const program = entry.sfz ?? entry.instruments?.[0]?.sfz;
      if (!program || !pin.source) continue;
      const url = sourceSfzUrl(parsed, entry.id, program)!;
      asked++;
      const code = await ranged(url);
      if (code !== 200 && code !== 206) failures.push(`${entry.id}: ${code ?? "no response"} at ${url}`);
    }
    expect(asked).toBeGreaterThanOrEqual(30);
    expect(failures, `source addresses that do not answer:\n${failures.join("\n")}`).toEqual([]);
  }, 600_000);
});
describe("the fixed libraries sound from the source alone, the owner's file included", () => {
  it("resolves emilyguitar's `c6_mf_rr1.wav` to the owner's exact address and answers it", async () => {
    if (!(await reachable())) {
      console.warn("[sampleSourceAddress] raw.githubusercontent.com is unreachable from this machine — the note criterion is skipped, not passed");
      return;
    }
    const parsed = manifest();
    const programUrl = sourceSfzUrl(parsed, "karoryfer-emilyguitar", "Emilyguitar/emily_basic.sfz")!;
    const sample = new URL("notes/c6_mf_rr1.wav", programUrl).toString();
    expect(sample).toBe(`https://raw.githubusercontent.com/sfzinstruments/karoryfer.emilyguitar/${EMILY_PIN}/notes/c6_mf_rr1.wav`);
    expect(sample).not.toContain("/Emilyguitar/");
    expect(await status(programUrl)).toBe(200);
    expect(await status(sample)).toBe(200);
    expect(await status(`https://raw.githubusercontent.com/sfzinstruments/karoryfer.emilyguitar/${EMILY_PIN}/Emilyguitar/notes/c6_mf_rr1.wav`)).toBe(404);
  }, 120_000);
  it("serves meatbass's program and one of its samples from the source, so neither library needs the mirror", async () => {
    if (!(await reachable())) {
      console.warn("[sampleSourceAddress] raw.githubusercontent.com is unreachable from this machine — the meatbass criterion is skipped, not passed");
      return;
    }
    const parsed = manifest();
    const programUrl = sourceSfzUrl(parsed, "karoryfer-meatbass", "Meatbass/Programs/01_arco_modwheel.sfz")!;
    expect(programUrl).toBe(`https://raw.githubusercontent.com/sfzinstruments/karoryfer.meatbass/${MEATBASS_PIN}/Programs/01_arco_modwheel.sfz`);
    expect(await status(programUrl)).toBe(200);
    const body = await (await fetch(programUrl)).text();
    expect(body).toContain('#include "arco_mw_basic_map.sfz"');
    expect(await status(new URL("arco_mw_basic_map.sfz", programUrl).toString())).toBe(200);
    const entry = parsed.entries.find((candidate) => candidate.id === "karoryfer-meatbass")!;
    const recorded = entry.files.find((file) => file.path.endsWith("Samples/arco_looped/a0_vl3_down.wav"))!;
    const sampleUrl = `https://raw.githubusercontent.com/sfzinstruments/karoryfer.meatbass/${MEATBASS_PIN}/${sourceRelativePath(recorded.path, entry.sourcePrefix)}`;
    expect(sampleUrl).toBe(`https://raw.githubusercontent.com/sfzinstruments/karoryfer.meatbass/${MEATBASS_PIN}/Samples/arco_looped/a0_vl3_down.wav`);
    expect(await status(sampleUrl)).toBe(200);
  }, 120_000);
});
