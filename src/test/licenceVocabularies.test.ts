import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import { parseManifest, LICENCES, type SampleLicence, type SampleManifestEntry } from "../data/sampleManifest";
import { checkLibraryLicence, requiresAttribution } from "../data/libraryLicence";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const shipped = JSON.parse(readFileSync(path.join(ROOT, "public", "samples", "manifest.json"), "utf8")) as { entries: SampleManifestEntry[]; };
function entryWithLicence(licence: SampleLicence): SampleManifestEntry {
  return { ...shipped.entries[0], id: "licence-probe", licence };
}
function libraryEntry(licence: string) {
  return { id: "licence-probe", licence, sourceUrl: "https://example.test/library", attribution: "an author" };
}
const NOT_MIRRORABLE = "unknown";
describe("the licence vocabularies", () => {
  it("parses a public-domain manifest entry, which is the value that used to be unwritable", () => {
    const result = parseManifest(JSON.stringify({ version: 1, entries: [entryWithLicence("public-domain")] }));
    expect(result.errors, `public-domain must be spellable in a manifest: ${result.errors.join("; ")}`).toEqual([]);
    expect(result.ok).toBe(true);
  });
  it("walks every mirrorable licence the manifest can spell through the library checker", () => {
    const unknown: string[] = [];
    for (const licence of LICENCES) {
      if (licence === NOT_MIRRORABLE) continue;
      const verdict = checkLibraryLicence(libraryEntry(licence));
      if (!verdict.ok) unknown.push(`${licence} → ${verdict.problems.join("; ")}`);
    }
    expect(unknown, "these manifest licences are not ones the library checker knows how to satisfy").toEqual([]);
  });
  it("keeps the one allowed failure failing, and does not let it spread to the value that was just added", () => {
    expect(checkLibraryLicence(libraryEntry(NOT_MIRRORABLE)).ok, "unknown is not a licence to mirror under").toBe(false);
    expect(checkLibraryLicence(libraryEntry("public-domain")).ok, "public-domain asks nothing, so nothing can be unmet").toBe(true);
    expect(requiresAttribution("public-domain")).toBe(false);
  });
  it("parses the shipped manifest and clears every entry it declares", () => {
    const text = readFileSync(path.join(ROOT, "public", "samples", "manifest.json"), "utf8");
    const parsed = parseManifest(text);
    expect(parsed.errors, `the shipped manifest must parse: ${parsed.errors.slice(0, 3).join("; ")}`).toEqual([]);
    for (const entry of shipped.entries) {
      const verdict = checkLibraryLicence({ id: entry.id, licence: entry.licence, sourceUrl: entry.sourceUrl ?? "", attribution: entry.attribution });
      expect(verdict.problems, `${entry.id} (${entry.licence}) must clear the library checker`).toEqual([]);
    }
  });
});
