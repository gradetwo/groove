import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { parseManifest, sourceSfzUrl, type SampleManifest } from "../data/sampleManifest";
import { expandRemoteIncludes } from "../audio/sfz/remoteIncludes";
import { declaredSwitchDefault, noteOnTrigger, parseSfz, regionsForNote, triggerOf } from "../audio/sfz/parse";
import { resolveInstrumentNote } from "../audio/sfz/instrument";
import { TRIGGER_CENSUS, TRIGGER_CENSUS_ROWS, TRIGGER_CENSUS_UNREADABLE, TRIGGER_VALUES, type TriggerValue } from "./triggerCensus";
const manifest: SampleManifest = parseManifest(readFileSync("public/samples/manifest.json", "utf8")).manifest!;
const fetched = new Map<string, string | null>();
const fetchText = async (url: string): Promise<string> => {
  const cached = fetched.get(url);
  if (cached !== undefined) {
    if (cached === null) throw new Error(`already failed: ${url}`);
    return cached;
  }
  const response = await fetch(url);
  if (!response.ok) {
    fetched.set(url, null);
    throw new Error(`${response.status} ${response.statusText} for ${url}`);
  }
  const text = await response.text();
  fetched.set(url, text);
  return text;
};
const FIXTURE = `
  <region> key=60 sample=note.wav
  <region> key=60 sample=hammer-release.wav trigger=release
  <region> key=60 sample=legato-tail.wav trigger=legato
  <region> key=60 sample=first-note.wav trigger=first
  <region> key=61 sample=mystery.wav trigger=continuous
  <region> key=62 sample=loud-note.wav trigger=release_key
`;
describe("a region's trigger decides whether a note-on may sound it", () => {
  it("gives a region that writes no trigger the format's own default, which is `attack`", () => {
    const [plain] = parseSfz("<region> key=60 sample=note.wav");
    expect(plain!.trigger).toBe("attack");
    expect(plain!.opcodes.trigger).toBeUndefined();
    expect(noteOnTrigger(plain!)).toBe(true);
  });
  it("reads the five values the specification lists, and leans on the parser rather than a per-caller regex", () => {
    expect(triggerOf(undefined)).toEqual({ trigger: "attack" });
    expect(triggerOf("  RELEASE  ")).toEqual({ trigger: "release" });
    expect(triggerOf("release_key")).toEqual({ trigger: "release_key" });
    expect(triggerOf("releasekey")).toEqual({ trigger: "release_key" });
    for (const value of TRIGGER_VALUES) expect(triggerOf(value)).toEqual({ trigger: value });
  });
  it("records a value that is not one of the five as unknown rather than guessing at it", () => {
    expect(triggerOf("last")).toEqual({ trigger: "unknown", triggerUnknown: "last" });
    expect(triggerOf("continuous")).toEqual({ trigger: "unknown", triggerUnknown: "continuous" });
    expect(triggerOf("off")).toEqual({ trigger: "unknown", triggerUnknown: "off" });
    const regions = parseSfz(FIXTURE);
    expect(regions.find((region) => region.sample === "mystery.wav")).toMatchObject({ trigger: "unknown", triggerUnknown: "continuous" });
    expect(regions.find((region) => region.sample === "mystery.wav")!.opcodes.trigger).toBe("continuous");
  });
  it("refuses `release`, `release_key`, `legato` and an unknown value on a note-on, and admits `attack` and `first`", () => {
    const regions = parseSfz(FIXTURE);
    const samples = (keys: number[]) => keys.flatMap((key) => regionsForNote(regions, key).map((region) => region.sample));
    expect(samples([60]).sort()).toEqual(["first-note.wav", "note.wav"]);
    expect(samples([61])).toEqual([]);
    expect(samples([62])).toEqual([]);
    expect(new Set(regions.map((region) => region.hikey - region.lokey)).size).toBe(1);
  });
  it("says nothing sounds on a note-on when every region is release-triggered, instead of naming a key range that is covered", () => {
    const releaseOnly = `
      <region> key=60 sample=hammer-release.wav trigger=release
      <region> key=61 sample=string-resonance.wav trigger=release
    `;
    const resolution = resolveInstrumentNote({ assetId: "fixture:release-only", sfz: { url: "file:///release-only.sfz" } }, releaseOnly, 60);
    expect(resolution.ok).toBe(false);
    expect(resolution.reason).toContain("no note can sound");
    expect(resolution.reason).toContain("2 region(s) read");
    expect(resolution.regions).toHaveLength(2);
  });
});
const SALAMANDER = manifest.entries.find((entry) => entry.id === "salamander-grand")!;
const SALAMANDER_SFZ = sourceSfzUrl(manifest, "salamander-grand")!;
async function expandedSalamander(): Promise<{ text: string; included: string[] } | null> {
  try {
    const program = await fetchText(SALAMANDER_SFZ);
    const base = new URL("./".repeat(SALAMANDER.sfz!.split("/").length), SALAMANDER_SFZ).toString();
    const expanded = await expandRemoteIncludes(program, { fetchText, programUrl: SALAMANDER.sfz!, baseUrl: base, requestTimeoutMs: 20000 });
    return { text: expanded.text, included: expanded.included };
  } catch {
    return null;
  }
}
const salamander = await expandedSalamander();
describe.skipIf(salamander === null)("salamander-grand, from the pin the manifest carries", () => {
  it("⭐ the parser's own note-on selection never offers the file's release regions — the red/green pair", () => {
    const regions = parseSfz(salamander!.text);
    const switchDefault = declaredSwitchDefault(regions);
    for (const velocity of [1, 20, 64, 100, 127]) {
      const chosen = regionsForNote(regions, 60, velocity, 1, { switchDefault });
      expect(chosen.length, `velocity ${velocity}: note 60 found no region`).toBeGreaterThan(0);
      expect(chosen.map((region) => region.sample), `velocity ${velocity}: a key-release noise answered a key press`).toEqual(
        expect.not.arrayContaining([expect.stringMatching(/^rel\d+/)])
      );
      for (const region of chosen) expect(region.trigger, `velocity ${velocity}: sample ${region.sample}`).toBe("attack");
    }
  });
  it("resolves MIDI 60 to a piano sample, and never to a hammer-release noise", () => {
    const asset = { assetId: "salamander-grand", sfz: { url: SALAMANDER_SFZ, path: SALAMANDER.sfz! } };
    const resolution = resolveInstrumentNote(asset, salamander!.text, 60, { velocity: 100 });
    expect(resolution.ok, resolution.reason).toBe(true);
    expect(resolution.note!.samplePath).toMatch(/^C4v\d+\.flac$/);
    expect(resolution.note!.samplePath).not.toMatch(/^rel\d+/);
  });
  it("still answers a note the velocity layers cover, at every velocity, and never with a release sample", () => {
    const asset = { assetId: "salamander-grand", sfz: { url: SALAMANDER_SFZ, path: SALAMANDER.sfz! } };
    const resolved = new Map<number, string>();
    for (const velocity of [1, 26, 27, 34, 35, 50, 64, 80, 96, 104, 113, 121, 127]) {
      const resolution = resolveInstrumentNote(asset, salamander!.text, 60, { velocity });
      expect(resolution.ok, `velocity ${velocity}: ${resolution.reason}`).toBe(true);
      expect(resolution.note!.samplePath, `velocity ${velocity} chose a release sample`).not.toMatch(/^rel\d+/);
      expect(resolution.note!.samplePath).toMatch(/^C4v\d+\.flac$/);
      resolved.set(velocity, resolution.note!.samplePath);
    }
    expect(resolved.get(1)).not.toBe(resolved.get(127));
  });
  it("keeps the release regions in the parsed file, so a caller can see what the library holds", () => {
    const regions = parseSfz(salamander!.text);
    const byTrigger = new Map<string, number>();
    for (const region of regions) byTrigger.set(region.trigger!, (byTrigger.get(region.trigger!) ?? 0) + 1);
    expect(byTrigger.get("release")).toBe(TRIGGER_CENSUS["salamander-grand"].regions.byTrigger.release);
    expect(regions.filter(noteOnTrigger).length).toBe(regions.length - byTrigger.get("release")!);
  });
});
const corpusFiles = (entryId: string) => manifest.entries.find((entry) => entry.id === entryId)!.files.filter((file) => /\.(sfz|txt|ariax)$/i.test(file.path));
const ASSIGNMENT = /(?<![\w$])trigger\s*=\s*([^\s]+)/g;
async function censusOf(entryId: string): Promise<{ counts: Record<string, number>; files: string[]; failures: string[] }> {
  const counts: Record<string, number> = {};
  const files: string[] = [];
  const failures: string[] = [];
  const declared = corpusFiles(entryId);
  const window = 8;
  for (let start = 0; start < declared.length; start += window) {
    await Promise.all(
      declared.slice(start, start + window).map(async (file) => {
        const url = sourceSfzUrl(manifest, entryId, file.path)!;
        let text: string;
        try {
          text = await fetchText(url);
        } catch (error) {
          failures.push(`${file.path}: ${error instanceof Error ? error.message : String(error)}`);
          return;
        }
        const hits = [...text.matchAll(ASSIGNMENT)].map((match) => match[1]!.trim().toLowerCase());
        if (hits.length === 0) return;
        files.push(file.path);
        for (const hit of hits) counts[hit] = (counts[hit] ?? 0) + 1;
      })
    );
  }
  return { counts, files: files.sort(), failures };
}
const CENSUS_LIBRARIES = Object.keys(TRIGGER_CENSUS);
const live = await Promise.all(CENSUS_LIBRARIES.map(async (entryId) => ({ entryId, ...(await censusOf(entryId)) })));
const offline = live.every((library) => library.files.length === 0 && library.failures.length > 0);
describe.skipIf(offline)("the whole-corpus trigger census", () => {
  it("read every corpus file it is about to make a claim over, and names the ones that are genuinely absent", () => {
    const failures = live.flatMap((library) => library.failures.map((failure) => `${library.entryId} :: ${failure}`));
    const byLibrary = new Map<string, number>();
    for (const library of live) byLibrary.set(library.entryId, library.failures.length);
    expect(
      Object.fromEntries([...byLibrary].filter(([, count]) => count > 0)),
      "a declared text file did not fetch — before 2026-10-03 this was absorbed as `karoryfer-meatbass`/`karoryfer-emilyguitar`, and that was the address bug rather than an upstream one"
    ).toEqual(TRIGGER_CENSUS_UNREADABLE);
    expect(failures).toEqual([]);
  });
  it("matches the pinned census value for value, library for library — a new `trigger` cannot arrive unnoticed", () => {
    const problems: string[] = [];
    for (const library of live) {
      const pinned = TRIGGER_CENSUS_ROWS[library.entryId]!;
      const pinnedFiles = [...(pinned.files ?? [])].sort();
      if ([...library.files].sort().join(", ") !== pinnedFiles.join(", ")) {
        problems.push(`${library.entryId}: files with \`trigger=\` are now [${[...library.files].sort().join(", ")}], the census says [${pinnedFiles.join(", ")}]`);
      }
      for (const value of new Set([...Object.keys(pinned.textual), ...Object.keys(library.counts)])) {
        const want = (pinned.textual as Record<string, number>)[value] ?? 0;
        const got = library.counts[value] ?? 0;
        if (want !== got) problems.push(`${library.entryId}: \`trigger=${value}\` appears ${got} time(s) in the corpus and the census says ${want}`);
      }
    }
    expect(problems, "the corpus and the pinned census disagree; read the change and update `triggerCensus.ts` rather than the other way round").toEqual([]);
  });
  it("refuses to let a library outside the census use `trigger` at all", async () => {
    const pinned = new Set(CENSUS_LIBRARIES);
    const outside = manifest.entries.filter((entry) => entry.repo !== undefined && entry.pin !== undefined && !pinned.has(entry.id));
    const withText = outside.filter((entry) => corpusFiles(entry.id).length > 0);
    expect(withText.length, "every pinned library is now in the census, so this guard has nothing to check").toBeGreaterThan(10);
    const problems: string[] = [];
    for (const entry of withText) {
      const { counts, files } = await censusOf(entry.id);
      if (files.length > 0) problems.push(`${entry.id} writes \`trigger=\` in [${files.join(", ")}] and has no census row`);
      void counts;
    }
    expect(problems, "these libraries are not in the trigger census, so nothing would notice one of them starting to use `trigger`").toEqual([]);
    /**
     * A **timeout, not a retry**: the crawl is ~2 300 HTTP requests (1 666 for the census libraries and ~640 for the ones outside it), and the bounded window makes that
     * tens of seconds against `raw.githubusercontent.com`. A flaky measurement would be worse than a slow one — this project has learned that twice — so the budget is
     * named rather than the work made cleverer.
     */
  }, 180_000);
  it("pins the values the specification lists, and records that `last` is not one of them", () => {
    expect([...TRIGGER_VALUES].sort()).toEqual(["attack", "first", "legato", "release", "release_key"]);
    expect((TRIGGER_VALUES as readonly string[]).includes("last")).toBe(false);
  });
  it("names every library that uses the release family, which is what a key-release noise would come from", () => {
    const releaseLibraries = Object.entries(TRIGGER_CENSUS_ROWS)
      .filter(([, row]) => (row.textual.release ?? 0) > 0 || (row.textual.release_key ?? 0) > 0)
      .map(([id]) => id)
      .sort();
    expect(releaseLibraries).toEqual([
      "freepats-button-accordion-hn",
      "karoryfer-bear-sax",
      "karoryfer-black-and-blue-basses",
      "karoryfer-emilyguitar",
      "salamander-grand",
      "vcsl",
      "virtuosity-drums-basic",
    ]);
    const legatoLibraries = Object.entries(TRIGGER_CENSUS_ROWS)
      .filter(([, row]) => (row.textual.legato ?? 0) > 0)
      .map(([id]) => id)
      .sort();
    expect(legatoLibraries).toEqual([
      "aliexpress-erhu",
      "discord-gm-sitar",
      "ixox-flute",
      "karoryfer-272-merry-orks",
      "karoryfer-bear-sax",
      "karoryfer-bigcat-cello",
      "karoryfer-meatbass",
      "karoryfer-squidpipes",
      "mtg-solo-sax",
      "sonatina-brass",
    ]);
  });
});
export type { TriggerValue };
