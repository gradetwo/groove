import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseManifest } from "../data/sampleManifest";
const shipped = JSON.parse(readFileSync("public/samples/manifest.json", "utf8"));
describe("the manifest this repository ships", () => {
  it("parses, and still names exactly the libraries that were surveyed", () => {
    const parsed = parseManifest(JSON.stringify(shipped));
    expect(parsed.ok, parsed.errors.join("; ")).toBe(true);
    const ids = parsed.manifest!.entries.map((entry) => entry.id);
    expect(ids).toEqual(expect.arrayContaining(["virtuosity-drums-basic", "salamander-grand"]));
  });
  it("keeps the measured instrument's figures exactly as the mirror produced them", () => {
    const entry = parseManifest(JSON.stringify(shipped)).manifest!.entries.find((candidate) => candidate.id === "virtuosity-drums-basic")!;
    expect(entry.files.map((file) => file.path)).toContain("Programs/01-basic-kit.sfz");
    expect(entry.files.length).toBeGreaterThan(1659);
    expect(entry.durationSeconds).toBeCloseTo(14.529542, 6);
    expect(entry.pin).toBe("9f04cf9a7345");
    expect(entry.licence).toBe("CC0");
    const incomplete = entry.files.filter((file) => !/^[0-9a-f]{64}$/.test(file.sha256 ?? "") || !(typeof file.bytes === "number" && file.bytes > 0));
    expect(incomplete.map((file) => file.path)).toEqual([]);
  });
  it("keeps the surveyed total, which is what a program costs rather than what the library weighs", () => {
    const entry = parseManifest(JSON.stringify(shipped)).manifest!.entries.find((candidate) => candidate.id === "virtuosity-drums-basic")!;
    const gigabytes = entry.files.reduce((sum, file) => sum + (file.bytes ?? 0), 0) / 1e9;
    expect(gigabytes).toBeGreaterThan(0.44);
    expect(gigabytes).toBeLessThan(0.45);
  });
  it("leaves the second entry honestly incomplete, because nothing has been mirrored for it", () => {
    const salamander = parseManifest(JSON.stringify(shipped)).manifest!.entries.find((candidate) => candidate.id === "salamander-grand")!;
    expect(salamander.licence).toBe("CC-BY");
    expect(salamander.attribution).toContain("Alexander Holm");
    expect(salamander.durationSeconds).toBeGreaterThan(0);
  });
});
