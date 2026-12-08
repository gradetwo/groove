import { describe, expect, it } from "vitest";
import { mergeUserLibraries, parseUserLibraries, type UserSoundLibrary } from "../data/userLibraries";
import { sampleAssetsFromManifest, type SampleManifest } from "../data/sampleManifest";
const builtIn = (): SampleManifest => ({
  version: 1,
  entries: [
    {
      id: "vsco2ce",
      name: "VSCO 2 CE",
      licence: "CC0",
      durationSeconds: 42,
      instruments: [{ sfz: "Strings/Violin Section/susVib/VlnEns_susVib_B2_v2.sfz", name: "ViolinEnsSusVib" }],
      files: [],
    },
  ],
});
const library = (over: Partial<UserSoundLibrary> = {}): UserSoundLibrary => ({
  id: "my-strings",
  name: "My Strings",
  licence: "unknown",
  sfz: "Orchestral/Strings/susVib/MyEnsSusVib.sfz",
  repo: "someone/better-strings",
  pin: "0123456789abcdef0123456789abcdef01234567",
  sourceUrl: "https://example.invalid/better-strings",
  durationSeconds: 12.5,
  ...over,
});
describe("a creator's own sound library", () => {
  it("gets its asset ids from the same function the built-ins go through", () => {
    const before = sampleAssetsFromManifest(builtIn(), "https://mirror.invalid");
    const merged = mergeUserLibraries(builtIn(), [library()]);
    const after = sampleAssetsFromManifest(merged.manifest, "https://mirror.invalid");
    expect(before.assets.map((asset) => asset.assetId)).toEqual(["vsco2ce:VlnEns-susVib-B2-v2"]);
    expect(after.assets.map((asset) => asset.assetId)).toContain("my-strings:MyEnsSusVib");
    expect(merged.added).toEqual(["my-strings"]);
    expect(merged.problems).toEqual([]);
  });
  it("refuses a library that would take a built-in's id, and says why", () => {
    const merged = mergeUserLibraries(builtIn(), [library({ id: "vsco2ce" })]);
    expect(merged.added).toEqual([]);
    expect(merged.problems).toHaveLength(1);
    expect(merged.problems[0]).toContain("vsco2ce");
    expect(merged.problems[0]).toContain("existing projects");
    const assets = sampleAssetsFromManifest(merged.manifest, "https://mirror.invalid");
    expect(assets.assets).toHaveLength(1);
  });
  it("keeps the licence as stated, including unknown, rather than defaulting it", () => {
    const merged = mergeUserLibraries(builtIn(), [library({ licence: "unknown" })]);
    const entry = merged.manifest.entries.find((row) => row.id === "my-strings");
    expect(entry?.licence).toBe("unknown");
    expect(entry?.attribution).toBeUndefined();
  });
  it("⭐ excludes a library nobody has measured, with the reason attached, rather than inventing a duration", () => {
    const merged = mergeUserLibraries(builtIn(), [library({ durationSeconds: undefined })]);
    expect(merged.added).toEqual(["my-strings"]);
    const entry = merged.manifest.entries.find((row) => row.id === "my-strings");
    expect(entry?.excludedReason).toContain("no duration has been measured");
    expect(entry?.durationSeconds).toBeUndefined();
    const assets = sampleAssetsFromManifest(merged.manifest, "https://mirror.invalid");
    expect(assets.assets.map((asset) => asset.assetId)).toEqual(["vsco2ce:VlnEns-susVib-B2-v2"]);
  });
  it("⭐ records where the duration came from, so a lower bound cannot pass for a total", () => {
    const stated = parseUserLibraries([library({ durationSeconds: 5 })]);
    expect(stated.problems).toEqual([]);
    expect(stated.libraries[0]!.durationSource).toBe("stated");
    const measured = parseUserLibraries([library({ durationSeconds: 5, durationSource: "measured" })]);
    expect(measured.libraries[0]!.durationSource).toBe("measured");
    const merged = mergeUserLibraries(builtIn(), measured.libraries);
    const entry = merged.manifest.entries.find((row) => row.id === "my-strings");
    expect(entry?.durationSource).toBe("measured");
    expect(entry?.durationSeconds).toBe(5);
    const bogus = [{ ...library({ durationSeconds: 5 }), durationSource: "guessed" }];
    expect(parseUserLibraries(bogus).problems[0]).toContain("durationSource");
    expect(parseUserLibraries([library({ durationSeconds: undefined, durationSource: "measured" })]).problems[0]).toContain("means nothing without one");
  });
  it("reads a stored list totally: every input yields libraries or a problem, never a throw", () => {
    expect(parseUserLibraries("")).toEqual({ libraries: [], problems: [] });
    expect(parseUserLibraries(undefined)).toEqual({ libraries: [], problems: [] });
    expect(parseUserLibraries("not json").problems[0]).toContain("not valid JSON");
    expect(parseUserLibraries({ nope: true }).problems[0]).toContain("expected a list");
    expect(parseUserLibraries([{ id: "x" }]).problems[0]).toContain("needs a name");
    expect(parseUserLibraries([{ id: "x", name: "X" }]).problems[0]).toContain("unknown");
    expect(parseUserLibraries([{ id: "x", name: "X", licence: "MIT", sfz: "a.sfz" }]).problems[0]).toContain("licence must be");
    expect(parseUserLibraries([{ id: "x", name: "X", licence: "CC0" }]).problems[0]).toContain("needs an sfz");
    expect(parseUserLibraries([{ id: "has space", name: "X", licence: "CC0", sfz: "a.sfz" }]).problems[0]).toContain("letters, digits");
    const both = parseUserLibraries([{ id: "a", name: "A", licence: "CC0", sfz: "a.sfz" }, { id: "a", name: "A again", licence: "CC0", sfz: "a.sfz" }]);
    expect(both.libraries).toHaveLength(1);
    expect(both.problems[0]).toContain("share this id");
    const good = parseUserLibraries(JSON.stringify([library()]));
    expect(good.problems).toEqual([]);
    expect(good.libraries[0]!.id).toBe("my-strings");
    expect(good.libraries[0]!.pin).toBe("0123456789abcdef0123456789abcdef01234567");
  });
});
