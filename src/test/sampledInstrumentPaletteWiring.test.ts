import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { ALL_SAMPLED_INSTRUMENTS, SAMPLED_INSTRUMENTS, SAMPLED_INSTRUMENT_GAPS, SAMPLED_INSTRUMENT_SYNTHS, SAMPLED_TECHNIQUE_INSTRUMENTS, sampledAssetForLane, sampledInstrumentFor } from "../data/sampledInstruments";
import { ALL_GENRES } from "../data/genres/index";
import { catalogueFromManifestText } from "../data/sampleCatalogue";
function shippedCatalogue() {
  const text = readFileSync("public/samples/manifest.json", "utf8");
  return catalogueFromManifestText(text, "").assets;
}
function genreInstrumentNames(): string[] {
  const names = new Set<string>();
  for (const genre of ALL_GENRES) {
    for (const track of genre.sequencer_pattern.tracks) names.add(track.instrument);
  }
  return [...names].sort();
}
const MOVED_ROWS = [
  { instrument: "sax_lead", library: "mtg-solo-sax", assetId: "mtg-solo-sax:MTG-Tenor-Sax", oldAssetId: "vcsl:Tenor-Saxophone-Keyswitch" },
  { instrument: "walking_upright", library: "dsmolken-double-bass", assetId: "dsmolken-double-bass:d-smolken-rubner-bass-pizz", oldAssetId: "karoryfer-meatbass:pizz-basic" },
  { instrument: "pick_bass", library: "karoryfer-pastabass", assetId: "karoryfer-pastabass", oldAssetId: "freepats-electric-bass-yr:PickedBassYR-20190930" },
] as const;
const HELD_ROWS = [
  { instrument: "strings_lead", assetId: "vsco2ce:ViolinEnsSusVib" },
  { instrument: "bell_lead", assetId: "vcsl:Tubular-Bells-1" },
  { instrument: "vibraphone", assetId: "vcsl:Vibraphone-Keyswitch" },
  { instrument: "marimba_lead", assetId: "vcsl:Marimba" },
  { instrument: "rhodes_ep", assetId: "jlearman-jrhodes3c:jRhodes-both-looped" },
  { instrument: "finger_bass", assetId: "karoryfer-black-and-blue-basses:05-darkblack-pluck" },
  { instrument: "flute_lead", assetId: "vsco2ce:FluteSusVib" },
] as const;
const FOREIGN_LIBRARIES = [
  "karoryfer-bigcat-cello", // a solo cello, not the string ensemble
  "jlearman-steel-drum", // a steel drum, not a bell, a vibraphone or a marimba
  "cithara-barbarica",
  "hungarian-zither",
  "ganjo",
  "aliexpress-erhu",
  "karoryfer-cowsynth",
  "karoryfer-squidpipes",
  "karoryfer-272-merry-orks",
  "karoryfer-bear-sax",
  "karoryfer-big-rusty-drums",
  "body-percussion",
] as const;
function libraryOf(assetId: string): string {
  return assetId.includes(":") ? assetId.split(":")[0]! : assetId;
}
describe("the palette row each of the seventeen new libraries was wired into", () => {
  it("moves the three rows onto the library they were moved to, and nowhere else", () => {
    for (const row of MOVED_ROWS) {
      const chosen = sampledInstrumentFor(row.instrument);
      expect(chosen, `${row.instrument} must still have a row`).toBeDefined();
      expect(chosen?.assetId, `${row.instrument} must name ${row.assetId}`).toBe(row.assetId);
      expect(chosen?.assetId, `${row.instrument} must not be back on ${row.oldAssetId}`).not.toBe(row.oldAssetId);
      expect(libraryOf(chosen!.assetId), `${row.instrument} must point into ${row.library}`).toBe(row.library);
    }
  });
  it("reaches the moved asset through the one entry point the engine consults, not only through the table", () => {
    expect(sampledAssetForLane({ track_id: "lead", instrument: "sax_lead" })).toBe("mtg-solo-sax:MTG-Tenor-Sax");
    expect(sampledAssetForLane({ track_id: "bass", instrument: "walking_upright" })).toBe("dsmolken-double-bass:d-smolken-rubner-bass-pizz");
  });
  it("names an asset the shipped manifest really declares, so the row cannot silently never fire", () => {
    const known = new Set(shippedCatalogue().map((asset) => asset.assetId));
    for (const row of MOVED_ROWS) {
      expect(known.has(row.assetId), `${row.instrument} → ${row.assetId} is not declared by the shipped manifest`).toBe(true);
    }
  });
  it("leaves every deliberate non-move on the library it named, whatever the new catalogue offers", () => {
    for (const row of HELD_ROWS) {
      expect(sampledInstrumentFor(row.instrument)?.assetId, `${row.instrument} must stay on ${row.assetId}`).toBe(row.assetId);
    }
    const held = new Set<string>(HELD_ROWS.map((row) => row.instrument));
    for (const moved of MOVED_ROWS) expect(held.has(moved.instrument)).toBe(false);
  });
  it("seats none of the libraries whose instrument is not a written name, on any row", () => {
    const forbidden = new Set<string>(FOREIGN_LIBRARIES);
    const offenders = SAMPLED_INSTRUMENTS.filter((row) => forbidden.has(libraryOf(row.assetId))).map(
      (row) => `${row.instrument} → ${row.assetId}`
    );
    expect(
      offenders,
      `these rows approximate a written name with a different instrument: ${offenders.join(", ")}`
    ).toEqual([]);
  });
  it("keeps the 22 / 37 / 2 partition of the sixty-one distinct names, counted by name and not by row", () => {
    const names = genreInstrumentNames();
    expect(names.length, "the genre data must still write sixty-one distinct instrument names").toBe(61);
    expect(SAMPLED_INSTRUMENTS.length, "twenty-two written names are mapped to a recording").toBe(22);
    expect(Object.keys(SAMPLED_INSTRUMENT_GAPS).length, "two names are stated gaps").toBe(2);
    expect(SAMPLED_INSTRUMENT_SYNTHS.length, "thirty-seven names are synthesisers by definition").toBe(37);
    const classified = new Set<string>([
      ...SAMPLED_INSTRUMENTS.map((row) => row.instrument),
      ...Object.keys(SAMPLED_INSTRUMENT_GAPS),
      ...SAMPLED_INSTRUMENT_SYNTHS,
    ]);
    expect(names.filter((name) => !classified.has(name))).toEqual([]);
    expect(classified.size).toBe(61);
    expect(ALL_SAMPLED_INSTRUMENTS.length).toBe(SAMPLED_INSTRUMENTS.length + SAMPLED_TECHNIQUE_INSTRUMENTS.length);
    expect(SAMPLED_TECHNIQUE_INSTRUMENTS.length).toBeGreaterThan(0);
  });
});
