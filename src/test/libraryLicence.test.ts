import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { canonicalLicence, checkLibraryLicence, checkManifestLicences, requiresAttribution } from "../data/libraryLicence";
describe("library licences", () => {
  it("refuses a CC-BY library that carries no attribution", () => {
    const check = checkLibraryLicence({ id: "salamander-grand", licence: "CC-BY-4.0", sourceUrl: "https://example.org/piano" });
    expect(check.ok).toBe(false);
    expect(check.problems.join(" ")).toMatch(/requires attribution/);
  });
  it("accepts a CC0 library without attribution, because that licence asks for none", () => {
    expect(checkLibraryLicence({ id: "vsco2-ce", licence: "CC0-1.0", sourceUrl: "https://example.org/vsco" }).ok).toBe(true);
  });
  it("refuses an unknown licence, so a new library cannot slip in unlabelled", () => {
    const check = checkLibraryLicence({ id: "mystery", licence: "free-ish", sourceUrl: "https://example.org/x" });
    expect(check.ok).toBe(false);
    expect(check.problems.join(" ")).toMatch(/unknown licence/);
  });
  it("requires a source for every library, because without one the licence claim is trust rather than a check", () => {
    expect(checkLibraryLicence({ id: "x", licence: "CC0-1.0" }).problems.join(" ")).toMatch(/no source URL/);
  });
  it("reports every bad library rather than stopping at the first", () => {
    const check = checkManifestLicences([
      { id: "a", licence: "CC-BY-4.0" },
      { id: "b", licence: "CC0-1.0", sourceUrl: "https://example.org/b" },
      { id: "c", licence: "CC-BY-SA-4.0", sourceUrl: "https://example.org/c" },
    ]);
    expect(check.problems.some((problem) => problem.startsWith("a:"))).toBe(true);
    expect(check.problems.some((problem) => problem.startsWith("c:"))).toBe(true);
    expect(check.problems.some((problem) => problem.startsWith("b:"))).toBe(false);
  });
});
describe("the manifest this repository ships", () => {
  it("satisfies every licence it claims, which is the rule the two vocabularies kept breaking", () => {
    const manifest = JSON.parse(readFileSync("public/samples/manifest.json", "utf8")) as { entries: { id: string; licence: string; attribution?: string; sourceUrl?: string; excludedReason?: string }[]; };
    const shippable = manifest.entries.filter((entry) => !entry.excludedReason);
    const check = checkManifestLicences(shippable);
    expect(check.problems).toEqual([]);
    expect(check.ok).toBe(true);
    for (const entry of shippable.filter((candidate) => requiresAttribution(canonicalLicence(candidate.licence)))) {
      expect(entry.attribution, `${entry.id} needs attribution`).toBeTruthy();
    }
  });
});
