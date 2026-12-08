import { beforeEach, describe, expect, it } from "vitest";
import { createCatalogueRuntime } from "../data/sampleCatalogueRuntime";
import { sampleAssetsFromManifest } from "../data/sampleManifest";
import { mergeUserLibraries, type UserSoundLibrary } from "../data/userLibraries";
import { USER_LIBRARIES_STORAGE_KEY, changeStoredUserLibraries, readStoredUserLibraries, recordMeasuredDuration, storedUserLibraries, type LibraryStorage } from "../data/userLibraryStore";
const stub = (): LibraryStorage & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
  };
};
const library = (over: Record<string, unknown> = {}) => ({
  id: "my-strings",
  name: "My Strings",
  licence: "unknown",
  sfz: "Orchestral/Strings/My.sfz",
  repo: "someone/better-strings",
  pin: "0123456789abcdef0123456789abcdef01234567",
  durationSeconds: 12,
  ...over,
});
const MANIFEST = JSON.stringify({ version: 1, entries: [{ id: "vsco2ce", name: "VSCO 2 CE", licence: "CC0", durationSeconds: 42, instruments: [{ sfz: "Strings/Violin/Vln.sfz", name: "Violin" }], files: [] }] });
let storage: ReturnType<typeof stub>;
beforeEach(() => {
  storage = stub();
});
describe("the web registry of your own sound libraries", () => {
  it("adds one, keeps the licence as stated, and can read it back", () => {
    const added = changeStoredUserLibraries({ library: library() }, storage);
    expect(added.changed).toBe("added");
    expect(added.problems).toEqual([]);
    expect(readStoredUserLibraries(storage).libraries[0]).toMatchObject({ id: "my-strings", licence: "unknown" });
  });
  it("⭐ refuses an id the project already ships, before writing anything", () => {
    const refused = changeStoredUserLibraries({ library: library({ id: "vsco2ce" }), reservedIds: ["vsco2ce"] }, storage);
    expect(refused.changed).toBe("none");
    expect(refused.problems[0]).toContain("vsco2ce");
    expect(storage.map.has(USER_LIBRARIES_STORAGE_KEY)).toBe(false);
  });
  it("refuses a malformed entry, and a second library with an id already registered", () => {
    expect(changeStoredUserLibraries({ library: library({ licence: undefined }) }, storage).changed).toBe("none");
    expect(storage.map.has(USER_LIBRARIES_STORAGE_KEY)).toBe(false);
    changeStoredUserLibraries({ library: library() }, storage);
    const again = changeStoredUserLibraries({ library: library({ name: "Again" }) }, storage);
    expect(again.changed).toBe("none");
    expect(again.problems[0]).toContain("already registered");
    expect(readStoredUserLibraries(storage).libraries).toHaveLength(1);
  });
  it("removes what was added, and says so when there is nothing to remove", () => {
    changeStoredUserLibraries({ library: library() }, storage);
    const removed = changeStoredUserLibraries({ remove: "my-strings" }, storage);
    expect(removed.changed).toBe("removed");
    expect(readStoredUserLibraries(storage).libraries).toEqual([]);
    const missing = changeStoredUserLibraries({ remove: "my-strings" }, storage);
    expect(missing.changed).toBe("none");
    expect(missing.problems[0]).toContain("no library with the id");
  });
  it("reports storage it cannot reach rather than pretending nothing is registered", () => {
    const read = readStoredUserLibraries(null);
    expect(read.storageAvailable).toBe(false);
    expect(read.problems[0]).toContain("cannot store");
    expect(changeStoredUserLibraries({ library: library() }, null).changed).toBe("none");
  });
  it("⭐ puts a registered library into the catalogue at load, through the same merge the MCP surface uses", async () => {
    changeStoredUserLibraries({ library: library() }, storage);
    window.localStorage.setItem(USER_LIBRARIES_STORAGE_KEY, JSON.stringify(storedUserLibraries(storage)));
    const runtime = createCatalogueRuntime({
      root: "https://mirror.invalid",
      manifestUrl: "/samples/manifest.json",
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => MANIFEST }),
    });
    const { assets, problems } = await runtime.load();
    const ids = assets.map((asset) => asset.assetId);
    expect(ids).toContain("vsco2ce:Vln");
    expect(ids.some((id) => id.startsWith("my-strings:"))).toBe(true);
    expect(problems).toEqual([]);
    window.localStorage.removeItem(USER_LIBRARIES_STORAGE_KEY);
  });
  it("does not invent a library when none is registered, so the wiring is not doing something else", async () => {
    window.localStorage.removeItem(USER_LIBRARIES_STORAGE_KEY);
    const runtime = createCatalogueRuntime({
      root: "https://mirror.invalid",
      manifestUrl: "/samples/manifest.json",
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => MANIFEST }),
    });
    const { assets } = await runtime.load();
    expect(assets.map((asset) => asset.assetId)).toEqual(["vsco2ce:Vln"]);
  });
});
describe("measuring a library's duration", () => {
  const catalogueIdsFor = (libraries: UserSoundLibrary[]): string[] => {
    const merged = mergeUserLibraries({ version: 1, entries: [] }, libraries);
    return sampleAssetsFromManifest(merged.manifest, "https://mirror.invalid").assets.map((asset) => asset.assetId);
  };
  it("⭐ turns an excluded library into a catalogue entry, and says the number was measured", () => {
    const registered = changeStoredUserLibraries({ library: library({ durationSeconds: undefined }) }, storage);
    const before = registered.libraries;
    expect(before[0]!.durationSeconds).toBeUndefined();
    expect(catalogueIdsFor(before)).toEqual([]);
    const measured = recordMeasuredDuration("my-strings", 3.5, storage);
    expect(measured.changed).toBe("measured");
    expect(measured.problems).toEqual([]);
    expect(measured.libraries[0]).toMatchObject({ durationSeconds: 3.5, durationSource: "measured" });
    expect(catalogueIdsFor(measured.libraries)).toEqual(["my-strings:My"]);
    expect(readStoredUserLibraries(storage).libraries[0]).toMatchObject({ durationSeconds: 3.5, durationSource: "measured" });
  });
  it("keeps a stated duration distinguishable from a measured one", () => {
    changeStoredUserLibraries({ library: library({ durationSeconds: 12 }) }, storage);
    expect(readStoredUserLibraries(storage).libraries[0]!.durationSource).toBe("stated");
    const measured = recordMeasuredDuration("my-strings", 2, storage);
    expect(measured.libraries[0]).toMatchObject({ durationSeconds: 2, durationSource: "measured" });
  });
  it("refuses a measurement that produced nothing, and writes nothing", () => {
    changeStoredUserLibraries({ library: library({ durationSeconds: undefined }) }, storage);
    const before = JSON.stringify(storage.map.get("groove_sample_libraries_v1"));
    for (const nonsense of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const refused = recordMeasuredDuration("my-strings", nonsense, storage);
      expect(refused.changed).toBe("none");
      expect(refused.problems.join(" ")).toContain("not a length");
    }
    expect(JSON.stringify(storage.map.get("groove_sample_libraries_v1"))).toBe(before);
    expect(readStoredUserLibraries(storage).libraries[0]!.durationSeconds).toBeUndefined();
  });
  it("refuses to measure a library that is not registered, rather than inventing one", () => {
    const missing = recordMeasuredDuration("nope", 3, storage);
    expect(missing.changed).toBe("none");
    expect(missing.problems[0]).toContain("no library with the id");
    expect(storage.map.size).toBe(0);
  });
});
