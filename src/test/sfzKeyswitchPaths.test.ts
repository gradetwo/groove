import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseSfz } from "../audio/sfz/parse";
import { resolveSamplePath } from "../audio/sfz/defaultPath";
import { resolveInstrumentNote } from "../audio/sfz/instrument";
import { createSampleLoader } from "../audio/sampleLoader";
import type { SampleAsset } from "../data/sampleCatalogue";
const VSCO_PIN = "6dd651d55dde97fd4028699be9d4481f26917891";
const VSCO_RAW = `https://raw.githubusercontent.com/schollz/VSCO-2-CE/${VSCO_PIN}/`;
const CELLO_KS_FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "sfz", "vsco2ce", "CelloEns-KS.sfz");
const KEYSWITCH = `
<control>
default_path=Strings\\Cello Section\\susvib\\
<group> //Begin Sustain Group
sw_lokey=c6
sw_hikey=d#6
sw_last=c6
sw_label=C6 Sustain Vibrato
<region> sample=susvib_A2_v1_1.wav lokey=45 hikey=48 pitch_keycenter=45 lovel=0 hivel=62
<region> sample=susvib_B3_v1_1.wav lokey=69 hikey=72 pitch_keycenter=69 lovel=63 hivel=127
<control>
default_path=Strings\\Cello Section\\trem\\
<group> //Begin Tremolo Group
sw_lokey=c6
sw_hikey=d#6
sw_last=c#6
sw_default=c#6
sw_label=C#6 Tremolo
<region> sample=trem_A2_v1_1.wav lokey=45 hikey=48 pitch_keycenter=45
<region> sample=trem_B3_v1_1.wav lokey=69 hikey=72 pitch_keycenter=69 lovel=0 hivel=62
`;
describe("default_path is read per control section", () => {
  it("gives each section's regions its own path, not the file's first one", () => {
    const regions = parseSfz(KEYSWITCH);
    expect(regions.map((region) => region.sample)).toEqual(["susvib_A2_v1_1.wav", "susvib_B3_v1_1.wav", "trem_A2_v1_1.wav", "trem_B3_v1_1.wav"]);
    expect(regions.map((region) => region.defaultPath)).toEqual(["Strings\\Cello Section\\susvib\\", "Strings\\Cello Section\\susvib\\", "Strings\\Cello Section\\trem\\", "Strings\\Cello Section\\trem\\"]);
    const note = regions.find((region) => region.lokey === 69 && region.sample.includes("trem"))!;
    expect(resolveSamplePath(note.sample, note.defaultPath)).toBe("Strings/Cello Section/trem/trem_B3_v1_1.wav");
    expect(regions.some((region) => region.defaultPathProblem)).toBe(false);
  });
  it("resolves the note the section selects against that section's path, end to end", () => {
    const asset: SampleAsset = { assetId: "cello-ks", name: "Cello KS", kind: "one-shot", seconds: 1, sfz: { url: `${VSCO_RAW}CelloEns-KS.sfz` } };
    const resolution = resolveInstrumentNote(asset, KEYSWITCH, 69, { velocity: 20 });
    expect(resolution.ok).toBe(true);
    expect(resolution.note!.defaultPath).toBe("Strings\\Cello Section\\trem\\");
    expect(resolveSamplePath(resolution.note!.samplePath, resolution.note!.defaultPath)).toBe("Strings/Cello Section/trem/trem_B3_v1_1.wav");
  });
  it("loads the sample the selected section names, through the decoder", async () => {
    const asset: SampleAsset = { assetId: "cello-ks", name: "Cello KS", kind: "one-shot", seconds: 1, sfz: { url: `${VSCO_RAW}CelloEns-KS.sfz` } };
    const decoded: string[] = [];
    const loader = createSampleLoader(
      async (sample) => {
        decoded.push(sample.assetId);
        return { duration: 1, length: 44100, numberOfChannels: 1, sampleRate: 44100 } as unknown as AudioBuffer;
      },
      [asset],
      async () => KEYSWITCH
    );
    const loaded = await loader.loadNote("cello-ks", 69, { velocity: 20 });
    expect(loaded.samplePath).toBe("Strings/Cello Section/trem/trem_B3_v1_1.wav");
    expect(decoded).toEqual(["Strings/Cello Section/trem/trem_B3_v1_1.wav"]);
  });
  it("keeps a single-path file behaving exactly as it did", () => {
    const single = "<control>\ndefault_path=Samples/\n<group> ampeg_release=1\n<region> sample=harmLA0.flac\n<region> sample=harmLA1.flac";
    expect(parseSfz(single).map((region) => region.defaultPath)).toEqual(["Samples/", "Samples/"]);
    expect(parseSfz(single).some((region) => region.defaultPathProblem)).toBe(false);
    const globalForm = parseSfz("<global> default_path=Old/\nsome_opcode=1\n<region> sample=a.wav");
    expect(globalForm[0]!.defaultPath).toBe("Old/");
    const ownOnRegion = parseSfz("<control> default_path=Ctl/\n<region> default_path=Own/ sample=b.wav\n<region> sample=c.wav");
    expect(ownOnRegion.map((region) => region.defaultPath)).toEqual(["Own/", "Ctl/"]);
    const declarers = parseSfz("<region> sample=n.wav");
    expect(declarers[0]!.defaultPath).toBeUndefined();
    expect(declarers[0]!.defaultPathProblem).toBeUndefined();
  });
  it("reports a region whose path is unknowable instead of guessing one", async () => {
    const text = "<region> sample=early.wav\n<control> default_path=Late/\n<region> sample=late.wav";
    const regions = parseSfz(text);
    expect(regions[0]!.defaultPath).toBeUndefined();
    expect(regions[0]!.defaultPathProblem).toMatch(/region 1 \("early\.wav"\)/);
    expect(regions[0]!.defaultPathProblem).toMatch(/before any <control> block declares default_path/);
    expect(regions[1]!.defaultPath).toBe("Late/");
    expect(regions[1]!.defaultPathProblem).toBeUndefined();
    const asset: SampleAsset = { assetId: "ambiguous", name: "Ambiguous", kind: "one-shot", seconds: 1, sfz: { url: `https://example.test/ambiguous.sfz` } };
    const resolution = resolveInstrumentNote(asset, text, 60);
    expect(resolution.ok).toBe(false);
    expect(resolution.reason).toMatch(/early\.wav/);
    const loader = createSampleLoader(
      async () => ({ duration: 1, length: 1, numberOfChannels: 1, sampleRate: 44100 }) as unknown as AudioBuffer,
      [asset],
      async () => text
    );
    await expect(loader.loadNote("ambiguous", 60)).rejects.toThrow(/region 1 \("early\.wav"\)/);
  });
  it("is not a problem for a file that declares no path at all", () => {
    const regions = parseSfz("<region> sample=a.wav\n<region> sample=b.wav");
    expect(regions.map((region) => region.defaultPath)).toEqual([undefined, undefined]);
    expect(regions.some((region) => region.defaultPathProblem)).toBe(false);
  });
});
interface Upstream { blobs: Map<string, number>; programs: Map<string, string>; }
const upstream = await (async (): Promise<Upstream | null> => {
  try {
    const response = await fetch(`https://api.github.com/repos/schollz/VSCO-2-CE/git/trees/${VSCO_PIN}?recursive=1`);
    if (!response.ok) return null;
    const tree = (await response.json()) as { tree?: { path: string; type: string; size?: number }[]; truncated?: boolean };
    if (!tree.tree || tree.truncated) return null;
    const blobs = new Map(tree.tree.filter((entry) => entry.type === "blob").map((entry) => [entry.path, entry.size ?? 0]));
    const names = [...blobs.keys()].filter((path) => path.endsWith("-KS.sfz")).sort();
    if (names.length !== 8) return null;
    const fetched = await Promise.all(
      names.map(async (name) => {
        const program = await fetch(`${VSCO_RAW}${name}`);
        return program.ok ? ([name, await program.text()] as const) : null;
      })
    );
    if (fetched.some((entry) => entry === null)) throw new Error("some keyswitch programs did not fetch");
    return { blobs, programs: new Map(fetched as (readonly [string, string])[]) };
  } catch {
    return null;
  }
})();
describe.skipIf(upstream === null)("the upstream keyswitch programs, held against the pinned tree", () => {
  it("declares several paths in one file, which is what a file-level reader cannot represent", () => {
    expect([...upstream!.programs.keys()].sort()).toEqual(["CelloEns-KS.sfz", "Clarinet-KS.sfz", "Contrabass-KS.sfz", "Flute-KS.sfz", "SViolin-KS.sfz", "Tuba-KS.sfz", "ViolaEns-KS.sfz", "ViolinEns-KS.sfz"]);
    expect(upstream!.blobs.size).toBe(3273);
    for (const [name, text] of upstream!.programs) {
      const paths = new Set(parseSfz(text).map((region) => region.defaultPath));
      expect(paths.size, `${name} should hold more than one articulation directory`).toBeGreaterThan(1);
      expect(paths.has(undefined), `${name} has a region with no applicable path`).toBe(false);
    }
  });
  it("resolves every note of every one of the eight to a file the pinned tree really has", () => {
    for (const [name, text] of upstream!.programs) {
      const asset: SampleAsset = { assetId: `vsco2ce:${name.replace(/\.sfz$/, "")}`, name, kind: "one-shot", seconds: 1, sfz: { url: `${VSCO_RAW}${name}` } };
      let resolved = 0;
      for (let note = 0; note <= 127; note += 1) {
        for (const velocity of [1, 32, 64, 96, 127]) {
          const resolution = resolveInstrumentNote(asset, text, note, { velocity });
          if (!resolution.ok) continue;
          const sample = resolveSamplePath(resolution.note!.samplePath, resolution.note!.defaultPath);
          expect(upstream!.blobs.has(sample), `${name}: note ${note} at velocity ${velocity} resolved to "${sample}", which the pinned tree does not have`).toBe(true);
          resolved += 1;
        }
      }
      expect(resolved, `${name} resolved no note at all`).toBeGreaterThan(0);
    }
  }, 60_000);
  it("holds the vendored CelloEns-KS copy identical to the pinned blob", () => {
    expect(readFileSync(CELLO_KS_FIXTURE, "utf8")).toBe(upstream!.programs.get("CelloEns-KS.sfz"));
  });
});
describe("what a keyswitch program measures", () => {
  it("resolves the vendored CelloEns-KS's 156 regions into its own four directories", () => {
    const source = readFileSync(CELLO_KS_FIXTURE, "utf8");
    const regions = parseSfz(source);
    expect(regions).toHaveLength(156);
    expect(new Set(regions.map((region) => region.defaultPath))).toEqual(
      new Set(["Strings\\Cello Section\\susvib\\", "Strings\\Cello Section\\trem\\", "Strings\\Cello Section\\spic\\", "Strings\\Cello Section\\pizzT\\"])
    );
    const resolved = regions.map((region) => resolveSamplePath(region.sample, region.defaultPath));
    expect(new Set(resolved).size).toBe(156);
    const directories = (paths: string[]) => {
      const counts = new Map<string, number>();
      for (const path of paths) {
        const directory = path.split("/").slice(0, 3).join("/");
        counts.set(directory, (counts.get(directory) ?? 0) + 1);
      }
      return Object.fromEntries(counts);
    };
    expect(directories(resolved)).toEqual({ "Strings/Cello Section/susvib": 27, "Strings/Cello Section/trem": 25, "Strings/Cello Section/spic": 52, "Strings/Cello Section/pizzT": 52 });
    /**
     * ⚠️ **What used to be here, and why it is gone.** This case also asserted how many of the 156 the
     * mirror held — "27 in, 129 absent" — which was a true and interesting statement about the mirror at
     * the time. Then the VSCO articulations were mirrored and the mirror held files from the `trem`,
     * `spic` and `pizzT` directories too, so the same assertion read 79 in without a single keyswitch
     * fact changing. It was a snapshot of a file that other work grows, sitting inside a criterion about
     * the parser — the same shape as the tool counts and the doc rows this repository keeps catching.
     *
     * The parser claim is complete without it: 156 regions resolve to 156 distinct files whose names the
     * upstream tree really contains, split across the four directories above. What the mirror holds for an
     * exposed instrument is a separate invariant and it is checked where it belongs — every orchestral
     * entry in `src/test/orchestralCoverage.test.ts` must resolve a note to bytes the manifest lists.
     */
  });
});
