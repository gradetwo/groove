import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { catalogueFromManifestText } from "../data/sampleCatalogue";
import { ALL_SAMPLED_INSTRUMENTS } from "../data/sampledInstruments";
const MANIFEST_PATH = "public/samples/manifest.json";
const MANIFEST_TEXT = readFileSync(MANIFEST_PATH, "utf8");
const MANIFEST = JSON.parse(MANIFEST_TEXT) as { entries: { id: string; files: { path: string; bytes: number }[] }[]; };
const bytesOf = (id: string): number =>
  (MANIFEST.entries.find((entry) => entry.id === id)?.files ?? []).reduce((sum, file) => sum + file.bytes, 0);
const REMOVED = [{ id: "freepats-tubular-bells1", files: 33, bytes: 16_551_617 }, { id: "gregsullivan-e-pianos", files: 177, bytes: 21_484_144 }] as const;
const KEPT = [
  { id: "freepats-drawbar-organ", instrument: "m1_organ", assetId: "freepats-drawbar-organ", files: 18, bytes: 6_505_808 },
  { id: "freepats-percussive-organ", instrument: "organ_lead", assetId: "freepats-percussive-organ", files: 34, bytes: 14_548_534 },
  { id: "freepats-fsbs-dist2", instrument: "distorted_guitar", assetId: "freepats-fsbs-dist2", files: 125, bytes: 136_921_363 },
  { id: "freepats-button-accordion-hn", instrument: "accordion_lead", assetId: "freepats-button-accordion-hn", files: 37, bytes: 4_470_533 },
] as const;
describe("the two libraries removed on 2026-10-03", () => {
  it("are not in the manifest any more — not as an entry, and not as a substring", () => {
    const ids = MANIFEST.entries.map((entry) => entry.id);
    for (const { id } of REMOVED) {
      expect(ids, `${id} is back in the manifest; its bytes are no longer on the mirror`).not.toContain(id);
      expect(MANIFEST_TEXT, `${id} is still written somewhere in ${MANIFEST_PATH}`).not.toContain(id);
    }
  });
  it("leaves the manifest at 32 entries and 315 program-level assets", () => {
    expect(MANIFEST.entries).toHaveLength(32);
    const assets = catalogueFromManifestText(MANIFEST_TEXT, "").assets;
    expect(assets).toHaveLength(315);
  });
  it("names neither library in any palette row, so no lane points at a recording that is gone", () => {
    const removedPrefixes = REMOVED.map(({ id }) => `${id}:`);
    const pointing = ALL_SAMPLED_INSTRUMENTS.filter((row) =>
      removedPrefixes.some((prefix) => row.assetId.startsWith(prefix) || row.assetId === prefix.slice(0, -1)),
    );
    expect(pointing.map((row) => `${row.instrument} → ${row.assetId}`)).toEqual([]);
  });
});
describe("the four libraries the keep-list names", () => {
  it("are still in the manifest, with the same files and the same bytes", () => {
    for (const { id, files, bytes } of KEPT) {
      const entry = MANIFEST.entries.find((candidate) => candidate.id === id);
      expect(entry, `${id} was removed, but ${id} is the recording four palette rows depend on`).toBeDefined();
      expect(entry!.files, `${id} changed size — the mirror and the manifest would disagree`).toHaveLength(files);
      expect(bytesOf(id), `${id} changed byte count`).toBe(bytes);
    }
  });
  it("are still the recording their palette row names", () => {
    for (const { instrument, assetId } of KEPT) {
      const rows = ALL_SAMPLED_INSTRUMENTS.filter((row) => row.instrument === instrument);
      expect(rows.length, `no row plays ${instrument}`).toBeGreaterThan(0);
      expect(
        rows.map((row) => row.assetId),
        `${instrument} no longer resolves to ${assetId}`,
      ).toContain(assetId);
    }
  });
  it("leaves the four instruments themselves declared, so the check above is not vacuous", () => {
    for (const { instrument } of KEPT) {
      const assetIds = ALL_SAMPLED_INSTRUMENTS.filter((row) => row.instrument === instrument).map((row) => row.assetId);
      expect(new Set(assetIds).size, `${instrument} names more than one asset — this assumption is stale`).toBe(1);
    }
  });
});
