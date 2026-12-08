import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseManifest } from "../data/sampleManifest";
const README = readFileSync("README.md", "utf8");
const manifestPath = "public/samples/manifest.json";
const manifestText = (() => {
  try {
    return readFileSync(manifestPath, "utf8");
  } catch {
    return null;
  }
})();
describe("credits coverage", () => {
  it("finds the Credits section, so the check below cannot pass for the wrong reason", () => {
    const section = README.split("## Credits")[1];
    expect(section, "README.md has no ## Credits section — the obligation has nowhere to land").toBeDefined();
    expect(README).toContain("### Redistributed by this project");
    expect(README).toContain("### Planned, not yet included");
    expect(README.split("### Planned")[1]!).toMatch(/VCSL|Salamander|Karoryfer|Virtuosity/);
  });
  it("states the rule rather than relying on whoever adds the next library to remember it", () => {
    const section = README.split("## Credits")[1]!;
    expect(section).toMatch(/bundles or redistributes/);
    expect(section).toMatch(/CC BY/);
  });
  it("credits every manifest entry whose licence requires it", () => {
    if (manifestText === null) {
      expect(README).toMatch(/None yet/);
      return;
    }
    const parsed = parseManifest(manifestText);
    expect(parsed.ok, `the manifest does not parse: ${parsed.errors.join("; ")}`).toBe(true);
    const requiring = parsed.manifest!.entries.filter(
      (entry) =>
        !entry.excludedReason &&
        typeof entry.durationSeconds === "number" &&
        entry.durationSeconds > 0 &&
        (entry.licence === "CC-BY" || entry.licence === "CC-BY-SA")
    );
    const creditsSection = README.split("### Redistributed by this project")[1]!.split("### Planned")[0]!;
    const missing = requiring.filter((entry) => {
      if (!creditsSection.includes(entry.id) && !creditsSection.includes(entry.name)) return true;
      const attribution = (entry.attribution ?? "").trim();
      if (attribution === "") return true;
      return attribution .split(/[;]/)
        .map((part) => part.trim())
        .filter((part) => part.length > 2)
        .some((part) => !creditsSection.includes(part));
    });
    expect(
      missing.map((entry) => entry.id),
      "these entries require attribution and are not credited inside the README's Credits section, with the names their licence requires"
    ).toEqual([]);
  });
});
