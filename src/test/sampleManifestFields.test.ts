import { describe, expect, it } from "vitest";
import { parseManifest, sampleAssetsFromManifest } from "../data/sampleManifest";
const MANIFEST = JSON.stringify({
  version: 1,
  entries: [
    {
      id: "shipped",
      name: "A shipped library",
      licence: "CC-BY",
      attribution: "Someone, CC-BY",
      durationSeconds: 42,
      durationSource: "stated",
      sourceUrl: "https://example.invalid/shipped",
      mirroredAt: "2026-10-01T00:00:00Z",
      instruments: [{ sfz: "Lib/Sus.sfz", name: "Sus" }],
      files: [],
    },
  ],
});
const only = () => {
  const parsed = parseManifest(MANIFEST);
  expect(parsed.ok).toBe(true);
  const entry = parsed.manifest!.entries[0]!;
  return entry;
};
describe("what the manifest parser carries through", () => {
  it("⭐ keeps sourceUrl, mirroredAt and durationSource, which it once dropped in silence", () => {
    const entry = only();
    expect(entry.sourceUrl).toBe("https://example.invalid/shipped");
    expect(entry.mirroredAt).toBe("2026-10-01T00:00:00Z");
    expect(entry.durationSource).toBe("stated");
    expect(entry.durationSeconds).toBe(42);
  });
  it("keeps the licence a caller needs in order to know attribution is owed", () => {
    const entry = only();
    expect(entry.licence).toBe("CC-BY");
    expect(entry.sourceUrl).toBeDefined();
  });
  it("still produces a catalogue asset from that entry, so the fields are not carried into a dead end", () => {
    const parsed = parseManifest(MANIFEST);
    const { assets, problems } = sampleAssetsFromManifest(parsed.manifest!, "https://mirror.invalid");
    expect(problems).toEqual([]);
    expect(assets.map((asset) => asset.assetId)).toEqual(["shipped:Sus"]);
    expect(assets[0]!.seconds).toBe(42);
  });
});
