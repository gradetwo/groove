import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { mirrorSfzUrl, parseManifest, sampleAssetsFromManifest, shippableEntries } from "../data/sampleManifest";
const manifest = (entries: unknown) => JSON.stringify({ version: 1, entries });
describe("parseManifest", () => {
  it("accepts a well-formed manifest and reports what it holds", () => {
    const result = parseManifest(
      manifest([
        { id: "vcsl-piano", name: "VCSL Piano", licence: "CC0", prefix: "vcsl/", sfz: "piano.sfz", files: [{ path: "piano.sfz", bytes: 120 }], needs: ["lokey", "hikey", "pitch_keycenter"] },
      ])
    );
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.manifest!.entries[0]).toMatchObject({ id: "vcsl-piano", licence: "CC0" });
    expect(result.manifest!.entries[0]!.needs).toEqual(["lokey", "hikey", "pitch_keycenter"]);
  });
  it("refuses a duplicate id, because resolution would otherwise be a coin toss", () => {
    const result = parseManifest(manifest([{ id: "same", name: "A", licence: "CC0", files: [] }, { id: "same", name: "B", licence: "CC0", files: [] }]));
    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toMatch(/duplicate id "same"/);
  });
  it("requires attribution for a licence that demands it, and does not for one that does not", () => {
    const missing = parseManifest(manifest([{ id: "salamander", name: "Salamander", licence: "CC-BY", files: [] }]));
    expect(missing.ok).toBe(false);
    expect(missing.errors.join("\n")).toMatch(/licence CC-BY requires attribution/);
    const withAttribution = parseManifest(
      manifest([
        { id: "salamander", name: "Salamander", licence: "CC-BY", attribution: "Chisato Yamauchi; Alexander Holm", files: [] },
        { id: "drums", name: "Virtuosity Drums", licence: "CC0", files: [] },
      ])
    );
    expect(withAttribution.ok).toBe(true);
  });
  it("reports every problem at once rather than stopping at the first", () => {
    const result = parseManifest(manifest([{ name: "no id", licence: "nonsense", files: "not an array" }, { id: "x", licence: "CC-BY", files: [] }]));
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBeGreaterThan(1);
    expect(result.errors.some((message) => message.includes("entries[0]"))).toBe(true);
    expect(result.errors.some((message) => message.includes("entries[1]"))).toBe(true);
  });
  it("treats a broken file as a reported error rather than as an empty manifest", () => {
    expect(parseManifest("{ not json").ok).toBe(false);
    expect(parseManifest("{ not json").errors[0]).toMatch(/not valid JSON/);
    expect(parseManifest(JSON.stringify({ version: 2, entries: [] })).errors.join()).toMatch(/version must be 1/);
    expect(parseManifest(JSON.stringify({ version: 1 })).errors.join()).toMatch(/no entries array/);
  });
  it("separates what ships from what is deliberately excluded, and resolves a mirror URL", () => {
    const parsed = parseManifest(
      manifest([
        { id: "vcsl", name: "VCSL", licence: "CC0", prefix: "vcsl", sfz: "piano.sfz", files: [] },
        { id: "vsco2", name: "VSCO 2 CE", licence: "CC-Sampling-Plus", attribution: "Sonatina Symphonic Orchestra (Mattias Westlund), CC Sampling Plus 1.0", files: [], excludedReason: "this project chose not to redistribute this one (fixture)" },
        { id: "samples-only", name: "Just samples", licence: "CC0", files: [] },
      ])
    ).manifest!;
    expect(shippableEntries(parsed).map((entry) => entry.id)).toEqual(["vcsl", "samples-only"]);
    expect(mirrorSfzUrl(parsed, "vcsl", "https://cdn.example/samples/")).toBe("https://cdn.example/samples/vcsl/piano.sfz");
    expect(mirrorSfzUrl(parsed, "samples-only", "https://cdn.example")).toBeUndefined();
    expect(mirrorSfzUrl(parsed, "nope", "https://cdn.example")).toBeUndefined();
  });
});
describe("sampleAssetsFromManifest", () => {
  const root = "https://cdn.example/samples";
  it("turns a shippable instrument into a catalogue entry whose sfz url is resolved against the mirror", async () => {
    const { sampleAssetsFromManifest } = await import("../data/sampleManifest");
    const parsed = parseManifest(
      manifest([
        { id: "vcsl-piano", name: "VCSL Piano", licence: "CC0", prefix: "vcsl", sfz: "piano.sfz", durationSeconds: 3.5, files: [] },
        { id: "riser", name: "Riser", licence: "CC0", durationSeconds: 2, files: [] },
      ])
    ).manifest!;
    const { assets, problems } = sampleAssetsFromManifest(parsed, root);
    expect(problems).toEqual([]);
    expect(assets.map((asset) => asset.assetId)).toEqual(["vcsl-piano", "riser"]);
    expect(assets[0]!.sfz).toEqual({ url: "https://cdn.example/samples/vcsl/piano.sfz", path: "piano.sfz" });
    expect(assets[1]!.sfz).toBeUndefined();
    expect(assets[0]!.seconds).toBe(3.5);
  });
  it("skips an excluded entry silently and an unmeasured one loudly, because the two are different facts", async () => {
    const { sampleAssetsFromManifest } = await import("../data/sampleManifest");
    const parsed = parseManifest(
      manifest([
        { id: "vsco2", name: "VSCO 2 CE", licence: "CC-Sampling-Plus", attribution: "Sonatina Symphonic Orchestra (Mattias Westlund), CC Sampling Plus 1.0", files: [], excludedReason: "excluded here, so its missing duration does not matter" },
        { id: "unmeasured", name: "Not measured yet", licence: "CC0", files: [] },
      ])
    ).manifest!;
    const { assets, problems } = sampleAssetsFromManifest(parsed, root);
    expect(assets).toEqual([]);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/"unmeasured" is not in the catalogue: the manifest gives no durationSeconds/);
  });
  it("reports the gap in the manifest this repository actually ships, instead of inventing a duration", async () => {
    const { sampleAssetsFromManifest } = await import("../data/sampleManifest");
    const shipped = JSON.parse(readFileSync("public/samples/manifest.json", "utf8"));
    const parsed = parseManifest(JSON.stringify(shipped));
    expect(parsed.ok, parsed.errors.join("; ")).toBe(true);
    const { assets, problems } = sampleAssetsFromManifest(parsed.manifest!, root);
    expect(assets.map((asset) => asset.assetId)).toContain("virtuosity-drums-basic");
    const instrument = assets.find((asset) => asset.assetId === "virtuosity-drums-basic")!;
    expect(instrument.sfz?.url).toBe("https://raw.githubusercontent.com/sfzinstruments/virtuosity_drums/9f04cf9a7345/Programs/01-basic-kit.sfz");
    expect(instrument.sfz?.fallbackUrl).toMatch(/\/virtuosity-drums\/Programs\/01-basic-kit\.sfz$/);
    expect(instrument.seconds).toBeCloseTo(14.529542, 6);
    const declared = (shipped.entries as Array<{ id: string; sfz?: string; archive?: unknown; durationSeconds?: number }>)
      .filter((entry) => Boolean(entry.sfz || entry.archive) && entry.durationSeconds === undefined)
      .map((entry) => entry.id);
    const reported = [...new Set(problems.flatMap((problem) => { const match = /^"([^"]+)"/.exec(problem); return match ? [match[1]!] : []; }))];
    expect(reported.sort()).toEqual(declared.sort());
    const shippedEntries = parsed.manifest!.entries.filter((entry) => !entry.excludedReason);
    const withoutDuration = shippedEntries.filter((entry) => typeof entry.durationSeconds !== "number");
    expect(shippedEntries.length).toBeGreaterThan(0);
    expect(problems).toHaveLength(withoutDuration.length);
    for (const entry of withoutDuration) expect(problems.join("\n")).toContain(entry.id);
    for (const entry of shippedEntries.filter((entry) => typeof entry.durationSeconds === "number")) {
      expect(problems.join("\n"), `${entry.id} has a measured duration and must not be reported as a gap`).not.toContain(entry.id);
    }
  });
});
describe("the manifest validates its own promises", () => {
  it("requires a path and sane bytes and hashes for every file", () => {
    const bad = parseManifest(manifest([{ id: "x", name: "X", licence: "CC0", files: [{ bytes: 10 }, { path: "a.wav", bytes: -5 }, { path: "b.wav", sha256: "abc" }] }]));
    expect(bad.ok).toBe(false);
    const messages = bad.errors.join("\n");
    expect(messages).toMatch(/files\[0\]: path is required/);
    expect(messages).toMatch(/bytes must be a number of zero or more/);
    expect(messages).toMatch(/sha256 must be 64 lower-case hex characters/);
  });
  it("accepts a file of zero bytes, because zero is a size rather than a missing one", () => {
    const parsed = parseManifest(manifest([{ id: "x", name: "X", licence: "CC0", files: [{ path: "note.txt", bytes: 0 }] }]));
    expect(parsed.ok, parsed.errors.join("; ")).toBe(true);
  });
  it("accepts a well-formed file list and refuses a duration that is not positive", () => {
    const good = parseManifest(manifest([{ id: "x", name: "X", licence: "CC0", durationSeconds: 1.9, files: [{ path: "a.wav", bytes: 93103, sha256: "a".repeat(64) }] }]));
    expect(good.ok, good.errors.join("; ")).toBe(true);
    const zero = parseManifest(manifest([{ id: "x", name: "X", licence: "CC0", durationSeconds: 0, files: [] }]));
    expect(zero.ok).toBe(false);
    expect(zero.errors.join("\n")).toMatch(/durationSeconds must be a positive number/);
  });
});
describe("catalogueFromManifestText", () => {
  it("returns the assets a valid manifest describes, resolved against the mirror", async () => {
    const { catalogueFromManifestText } = await import("../data/sampleCatalogue");
    const text = manifest([{ id: "kit", name: "Kit", licence: "CC0", prefix: "kit", sfz: "Programs/kit.sfz", durationSeconds: 2.5, files: [{ path: "Programs/kit.sfz", bytes: 100 }] }]);
    const { assets, problems } = catalogueFromManifestText(text, "https://cdn.example/samples");
    expect(problems).toEqual([]);
    expect(assets.map((asset) => asset.assetId)).toEqual(["kit"]);
    expect(assets[0]!.sfz).toEqual({ url: "https://cdn.example/samples/kit/Programs/kit.sfz", path: "Programs/kit.sfz" });
  });
  it("reports a manifest that does not parse instead of returning an empty catalogue", async () => {
    const { catalogueFromManifestText } = await import("../data/sampleCatalogue");
    const broken = catalogueFromManifestText("{ not json", "https://cdn.example");
    expect(broken.assets).toEqual([]);
    expect(broken.problems[0]).toMatch(/manifest: manifest is not valid JSON/);
  });
});
describe("sourceSfzUrl", () => {
  it("derives a pinned raw URL from the entry's own repo and pin", async () => {
    const { sourceSfzUrl, parseManifest } = await import("../data/sampleManifest");
    const parsed = parseManifest(manifest([
      { id: "kit", name: "Kit", licence: "CC0", prefix: "kit", repo: "sfzinstruments/virtuosity_drums", pin: "9f04cf9a7345", sfz: "Programs/01-basic-kit.sfz", files: [{ path: "Programs/01-basic-kit.sfz", bytes: 10 }] },
    ]));
    expect(sourceSfzUrl(parsed.manifest!, "kit")).toBe("https://raw.githubusercontent.com/sfzinstruments/virtuosity_drums/9f04cf9a7345/Programs/01-basic-kit.sfz");
  });
  it("returns nothing without a pin, rather than an address that would drift with the default branch", async () => {
    const { sourceSfzUrl, parseManifest } = await import("../data/sampleManifest");
    const parsed = parseManifest(manifest([{ id: "kit", name: "Kit", licence: "CC0", prefix: "kit", repo: "someone/library", sfz: "k.sfz", files: [] }]));
    expect(sourceSfzUrl(parsed.manifest!, "kit")).toBeUndefined();
    expect(sourceSfzUrl(parsed.manifest!, "not-an-entry")).toBeUndefined();
  });
});
describe("a library that holds several instruments", () => {
  const libraryEntry = {
    id: "vcsl",
    name: "VCSL",
    licence: "CC0",
    repo: "sgossner/VCSL",
    pin: "abc123",
    prefix: "vcsl",
    durationSeconds: 12.5,
    files: [],
    instruments: [
      { sfz: "Aerophones/Ball Whistle.sfz", name: "Ball Whistle" },
      { sfz: "Idiophones/Glockenspiel.sfz", name: "Glockenspiel" },
      { sfz: "Membranophones/Tom.sfz", name: "Tom" },
    ],
  };
  it("produces one selectable instrument per declared program, each at its own address", () => {
    const parsed = parseManifest(manifest([libraryEntry])).manifest!;
    const { assets, problems } = sampleAssetsFromManifest(parsed, "https://cdn.example/samples");
    expect(problems).toEqual([]);
    expect(assets.map((asset) => asset.name)).toEqual(["Ball Whistle", "Glockenspiel", "Tom"]);
    expect(assets.map((asset) => asset.sfz?.path)).toEqual(["Aerophones/Ball Whistle.sfz", "Idiophones/Glockenspiel.sfz", "Membranophones/Tom.sfz"]);
    expect(assets[1]!.sfz?.url).toBe("https://raw.githubusercontent.com/sgossner/VCSL/abc123/Idiophones/Glockenspiel.sfz");
  });
  it("gives each instrument a short id from its own file name, not its position", () => {
    const parsed = parseManifest(manifest([libraryEntry])).manifest!;
    const { assets } = sampleAssetsFromManifest(parsed, "https://cdn.example/samples");
    expect(assets.map((asset) => asset.assetId)).toEqual(["vcsl:Ball-Whistle", "vcsl:Glockenspiel", "vcsl:Tom"]);
  });
  it("falls back to the whole path for names that would collide, so an id never points at two instruments", () => {
    const parsed = parseManifest(
      manifest([
        {
          ...libraryEntry,
          instruments: [
            { sfz: "Aerophones/Edge-blown/Pipe Organ.sfz", name: "Pipe Organ (edge)" },
            { sfz: "Idiophones/Struck/Pipe Organ.sfz", name: "Pipe Organ (struck)" },
            { sfz: "Idiophones/Struck/Glockenspiel.sfz", name: "Glockenspiel" },
          ],
        },
      ])
    ).manifest!;
    const { assets } = sampleAssetsFromManifest(parsed, "https://cdn.example/samples");
    expect(assets.map((asset) => asset.assetId)).toEqual(["vcsl:Aerophones-Edge-blown-Pipe-Organ", "vcsl:Idiophones-Struck-Pipe-Organ", "vcsl:Glockenspiel"]);
    expect(new Set(assets.map((asset) => asset.assetId)).size).toBe(assets.length);
  });
  it("keeps a single-instrument entry under its own id, which is what the published entries rely on", () => {
    const parsed = parseManifest(
      manifest([{ id: "salamander-grand", name: "Salamander Grand Piano", licence: "CC-BY", attribution: "Alexander Holm", repo: "r", pin: "p", prefix: "salamander-grand", sfz: "Salamander Grand Piano V3.sfz", durationSeconds: 25.86, files: [] }])
    ).manifest!;
    const { assets } = sampleAssetsFromManifest(parsed, "https://cdn.example/samples");
    expect(assets).toHaveLength(1);
    expect(assets[0]!.assetId).toBe("salamander-grand");
    expect(assets[0]!.sfz?.path).toBe("Salamander Grand Piano V3.sfz");
  });
  it("falls back to the mirror when there is no pinned source, rather than losing the instrument", () => {
    const parsed = parseManifest(manifest([{ ...libraryEntry, repo: undefined, pin: undefined }])).manifest!;
    const { assets, problems } = sampleAssetsFromManifest(parsed, "https://cdn.example/samples");
    expect(problems).toEqual([]);
    expect(assets).toHaveLength(3);
    expect(assets[0]!.sfz?.url).toBe("https://cdn.example/samples/vcsl/Aerophones/Ball Whistle.sfz");
    expect(assets[0]!.sfz?.fallbackUrl).toBeUndefined();
  });
});
