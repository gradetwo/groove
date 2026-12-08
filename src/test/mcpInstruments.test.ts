import { describe, expect, it } from "vitest";
import { listCatalogueInstruments } from "../../mcp/instruments";
import { addMcpTrack, clearMcpArrangements, createMcpArrangement, getMcpArrangement, setMcpTrackAsset, summariseArrangement } from "../../mcp/arrangement";
import { resetTrackIdsForTests } from "../data/arrangementEdits";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const manifest = () => JSON.parse(readFileSync("public/samples/manifest.json", "utf8")) as { entries: { id: string; files: unknown[] }[] };
describe("listing the instruments a sampler track can play", () => {
  it("offers every declared library, including one that contributes no instrument yet", () => {
    const list = listCatalogueInstruments();
    expect(list.libraries).toEqual(manifest().entries.map((entry) => entry.id));
    expect(list.libraries).toContain("virtuosity-drums-basic");
  });
  it("lists only what is an instrument rather than a bare sample", () => {
    const list = listCatalogueInstruments();
    expect(list.instruments.length).toBeGreaterThan(0);
    expect(list.instruments.every((instrument) => instrument.program !== undefined)).toBe(true);
    expect(list.instruments.every((instrument) => typeof instrument.library === "string" && instrument.library.length > 0)).toBe(true);
  });
  it("carries the measured duration, which is what the catalogue requires to offer an asset at all", () => {
    const list = listCatalogueInstruments();
    expect(list.instruments.every((instrument) => instrument.seconds > 0)).toBe(true);
  });
  it("narrows to one library, and says so when a library has nothing", () => {
    const vcsl = listCatalogueInstruments({ library: "vcsl" });
    expect(vcsl.instruments.length).toBeGreaterThan(1);
    expect(vcsl.instruments.every((instrument) => instrument.library === "vcsl")).toBe(true);
    expect(vcsl.instruments.every((instrument) => instrument.assetId.startsWith("vcsl:"))).toBe(true);
    const none = listCatalogueInstruments({ library: "karoryfer-meatbass", limit: 1 });
    expect(none.instruments).toHaveLength(1);
  });
  it("takes an id from the list and puts it on a sampler track, which is the whole point", () => {
    clearMcpArrangements();
    resetTrackIdsForTests();
    const chosen = listCatalogueInstruments({ library: "salamander-grand" }).instruments[0]!;
    const created = createMcpArrangement({ blankKind: "sampler" });
    const track = created.tracks[0]!;
    const result = setMcpTrackAsset(created.arrangementId, track.id, chosen.assetId);
    expect(result.problems).toEqual([]);
    expect(summariseArrangement(created.arrangementId, getMcpArrangement(created.arrangementId)!).tracks[0]!.sampleAssetId).toBe(chosen.assetId);
    const added = addMcpTrack(created.arrangementId, "sampler", "Second").summary.tracks.find((entry) => entry.name === "Second")!;
    expect(setMcpTrackAsset(created.arrangementId, added.id, chosen.assetId).summary.tracks.find((entry) => entry.id === added.id)!.sampleAssetId).toBe(chosen.assetId);
  });
  it("reports the mirror root it resolved, and leaves it empty rather than inventing one", () => {
    const list = listCatalogueInstruments();
    expect(list.root).toBe(process.env.GROOVE_SAMPLE_ROOT ?? "");
  });
});
describe("string techniques on the instrument list", () => {
  const strings = () => listCatalogueInstruments({ library: "vsco2ce" }).instruments;
  it("says what the player is doing, and how many recorded layers velocity selects between", () => {
    const violin = strings().find((instrument) => instrument.assetId === "vsco2ce:ViolinEnsSusVib")!;
    expect(violin.stringInstrument).toBe("violin");
    expect(violin.technique).toBe("sustain");
    expect(violin.dynamicLayers).toBe(2);
    expect(violin.maxHeldSeconds).toBe(15.2);
  });
  it("carries the plucked technique and a much shorter hold, which is the difference the table exists to state", () => {
    const pizz = strings().find((instrument) => instrument.assetId === "vsco2ce:ViolinEnsPizz")!;
    expect(pizz.technique).toBe("pizzicato");
    expect(pizz.maxHeldSeconds).toBe(3.016);
    const sustained = strings().find((instrument) => instrument.assetId === "vsco2ce:ViolinEnsSusVib")!;
    expect(pizz.maxHeldSeconds).toBeLessThan(sustained.maxHeldSeconds!);
  });
  it("narrows by musical situation rather than by program name", () => {
    const bed = listCatalogueInstruments({ situation: "sustained-bed" });
    expect(bed.instruments.map((instrument) => instrument.assetId).sort()).toEqual([
      "vsco2ce:CelloEnsSusVib",
      "vsco2ce:CelloEnsSusVib-Quiet",
      "vsco2ce:ContrabassSusNV",
      "vsco2ce:ContrabassSusVB",
      "vsco2ce:ContrabassSusVB-Quiet",
      "vsco2ce:SViolinVib",
      "vsco2ce:SViolinVib-Quiet",
      "vsco2ce:ViolaEnsSusVib",
      "vsco2ce:ViolaEnsSusVib-Quiet",
      "vsco2ce:ViolinEnsSusVib",
      "vsco2ce:ViolinEnsSusVib-Quiet",
    ]);
    expect(
      bed.instruments.every((instrument) =>
        ["sustain", "quiet", "non-vibrato"].includes(instrument.technique ?? "")
      )
    ).toBe(true);
  });
  it("returns a rule's own preferences for a situation, first choice and documented fallback alike", () => {
    const tension = listCatalogueInstruments({ situation: "tension-tremolo" }).instruments;
    expect(tension.every((instrument) => instrument.technique === "tremolo" || instrument.technique === "sustain")).toBe(true);
    expect(tension.filter((instrument) => instrument.technique === "tremolo")).toHaveLength(5);
    expect(tension.filter((instrument) => instrument.technique === "sustain")).toHaveLength(5);
    expect(listCatalogueInstruments().instruments.some((instrument) => instrument.technique === "tremolo")).toBe(true);
  });
  it("honours a situation's register, so a walking line is not answered by a viola", () => {
    const walking = listCatalogueInstruments({ situation: "plucked-walking" }).instruments;
    expect(walking.map((instrument) => instrument.assetId)).toEqual(["vsco2ce:ContrabassPizz"]);
    expect(strings().filter((instrument) => instrument.technique === "pizzicato")).toHaveLength(5);
  });
  it("leaves non-string instruments without a technique, rather than guessing one from a name", () => {
    const nonStrings = listCatalogueInstruments().instruments.filter((instrument) => instrument.library !== "vsco2ce");
    expect(nonStrings.length).toBeGreaterThan(0);
    expect(nonStrings.every((instrument) => instrument.technique === undefined)).toBe(true);
  });
  it("reports only techniques the table declares, and reports one for every mirrored string row", () => {
    const reported = new Set(strings().map((instrument) => instrument.technique).filter((value) => value !== undefined));
    expect([...reported].sort()).toEqual(["non-vibrato", "pizzicato", "quiet", "spiccato", "sustain", "tremolo"]);
    expect(strings().filter((instrument) => instrument.technique !== undefined)).toHaveLength(26);
  });
  it("⭐ says the compass a measured program sounds, and says nothing where nothing is measured (finding D2)", () => {
    const all = listCatalogueInstruments();
    const measured = (all.instruments ?? []).find((row: { assetId: string }) => /ContrabassPizz/.test(row.assetId)) as
      | { lowestNote?: number; highestNote?: number }
      | undefined;
    expect(measured?.lowestNote, "a measured contrabass pizzicato starts at MIDI 24").toBe(24);
    expect(measured?.highestNote, "and stops at 60").toBe(60);
    const unmeasured = (all.instruments ?? []).find((row: { assetId: string }) => row.assetId === "salamander-grand") as
      | { lowestNote?: number }
      | undefined;
    expect(unmeasured, "the piano is in the catalogue").toBeTruthy();
    expect(unmeasured?.lowestNote, "no measurement, no claim").toBeUndefined();
  });
  it("⭐ exposes the shortest-sample limit beside the longest, so the risky band is machine-readable (section 6)", () => {
    const strings = (listCatalogueInstruments().instruments ?? []).filter(
      (row: { maxHeldSeconds?: number }) => row.maxHeldSeconds !== undefined
    ) as Array<{ assetId: string; maxHeldSeconds: number; safeHeldSeconds?: number }>;
    expect(strings.length, "the string programs are in the listing").toBeGreaterThan(0);
    for (const row of strings) {
      expect(row.safeHeldSeconds, `${row.assetId} carries the safe number`).toBeDefined();
      expect(row.safeHeldSeconds!, `${row.assetId}: the shortest sample cannot outlast the longest`).toBeLessThanOrEqual(row.maxHeldSeconds);
    }
  });
  it("⭐ states that no sampled program joins notes, instead of leaving legato to be guessed (section 6)", () => {
    const strings = (listCatalogueInstruments().instruments ?? []).filter(
      (row: { maxHeldSeconds?: number }) => row.maxHeldSeconds !== undefined
    ) as Array<{ assetId: string; legatoSupported?: boolean }>;
    expect(strings.length, "the string programs are in the listing").toBeGreaterThan(0);
    for (const row of strings) {
      expect(row.legatoSupported, `${row.assetId} carries the negative fact rather than silence`).toBe(false);
    }
    const notes = readFileSync(resolve(__dirname, "../../mcp/registryArrangementNotes.ts"), "utf8");
    expect(notes, "no legato flag exists, and the description says so").toMatch(/no legato flag to set/);
    expect(notes, "and names the field that carries the fact").toContain("legatoSupported: false");
  });
});
