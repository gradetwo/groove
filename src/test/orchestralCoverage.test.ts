import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseManifest } from "../data/sampleManifest";
import { catalogueFromManifestText } from "../data/sampleCatalogue";
import { listCatalogueInstruments, listSampleLibraries } from "../../mcp/instruments";
import { expandRemoteIncludes } from "../audio/sfz/remoteIncludes";
import { parseSfz } from "../audio/sfz/parse";
import { resolveSamplePath } from "../audio/sfz/defaultPath";
import { resolveInstrumentNote } from "../audio/sfz/instrument";
interface RequestedInstrument { name: string; servedBy: string[]; articulations: string[]; }
const REQUESTED: RequestedInstrument[] = [
  { name: "violin", servedBy: ["vsco2ce:ViolinEnsSusVib"], articulations: ["vsco2ce:ViolinEnsPizz"] },
  { name: "viola", servedBy: ["vsco2ce:ViolaEnsSusVib"], articulations: ["vsco2ce:ViolaEnsPizz"] },
  { name: "cello", servedBy: ["vsco2ce:CelloEnsSusVib"], articulations: ["vsco2ce:CelloEnsPizz"] },
  { name: "contrabass", servedBy: ["vsco2ce:ContrabassSusVB"], articulations: ["vsco2ce:ContrabassPizz"] },
  { name: "horn", servedBy: ["vsco2ce:FHornSus"], articulations: ["vsco2ce:FHornMute"] },
  { name: "trumpet", servedBy: ["vsco2ce:TrumpetSus"], articulations: ["vsco2ce:TrumpetHarmonMuteSus"] },
  { name: "trombone", servedBy: ["vsco2ce:TromboneSus"], articulations: ["vsco2ce:TromboneStac"] },
  { name: "tuba", servedBy: ["vsco2ce:TubaSus"], articulations: ["vsco2ce:TubaStac"] },
  { name: "flute", servedBy: ["vsco2ce:FluteSusVib"], articulations: ["vsco2ce:FluteStac"] },
  { name: "oboe", servedBy: ["vsco2ce:OboeSusVib"], articulations: ["vsco2ce:OboeStac"] },
  { name: "clarinet", servedBy: ["vsco2ce:ClarinetSus"], articulations: ["vsco2ce:ClarinetStac"] },
  { name: "bassoon", servedBy: ["vsco2ce:BassoonSus"], articulations: ["vsco2ce:BassoonStac"] },
  { name: "harp", servedBy: ["vsco2ce:Harp"], articulations: [] },
  { name: "timpani", servedBy: ["vsco2ce:Timpani", "vcsl:Timpani-1-Keyswitch", "vcsl:Timpani-2-Keyswitch"], articulations: ["vsco2ce:TimpaniRolls"] },
];
const CLAIMED = REQUESTED.flatMap((instrument) => [...instrument.servedBy, ...instrument.articulations]);
const VELOCITIES = [1, 32, 64, 96, 127];
const manifestText = readFileSync("public/samples/manifest.json", "utf8");
const manifest = parseManifest(manifestText).manifest!;
const filesByEntry = new Map(manifest.entries.map((entry) => [entry.id, entry.files.map((file) => file.path)]));
const catalogue = catalogueFromManifestText(manifestText, process.env.GROOVE_SAMPLE_ROOT ?? "");
const list = listCatalogueInstruments();
const fetchText = async (url: string) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText} for ${url}`);
  return response.text();
};
async function expandedProgram(assetId: string): Promise<{ url: string; text: string } | null> {
  const asset = catalogue.assets.find((candidate) => candidate.assetId === assetId);
  if (!asset?.sfz) return null;
  try {
    const text = await fetchText(asset.sfz.url);
    const programme = new URL(asset.sfz.url);
    const libraryBase = new URL("./".repeat(asset.sfz.path!.split("/").length), programme).toString();
    const expanded = await expandRemoteIncludes(text, { fetchText, programUrl: asset.sfz.path!, baseUrl: libraryBase });
    return { url: asset.sfz.url, text: expanded.text };
  } catch {
    return null;
  }
}
const proofs = await Promise.all(CLAIMED.map(async (assetId) => ({ assetId, program: await expandedProgram(assetId) })));
const offline = proofs.every((proof) => proof.program === null);
describe("the orchestral instruments a catalogue entry could serve", () => {
  it("names every instrument the client asked for, so a request in those words has an answer", () => {
    expect(REQUESTED.map((instrument) => instrument.name)).toEqual(["violin", "viola", "cello", "contrabass", "horn", "trumpet", "trombone", "tuba", "flute", "oboe", "clarinet", "bassoon", "harp", "timpani"]);
  });
  it("exposes the ids it claims, for the sustained programs and the articulations alike", () => {
    const exposed = new Set(list.instruments.map((instrument) => instrument.assetId));
    for (const instrument of REQUESTED) {
      for (const assetId of [...instrument.servedBy, ...instrument.articulations]) {
        expect(exposed.has(assetId), `${instrument.name} claims ${assetId}, which is not in the exposed list`).toBe(true);
      }
    }
  });
  it("matches the roster against the mirror in both directions, and in the strong form on the absent side", () => {
    const vsco = filesByEntry.get("vsco2ce")!;
    const problems: string[] = [];
    for (const instrument of REQUESTED) {
      const holdsBytes = vsco.some((path) => path.toLowerCase().includes(instrument.name));
      const exposed = list.instruments.filter((candidate) =>
        `${candidate.name} ${candidate.assetId} ${candidate.program ?? ""}`.toLowerCase().includes(instrument.name)
      );
      if (instrument.servedBy.length > 0) {
        if (!holdsBytes) problems.push(`${instrument.name} is claimed as served, but no mirrored file path contains the word`);
        if (exposed.length === 0) problems.push(`${instrument.name} is claimed as served, but nothing in the exposed list is called it`);
      } else {
        if (holdsBytes) problems.push(`the mirror now holds ${instrument.name}; claim it in servedBy and prove it resolves`);
        if (exposed.length > 0) problems.push(`${instrument.name} is served but the roster says it is not`);
      }
    }
    expect(problems, "the roster and the mirror disagree; one of them is wrong").toEqual([]);
    expect(REQUESTED.filter((instrument) => instrument.servedBy.length === 0).map((instrument) => instrument.name)).toEqual([]);
  });
  it("claims every program the mirror took for harp and timpani, so a mirrored articulation cannot arrive unclaimed", () => {
    const entry = manifest.entries.find((candidate) => candidate.id === "vsco2ce")!;
    const programs = (entry.instruments ?? []).map((program) => program.sfz);
    const expected: Record<string, string[]> = { harp: ["Harp.sfz"], timpani: ["Timpani.sfz", "TimpaniRolls.sfz"] };
    const problems: string[] = [];
    for (const [instrument, want] of Object.entries(expected)) {
      const mine = programs.filter((sfz) => sfz.toLowerCase().includes(instrument));
      if ([...mine].sort().join(", ") !== [...want].sort().join(", ")) {
        problems.push(`${instrument} should be declared by exactly ${want.join(" + ")}, but the entry declares ${mine.join(", ") || "nothing"}`);
      }
      const roster = REQUESTED.find((candidate) => candidate.name === instrument)!;
      const claimed = roster.articulations.filter((id) => id.startsWith("vsco2ce:"));
      if (claimed.length !== want.length - 1) {
        problems.push(`${instrument} declares ${want.length - 1} VSCO articulation(s) and the roster claims ${claimed.length} (${roster.articulations.join(", ") || "none"}) — claim it here and in the document, this test is what noticed`);
      }
    }
    expect(problems, "the harp/timpani program set changed; say so everywhere rather than letting it pass").toEqual([]);
    expect(REQUESTED.filter((instrument) => instrument.articulations.length === 0).map((instrument) => instrument.name)).toEqual(["harp"]);
  });
  it("keeps the families visible in the tool's own answer, because that is what a caller reads", () => {
    const winds = list.categories.find((category) => category.name === "Winds");
    expect(winds, "the Winds category vanished, so the orchestral coverage is no longer visible in the tool's answer").toBeDefined();
    expect(list.categories.find((category) => category.name === "Percussion")?.subcategories.map((sub) => sub.name)).toContain("Struck Membranophones");
    expect(list.categories.find((category) => category.name === "Orchestral")?.count).toBe(26 + 48 + 17 + 17 + 8);
  });
  it("answers what VSCO 2 CE is, where it came from, and under what licence", () => {
    const vsco = listSampleLibraries().libraries.find((library) => library.id === "vsco2ce");
    expect(vsco, "vsco2ce is not in the library list, so its provenance cannot be asked for").toBeDefined();
    expect(vsco!.licence).toBe("CC0");
    expect(vsco!.repo).toBe("schollz/VSCO-2-CE");
    expect(vsco!.pin).toBe("6dd651d55dde97fd4028699be9d4481f26917891");
    expect(vsco!.sourceUrl).toContain("schollz/VSCO-2-CE");
    expect(vsco!.instruments).toBe(60);
    expect(vsco!.durationSeconds).toBeGreaterThan(0);
    expect(vsco!.problems).toEqual([]);
  });
});
describe.skipIf(offline)("every exposed orchestral instrument proves itself by resolving a note to bytes the manifest lists", () => {
  it("fetched every program it is about to prove", () => {
    const missing = proofs.filter((proof) => proof.program === null).map((proof) => proof.assetId);
    expect(missing, "these programs did not fetch, and something did, so this is a failure rather than a missing network").toEqual([]);
  });
  for (const { assetId, program } of proofs) {
    it(`${assetId} resolves notes across its velocity layers to files its own entry lists`, () => {
      const owned = filesByEntry.get(assetId.split(":")[0]!)!;
      expect(owned, `${assetId} names a library the manifest does not declare`).toBeDefined();
      const regions = parseSfz(program!.text);
      expect(regions.length, `${assetId} parsed to no regions at all`).toBeGreaterThan(0);
      const resolved = new Set<string>();
      for (let note = 0; note <= 127; note += 1) {
        for (const velocity of VELOCITIES) {
          const resolution = resolveInstrumentNote({ assetId, sfz: { url: program!.url } }, program!.text, note, { velocity });
          if (!resolution.ok) continue;
          const sample = resolveSamplePath(resolution.note!.samplePath, resolution.note!.defaultPath);
          resolved.add(sample);
          const absolute = decodeURIComponent(new URL(sample.replace(/#/g, "%23").replace(/\?/g, "%3F"), program!.url).pathname);
          const known = owned.find((mirroredPath) => absolute.endsWith(`/${mirroredPath}`));
          expect(known, `note ${note} at velocity ${velocity} resolved to "${sample}", which the entry for ${assetId.split(":")[0]} does not list`).toBeDefined();
          expect(sample, `note ${note} resolved to "${sample}", which is not a sample file`).toMatch(/\.(wav|flac|aif|aiff|ogg)$/i);
        }
      }
      expect(resolved.size, `${assetId} resolved no note at all`).toBeGreaterThan(1);
    });
  }
});
