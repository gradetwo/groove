import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { ALL_GENRES } from "../data/genres";
import { patternFromGenre } from "../data/genreMix";
import { sampledAssetForLane } from "../data/sampledInstruments";
import { catalogueFromManifestText } from "../data/sampleCatalogue";
import { parseManifest } from "../data/sampleManifest";
import { expandRemoteIncludes } from "../audio/sfz/remoteIncludes";
import { resolveInstrumentNote } from "../audio/sfz/instrument";
import type { SequencerTrack } from "../types/genre";
interface WrittenNote { step: number; pitch: number; velocity: number; }
function writtenNotes(track: SequencerTrack): WrittenNote[] {
  const notes: WrittenNote[] = [];
  track.steps.forEach((value, step) => {
    if (!value) return;
    const stack = track.pitches?.[step];
    const single = track.pitch?.[step];
    const pitches: number[] =
      Array.isArray(stack) && stack.length > 0
        ? stack.filter((candidate): candidate is number => typeof candidate === "number" && candidate > 0)
        : typeof single === "number" && single > 0
          ? [single]
          : [];
    const velocity = typeof track.velocity?.[step] === "number" ? track.velocity[step] : 100;
    for (const pitch of pitches) notes.push({ step, pitch, velocity });
  });
  return notes;
}
interface AssetCoverage { assetId: string; first: number; last: number; holes: readonly number[]; sha256: string; }
const MEASURED_COVERAGE: readonly AssetCoverage[] = [
  { assetId: "discord-gm-sitar:105-Sitar", first: 12, last: 96, holes: [], sha256: "58423ce227b1f595e7c8b406a1bb7b6ba5b16c54141a322775069bb80c204695" },
  { assetId: "dsmolken-double-bass:d-smolken-rubner-bass-pizz", first: 12, last: 120, holes: [61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 90, 91, 92, 93, 94, 95], sha256: "0aea1def56753b0dcc89914b1ac24054200bacc01dd696572745c70787eaec4f" },
  { assetId: "freepats-button-accordion-hn", first: 0, last: 127, holes: [], sha256: "1f273b331061ca72e32321b3673fdff1c66d056a0877456f1ed1499781fec36c" },
  { assetId: "freepats-drawbar-organ", first: 33, last: 98, holes: [], sha256: "d3fbbf3d96833cfd3a706204a1bc8a31c81b9fe253812a74ea8b9574b5cfc184" },
  { assetId: "freepats-fsbs-dist2", first: 35, last: 86, holes: [], sha256: "746b36690f1d4a0e8d4dcc3ab8c7880998b313fa46d060e12671d208e639c754" },
  { assetId: "freepats-percussive-organ", first: 31, last: 108, holes: [], sha256: "ac09175af24dd52ab8a931dc8b0805f14a302f72b65ec67b45cea192dde1130a" },
  { assetId: "freepats-spanish-classical-guitar", first: 29, last: 88, holes: [], sha256: "7edec559c98c0658e9ad9e38156ef16346f81049fab96c6166fbb872f3f7d92e" },
  { assetId: "jlearman-jrhodes3c:jRhodes-both-looped", first: 24, last: 103, holes: [], sha256: "d689a1884b4cf877da712b69ad4873888b6141c73af7c1ed737e3f22a7ac8315" },
  { assetId: "karoryfer-black-and-blue-basses:05-darkblack-pluck", first: 35, last: 76, holes: [], sha256: "9584c30da4ad3f5df609a6322b2e0a2ce6a21aed07188c2386844b6c06948358" },
  { assetId: "karoryfer-emilyguitar:emily-clean", first: 33, last: 96, holes: [], sha256: "e4e0fb4938db52459dc369ae4347548b5894bb75b21ea04ff66a2033be0d96cc" },
  { assetId: "karoryfer-pastabass", first: 33, last: 101, holes: [], sha256: "1faa0913f2b8eae2ebbb73114681abf83bfc193837615730bf50fb9d0b0a55cc" },
  { assetId: "mtg-solo-sax:MTG-Tenor-Sax", first: 39, last: 76, holes: [41, 42, 43], sha256: "28e25102e99a00f8dd864d8596ef2ac2a8a263203fe958814d9c9a54246ed636" },
  { assetId: "salamander-grand", first: 21, last: 108, holes: [], sha256: "c8b282f03fdb2d9e6be24a99df0d97a05e7ece718d1a14e0b882c518161f7837" },
  { assetId: "sonatina-brass:All-Brass-Sustain", first: 28, last: 88, holes: [], sha256: "3f9eeabf84212a3e25bb9df9a680136bdf40ef98a79ab19966d2866c245e9712" },
  { assetId: "vcsl:Harmonica-Hohner-Special20-C-Keyswitch", first: 60, last: 97, holes: [], sha256: "ddae7215822c7dbec1f97918f36af6402c96cf45ac35ad4e0df1c72231ae651e" },
  { assetId: "vcsl:Marimba", first: 41, last: 97, holes: [], sha256: "8d13762fc61641976b09332b72d2c220cab41c21e9ce7e844e20797e1c8a8ea3" },
  { assetId: "vcsl:Tubular-Bells-1", first: 60, last: 77, holes: [], sha256: "63d9d4949f5499f0085332ee5c277d7c34cb024e64f5681237e6c2d75d7a4d38" },
  { assetId: "vcsl:Vibraphone-Keyswitch", first: 57, last: 89, holes: [], sha256: "63d7aee8de84625da70d9338c6dc1e64dcd30390f791542e7e13456e26ffc36d" },
  { assetId: "vsco2ce:FluteSusVib", first: 60, last: 96, holes: [], sha256: "26b0dedaa483b6f7f4201d144673b26ab1d0e4585493a97815d03904319a0734" },
  { assetId: "vsco2ce:TrumpetHarmonMuteSus", first: 58, last: 84, holes: [], sha256: "91432a71a4a16e7558df10594c7844595f0937fb4aa74a4bd70d7fbd18678f46" },
  { assetId: "vsco2ce:TrumpetSus", first: 52, last: 84, holes: [], sha256: "8dc5eca44087b0f0af782b3a54ee10a263520d7756f6ed497aa1e3111eea66a6" },
  { assetId: "vsco2ce:ViolinEnsSusVib", first: 55, last: 86, holes: [], sha256: "4591e212cccf1cbcff0c78cf8429a8221bb0820b70cb7c8dd6685f470ace4eaa" },
];
const coverageOf = (assetId: string): AssetCoverage => {
  const entry = MEASURED_COVERAGE.find((candidate) => candidate.assetId === assetId);
  if (!entry) throw new Error(`no measured coverage for "${assetId}" — the palette moved without this table moving`);
  return entry;
};
const coverageFor = (assetId: string): AssetCoverage | undefined => MEASURED_COVERAGE.find((candidate) => candidate.assetId === assetId);
function soundingKeys(entry: AssetCoverage): Set<number> {
  const keys = new Set<number>();
  for (let note = entry.first; note <= entry.last; note += 1) {
    if (!entry.holes.includes(note)) keys.add(note);
  }
  return keys;
}
const MELODIC_ROLES = ["bass", "chords", "lead", "audio"];
type Verdict = "sounding" | "partial" | "silent" | "no-notes" | "unmeasured";
interface LaneCensus {
  key: string;
  genreId: string;
  trackIndex: number;
  trackId: string;
  instrument: string;
  assetId: string;
  noteCount: number;
  distinct: readonly number[];
  soundingCount: number;
  verdict: Verdict;
}
const CENSUS: readonly LaneCensus[] = ALL_GENRES.flatMap((genre) => {
  const pattern = patternFromGenre(genre);
  const rows: LaneCensus[] = [];
  pattern.tracks.forEach((track, trackIndex) => {
    const assetId = sampledAssetForLane(track);
    if (assetId === undefined) return;
    if (!MELODIC_ROLES.includes(track.track_id)) return;
    const notes = writtenNotes(track);
    const entry = coverageFor(assetId);
    const keys = entry ? soundingKeys(entry) : undefined;
    const soundingCount = keys ? notes.filter((note) => keys.has(note.pitch)).length : 0;
    const distinct = [...new Set(notes.map((note) => note.pitch))].sort((a, b) => a - b);
    rows.push({
      key: `${genre.id}/${track.track_id}#${trackIndex}`,
      genreId: genre.id,
      trackIndex,
      trackId: track.track_id,
      instrument: track.instrument,
      assetId,
      noteCount: notes.length,
      distinct,
      soundingCount,
      verdict:
        entry === undefined ? "unmeasured" : notes.length === 0 ? "no-notes" : soundingCount === 0 ? "silent" : soundingCount === notes.length ? "sounding" : "partial",
    });
  });
  return rows;
});
const countOf = (verdict: Verdict) => CENSUS.filter((lane) => lane.verdict === verdict).length;
const silentGenres = [...new Set(CENSUS.filter((lane) => lane.verdict === "silent").map((lane) => lane.genreId))].sort();
const summary = (lane: LaneCensus) => `${lane.genreId}/${lane.trackId}:${lane.instrument}→${lane.assetId}(${lane.noteCount} notes, written ${lane.distinct.length ? lane.distinct.join(",") : "—"})`;
const inKeyOrder = (verdict: Verdict) => CENSUS.filter((lane) => lane.verdict === verdict).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
const PRE_FOLD_CENSUS_DIGEST = "7b9d4bc4caadb7b888fb868e37c48a96f247f59567a16b8064fba7a86ccba761";
const PICK_BASS_AFTER = "karoryfer-pastabass";
const PICK_BASS_BEFORE = "freepats-electric-bass-yr:PickedBassYR-20190930";
const PRE_SECOND_FOLD_CENSUS_DIGEST = "98255c57816012d6dc9f5a0aceaa17fc66f02d3c0f0bb4efa7b2d2558e1218f4";
interface FoldedLine {
  genre: string;
  lane: string;
  instrument: string;
  assetId: string;
  octaves: number;
  before: readonly number[];
  after: readonly number[];
  notesBefore: number;
  notesAfter: number;
  floor: number;
  ceiling: number;
}
const SECOND_FOLDS: readonly FoldedLine[] = [
  { genre: "sambass", lane: "chords", instrument: "guitar_lead", assetId: "karoryfer-emilyguitar:emily-clean", octaves: -1, before: [74, 78, 81, 85, 86, 90, 93, 97], after: [62, 66, 69, 73, 74, 78, 81, 85], notesBefore: 48, notesAfter: 48, floor: 40, ceiling: 88 },
  { genre: "funk", lane: "chords", instrument: "guitar_lead", assetId: "karoryfer-emilyguitar:emily-clean", octaves: -1, before: [76, 79, 83, 86, 88, 91, 95, 98], after: [64, 67, 71, 74, 76, 79, 83, 86], notesBefore: 32, notesAfter: 32, floor: 40, ceiling: 88 },
  { genre: "gypsy-jazz", lane: "chords", instrument: "guitar_lead", assetId: "karoryfer-emilyguitar:emily-clean", octaves: -2, before: [79, 83, 86, 90, 91, 95, 98, 102], after: [55, 59, 62, 66, 67, 71, 74, 78], notesBefore: 64, notesAfter: 72, floor: 40, ceiling: 88 },
  { genre: "samba", lane: "chords", instrument: "guitar_lead", assetId: "karoryfer-emilyguitar:emily-clean", octaves: -2, before: [79, 83, 86, 90, 91, 95, 98, 102], after: [55, 59, 62, 66, 67, 71, 74, 78], notesBefore: 24, notesAfter: 26, floor: 40, ceiling: 88 },
  { genre: "bachata", lane: "chords", instrument: "guitar_lead", assetId: "karoryfer-emilyguitar:emily-clean", octaves: -2, before: [81, 84, 88, 91, 93, 96, 100, 103], after: [57, 60, 64, 67, 69, 72, 76, 79], notesBefore: 64, notesAfter: 72, floor: 40, ceiling: 88 },
  { genre: "shoe-gaze", lane: "chords", instrument: "guitar_lead", assetId: "karoryfer-emilyguitar:emily-clean", octaves: -2, before: [81, 85, 88, 92, 93, 97, 100, 104], after: [57, 61, 64, 68, 69, 73, 76, 80], notesBefore: 32, notesAfter: 36, floor: 40, ceiling: 88 },
  { genre: "brooklyn-drill", lane: "lead", instrument: "bell_lead", assetId: "vcsl:Tubular-Bells-1", octaves: -1, before: [77, 79, 80], after: [65, 67, 68], notesBefore: 12, notesAfter: 12, floor: 60, ceiling: 79 },
  { genre: "kawaii-future-bass", lane: "lead", instrument: "bell_lead", assetId: "vcsl:Tubular-Bells-1", octaves: -1, before: [72, 76, 79, 83, 84], after: [60, 64, 67, 71, 72], notesBefore: 20, notesAfter: 20, floor: 60, ceiling: 79 },
  { genre: "idm", lane: "lead", instrument: "bell_lead", assetId: "vcsl:Tubular-Bells-1", octaves: -1, before: [74, 77, 79, 81], after: [62, 65, 67, 69], notesBefore: 16, notesAfter: 16, floor: 60, ceiling: 79 },
  { genre: "trap-rap", lane: "lead", instrument: "bell_lead", assetId: "vcsl:Tubular-Bells-1", octaves: -1, before: [77, 80], after: [65, 68], notesBefore: 4, notesAfter: 4, floor: 60, ceiling: 79 },
  { genre: "nu-disco-house", lane: "chords", instrument: "m1_organ", assetId: "freepats-drawbar-organ", octaves: -1, before: [81, 84, 88, 91, 93, 96, 100, 103], after: [69, 72, 76, 79, 81, 84, 88, 91], notesBefore: 32, notesAfter: 32, floor: 36, ceiling: 96 },
];
describe("the written pitch range of every palette-mapped lane, against what its recording sounds", () => {
  it("measures 202 palette-mapped lanes across 96 genres and leaves the other 63 genres with none", () => {
    expect(ALL_GENRES.length).toBe(159);
    expect(new Set(CENSUS.map((lane) => lane.genreId)).size).toBe(96);
    expect(CENSUS.length).toBe(202);
    expect(new Set(CENSUS.map((lane) => lane.assetId)).size).toBe(22);
  });
  it("⭐ pins the three counts: 192 sounding, 6 partial, 0 silent (and 4 lanes the genre leaves empty)", () => {
    expect({ sounding: countOf("sounding"), partial: countOf("partial"), silent: countOf("silent"), "no-notes": countOf("no-notes") }).toEqual({ sounding: 192, partial: 6, silent: 0, "no-notes": 4 });
    expect(countOf("sounding") + countOf("partial") + countOf("silent") + countOf("no-notes")).toBe(CENSUS.length);
  });
  it("⭐ leaves no genre with a palette-mapped lane that should have a recording and sounds nothing", () => {
    const byGenre = Object.fromEntries(silentGenres.map((genre) => [genre, CENSUS.filter((lane) => lane.verdict === "silent" && lane.genreId === genre).length]));
    expect(byGenre).toEqual({});
    expect(silentGenres).toHaveLength(0);
  });
  it("⭐ the lane that was silent sounds every note, and the recording it left behind could not have answered it", () => {
    const lane = CENSUS.find((candidate) => candidate.genreId === "post-punk" && candidate.trackId === "bass")!;
    expect(lane).toBeDefined();
    expect(lane.instrument).toBe("pick_bass");
    expect(lane.assetId).toBe(PICK_BASS_AFTER);
    expect(lane.distinct).toEqual([50, 53, 55]);
    expect(lane.soundingCount).toBe(lane.noteCount);
    expect(lane.verdict).toBe("sounding");
    const before = { first: 26, last: 46 };
    for (const pitch of lane.distinct) expect(pitch).toBeGreaterThan(before.last);
    const entry = coverageOf(lane.assetId);
    expect([entry.first, entry.last, entry.holes]).toEqual([33, 101, []]);
    for (const pitch of lane.distinct) expect(pitch).toBeLessThanOrEqual(entry.last);
  });
  it("⭐ the four first-round folded lanes sound now, keep their pitch classes, and are the only lanes whose written notes moved", () => {
    const folded = [
      { genre: "bebop", lane: "lead", instrument: "sax_lead", assetId: "mtg-solo-sax:MTG-Tenor-Sax", octaves: -2, before: [82, 85, 86, 89, 91], after: [58, 61, 62, 65, 67] },
      { genre: "free-jazz", lane: "lead", instrument: "sax_lead", assetId: "mtg-solo-sax:MTG-Tenor-Sax", octaves: -2, before: [81, 82, 84, 85, 87, 88, 90], after: [57, 58, 60, 61, 63, 64, 66] },
      { genre: "smooth-jazz", lane: "lead", instrument: "sax_lead", assetId: "mtg-solo-sax:MTG-Tenor-Sax", octaves: -1, before: [77, 81, 82], after: [65, 69, 70] },
      { genre: "chicago-drill", lane: "lead", instrument: "bell_lead", assetId: "vcsl:Tubular-Bells-1", octaves: -1, before: [79, 82, 84], after: [67, 70, 72] },
    ];
    for (const expected of folded) {
      const lane = CENSUS.find((candidate) => candidate.genreId === expected.genre && candidate.trackId === expected.lane);
      expect(lane, `${expected.genre}/${expected.lane} is not in the census`).toBeDefined();
      expect(lane!.instrument).toBe(expected.instrument);
      expect(lane!.assetId).toBe(expected.assetId);
      expect(lane!.verdict, `${expected.genre}/${expected.lane} should sound every note`).toBe("sounding");
      expect(lane!.distinct).toEqual(expected.after);
      expect(expected.after.map((pitch) => pitch % 12).sort((a, b) => a - b)).toEqual(
        expected.before.map((pitch) => pitch % 12).sort((a, b) => a - b),
      );
      expect(lane!.distinct.map((pitch) => pitch - expected.octaves * 12)).toEqual(expected.before);
      const entry = coverageOf(lane!.assetId);
      for (const pitch of expected.before) expect(pitch).toBeGreaterThan(entry.last);
      for (const pitch of lane!.distinct) expect(pitch).toBeLessThanOrEqual(entry.last);
    }
    const line = (lane: LaneCensus) => summary(lane);
    const undoPickBassSwap = (row: string) => row.replace(`→${PICK_BASS_AFTER}(`, `→${PICK_BASS_BEFORE}(`);
    const laneOf = (genreId: string, trackId: string) => CENSUS.find((lane) => lane.genreId === genreId && lane.trackId === trackId)!;
    const beforeLines = new Map<string, string>();
    for (const expected of folded) {
      const lane = laneOf(expected.genre, expected.lane);
      beforeLines.set(
        `${expected.genre}/${expected.lane}`,
        `${expected.genre}/${expected.lane}:${expected.instrument}→${expected.assetId}(${lane.noteCount} notes, written ${expected.before.join(",")})`,
      );
    }
    for (const expected of SECOND_FOLDS) {
      beforeLines.set(
        `${expected.genre}/${expected.lane}`,
        `${expected.genre}/${expected.lane}:${expected.instrument}→${expected.assetId}(${expected.notesBefore} notes, written ${expected.before.join(",")})`,
      );
    }
    const restored = CENSUS.map((lane) => beforeLines.get(`${lane.genreId}/${lane.trackId}`) ?? undoPickBassSwap(line(lane)));
    const digest = (rows: readonly string[]) => createHash("sha256").update([...rows].sort().join("\n")).digest("hex");
    expect(digest(restored)).toBe(PRE_FOLD_CENSUS_DIGEST);
    expect(digest(CENSUS.map(line))).not.toBe(PRE_FOLD_CENSUS_DIGEST);
    expect(restored.filter((row, index) => row !== line(CENSUS[index]))).toHaveLength(20 + SECOND_FOLDS.length);
  });
  it("⭐ the eleven second-round folded lanes sound now, keep their pitch classes, and are the only lanes that moved since the `pick_bass` swap", () => {
    for (const expected of SECOND_FOLDS) {
      const lane = CENSUS.find((candidate) => candidate.genreId === expected.genre && candidate.trackId === expected.lane);
      expect(lane, `${expected.genre}/${expected.lane} is not in the census`).toBeDefined();
      expect(lane!.instrument).toBe(expected.instrument);
      expect(lane!.assetId).toBe(expected.assetId);
      expect(lane!.verdict, `${expected.genre}/${expected.lane} should sound every note`).toBe("sounding");
      expect(lane!.distinct).toEqual(expected.after);
      expect(lane!.noteCount).toBe(expected.notesAfter);
      expect(expected.after.map((pitch) => pitch % 12).sort((a, b) => a - b)).toEqual(
        expected.before.map((pitch) => pitch % 12).sort((a, b) => a - b),
      );
      expect(expected.after.map((pitch) => pitch - expected.octaves * 12)).toEqual(expected.before);
      expect(Math.max(...expected.before)).toBeGreaterThan(expected.ceiling);
      for (const pitch of lane!.distinct) expect(pitch).toBeLessThanOrEqual(expected.ceiling);
      for (const pitch of lane!.distinct) expect(pitch).toBeGreaterThanOrEqual(expected.floor);
      const entry = coverageOf(lane!.assetId);
      for (const pitch of lane!.distinct) expect(pitch).toBeGreaterThanOrEqual(entry.first);
      for (const pitch of lane!.distinct) expect(pitch).toBeLessThanOrEqual(entry.last);
    }
    const line = (lane: LaneCensus) => summary(lane);
    const beforeLines = new Map(
      SECOND_FOLDS.map((expected) => [
        `${expected.genre}/${expected.lane}`,
        `${expected.genre}/${expected.lane}:${expected.instrument}→${expected.assetId}(${expected.notesBefore} notes, written ${expected.before.join(",")})`,
      ]),
    );
    const restored = CENSUS.map((lane) => beforeLines.get(`${lane.genreId}/${lane.trackId}`) ?? line(lane));
    const digest = (rows: readonly string[]) => createHash("sha256").update([...rows].sort().join("\n")).digest("hex");
    expect(digest(restored)).toBe(PRE_SECOND_FOLD_CENSUS_DIGEST);
    expect(digest(CENSUS.map(line))).not.toBe(PRE_SECOND_FOLD_CENSUS_DIGEST);
    expect(restored.filter((row, index) => row !== line(CENSUS[index]))).toHaveLength(SECOND_FOLDS.length);
  });
  it("⭐ pins the 6 partial lanes — the ones that lose some notes and keep the rest", () => {
    const partial = inKeyOrder("partial");
    expect(partial.map((lane) => `${summary(lane)} loses ${lane.noteCount - lane.soundingCount}`)).toEqual([
      "black-metal/chords:distorted_guitar→freepats-fsbs-dist2(96 notes, written 64,71,76,83,88) loses 12",
      "hard-bop/lead:sax_lead→mtg-solo-sax:MTG-Tenor-Sax(16 notes, written 72,75,77) loses 4",
      "j-pop/chords:strings_lead→vsco2ce:ViolinEnsSusVib(32 notes, written 77,81,84,88,89,93,96,100) loses 20",
      "microhouse/bass:finger_bass→karoryfer-black-and-blue-basses:05-darkblack-pluck(8 notes, written 34,36,39,44) loses 2",
      "microhouse/chords:vibraphone→vcsl:Vibraphone-Keyswitch(40 notes, written 48,51,55,56,58,60,62,63,65,67,68,70,74,79,80) loses 12",
      "modal-jazz/bass:walking_upright→dsmolken-double-bass:d-smolken-rubner-bass-pizz(16 notes, written 33,38,40,45,47,50,52,57,62) loses 1",
    ]);
  });
  it("⭐ the four no-notes lanes are named, so a future genre round that fills one is noticed", () => {
    expect(inKeyOrder("no-notes").map(summary)).toEqual([
      "black-metal/lead:guitar_lead→karoryfer-emilyguitar:emily-clean(0 notes, written —)",
      "death-metal/chords:distorted_guitar→freepats-fsbs-dist2(0 notes, written —)",
      "metalcore/lead:guitar_lead→karoryfer-emilyguitar:emily-clean(0 notes, written —)",
      "west-coast-hip-hop/chords:rhodes_ep→jlearman-jrhodes3c:jRhodes-both-looped(0 notes, written —)",
    ]);
  });
  it("⭐ /genre/bebop's lead is the named case: 44 notes, written 82–91 before the fold and 58–67 after it", () => {
    const lead = CENSUS.find((lane) => lane.genreId === "bebop" && lane.trackId === "lead");
    expect(lead).toBeDefined();
    expect(lead!.instrument).toBe("sax_lead");
    expect(lead!.assetId).toBe("mtg-solo-sax:MTG-Tenor-Sax");
    expect(lead!.noteCount).toBe(44);
    expect(lead!.distinct).toEqual([58, 61, 62, 65, 67]);
    expect(lead!.soundingCount).toBe(lead!.noteCount);
    expect(lead!.verdict).toBe("sounding");
    expect(sampledAssetForLane({ track_id: "lead", instrument: "sax_lead" })).toBe("mtg-solo-sax:MTG-Tenor-Sax");
    const entry = coverageOf(lead!.assetId);
    expect([entry.first, entry.last, entry.holes]).toEqual([39, 76, [41, 42, 43]]);
    for (const pitch of lead!.distinct) expect(pitch).toBeLessThanOrEqual(entry.last);
    const before = [82, 85, 86, 89, 91];
    for (const pitch of before) expect(pitch).toBeGreaterThan(entry.last);
    expect(lead!.distinct.map((pitch) => pitch + 24)).toEqual(before);
  });
  it("leaves the measurement reachable: every asset in the census has a coverage row, and every row names its sha256", () => {
    expect(inKeyOrder("unmeasured").map((lane) => `${lane.genreId}/${lane.trackId}:${lane.instrument}→${lane.assetId}`)).toEqual([]);
    expect([...new Set(CENSUS.map((lane) => lane.assetId))].sort()).toEqual(MEASURED_COVERAGE.map((row) => row.assetId).sort());
    for (const row of MEASURED_COVERAGE) expect(row.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it("⭐ the coverage report's `census-current` numbers are the numbers this file measures", () => {
    const report = readFileSync("docs/SAMPLED_RANGE_COVERAGE.md", "utf8");
    const marked = /<!-- census-current -->\s*\n>?\s*`sounding: (\d+), partial: (\d+), silent: (\d+), no-notes: (\d+)`/.exec(report);
    expect(marked, "docs/SAMPLED_RANGE_COVERAGE.md no longer carries the `<!-- census-current -->` block").not.toBeNull();
    const [, sounding, partial, silent, noNotes] = marked!;
    expect({ sounding: Number(sounding), partial: Number(partial), silent: Number(silent), "no-notes": Number(noNotes) }).toEqual({ sounding: countOf("sounding"), partial: countOf("partial"), silent: countOf("silent"), "no-notes": countOf("no-notes") });
  });
});
const manifestText = readFileSync("public/samples/manifest.json", "utf8");
const manifest = parseManifest(manifestText).manifest!;
const catalogue = catalogueFromManifestText(manifestText, process.env.GROOVE_SAMPLE_ROOT ?? "");
const shaByEntry = new Map(manifest.entries.map((entry) => [entry.id, new Map(entry.files.map((file) => [file.path, file.sha256]))]));
const mirrorRoot =
  process.env.GROOVE_SAMPLE_ROOT ??
  (existsSync(".env.local")
    ? (() => {
        const line = readFileSync(".env.local", "utf8") .split("\n")
          .find((candidate) => candidate.startsWith("VITE_SAMPLE_ROOT="));
        return line ? line.slice("VITE_SAMPLE_ROOT=".length).trim() : "";
      })()
    : "");
const MIRROR_ONLY = ["freepats-drawbar-organ", "freepats-percussive-organ"];
const absolute = (url: string): string | undefined => {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) return url;
  return mirrorRoot ? `${mirrorRoot.replace(/\/$/, "")}${url}` : undefined;
};
const fetchText = async (url: string): Promise<string> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${response.statusText} for ${url}`);
  return response.text();
};
interface FetchedProgram { assetId: string; raw: string; expanded: string; url: string; }
const shaProblems: string[] = [];
async function fetchProgram(assetId: string): Promise<FetchedProgram | null> {
  const asset = catalogue.assets.find((candidate) => candidate.assetId === assetId);
  if (!asset?.sfz) return null;
  const addresses = [absolute(asset.sfz.url), asset.sfz.fallbackUrl ? absolute(asset.sfz.fallbackUrl) : undefined].filter((url): url is string => url !== undefined);
  let raw: string | undefined;
  let served: string | undefined;
  for (const url of addresses) {
    try {
      raw = await fetchText(url);
      served = url;
      break;
    } catch {
      // Try the next address, exactly as the loader does; a program neither address answers is reported by the test below.
    }
  }
  if (raw === undefined || served === undefined) return null;
  const entryId = assetId.includes(":") ? assetId.slice(0, assetId.indexOf(":")) : assetId;
  const declared = shaByEntry.get(entryId)?.get(asset.sfz.path!);
  const actual = createHash("sha256").update(raw).digest("hex");
  if (declared !== undefined && declared !== actual) shaProblems.push(`${assetId}: ${served} hashes ${actual}, the manifest pins ${declared}`);
  const path = asset.sfz.path!;
  const expanded = await expandRemoteIncludes(raw, { fetchText, programUrl: path, baseUrl: served.slice(0, served.length - path.length) });
  return { assetId, raw, expanded: expanded.text, url: served };
}
const programs = await Promise.all(MEASURED_COVERAGE.map((row) => fetchProgram(row.assetId)));
const offline = programs.every((program) => program === null);
const expectedUnreachable = mirrorRoot ? [] : MIRROR_ONLY;
describe.skipIf(offline)("the measurement still holds at the pins", () => {
  it("fetched every program it is about to prove, except the ones the mirror is the only address for", () => {
    const missing = programs.flatMap((program, index) => (program === null ? [MEASURED_COVERAGE[index].assetId] : []));
    expect(missing.sort()).toEqual([...expectedUnreachable].sort());
  });
  it("fetched the files the manifest pins, byte for byte where a sha256 is declared", () => {
    expect(shaProblems).toEqual([]);
  });
  for (const [index, row] of MEASURED_COVERAGE.entries()) {
    it(`${row.assetId} sounds exactly keys ${row.first}–${row.last}${row.holes.length ? ` minus ${row.holes.length} hole(s)` : ""}`, { timeout: 180_000 }, () => {
      const program = programs[index];
      if (program === null) return;
      const asset = catalogue.assets.find((candidate) => candidate.assetId === row.assetId)!;
      const sounded: number[] = [];
      for (let note = 0; note <= 127; note += 1) {
        if (resolveInstrumentNote(asset, program.expanded, note).ok) sounded.push(note);
      }
      const expected: number[] = [];
      for (let note = row.first; note <= row.last; note += 1) if (!row.holes.includes(note)) expected.push(note);
      expect(sounded).toEqual(expected);
      for (const hole of row.holes) {
        const answer = resolveInstrumentNote(asset, program.expanded, hole);
        expect(answer.ok, `key ${hole} was expected to have no playback in ${row.assetId}`).toBe(false);
        expect(answer.reason).toMatch(/no playback/);
      }
    });
  }
  it("⭐ every written note of every pick_bass lane now resolves at the velocity its own step writes", { timeout: 180_000 }, () => {
    const lanes = CENSUS.filter((lane) => lane.instrument === "pick_bass");
    expect(lanes.length, "sixteen lanes play pick_bass, and this criterion is about all of them").toBe(16);
    expect(new Set(lanes.map((lane) => lane.assetId))).toEqual(new Set([PICK_BASS_AFTER]));
    const index = MEASURED_COVERAGE.findIndex((row) => row.assetId === PICK_BASS_AFTER);
    const program = programs[index];
    if (program === null || program === undefined) throw new Error(`${PICK_BASS_AFTER} did not fetch, so the swap could not be re-proved`);
    let checked = 0;
    let refused = 0;
    for (const lane of lanes) {
      const asset = catalogue.assets.find((candidate) => candidate.assetId === lane.assetId)!;
      const genre = ALL_GENRES.find((candidate) => candidate.id === lane.genreId)!;
      const track = patternFromGenre(genre).tracks[lane.trackIndex];
      const notes = writtenNotes(track);
      expect(notes.length).toBe(lane.noteCount);
      for (const note of notes) {
        checked += 1;
        if (!resolveInstrumentNote(asset, program.expanded, note.pitch, { velocity: note.velocity }).ok) refused += 1;
      }
    }
    expect({ checked, refused }).toEqual({ checked: 250, refused: 0 });
  });
  it("⭐ every written note of the eleven second-round folded lanes resolves in the engine at the lane's own velocity", { timeout: 180_000 }, () => {
    const mirrorOnlyFolds = SECOND_FOLDS.filter((fold) => MIRROR_ONLY.includes(fold.assetId)).length;
    const unprovable = mirrorRoot ? 0 : mirrorOnlyFolds;
    let proved = 0;
    for (const expected of SECOND_FOLDS) {
      const lane = CENSUS.find((candidate) => candidate.genreId === expected.genre && candidate.trackId === expected.lane)!;
      const index = MEASURED_COVERAGE.findIndex((row) => row.assetId === lane.assetId);
      const program = programs[index];
      if (program === null || program === undefined) {
        expect(MIRROR_ONLY, `${lane.assetId} did not fetch and it is not a mirror-only asset`).toContain(lane.assetId);
        continue;
      }
      const asset = catalogue.assets.find((candidate) => candidate.assetId === lane.assetId)!;
      const genre = ALL_GENRES.find((candidate) => candidate.id === lane.genreId)!;
      const track = patternFromGenre(genre).tracks[lane.trackIndex];
      const notes = writtenNotes(track);
      expect(notes.length, `${expected.genre}/${expected.lane} note count`).toBe(expected.notesAfter);
      const answers = notes.map((note) => resolveInstrumentNote(asset, program.expanded, note.pitch, { velocity: note.velocity }));
      expect(answers.map((answer) => (answer.ok ? "ok" : answer.reason)), `${expected.genre}/${expected.lane} still refuses notes`).toEqual(
        answers.map(() => "ok"),
      );
      proved += 1;
    }
    expect(proved).toBe(SECOND_FOLDS.length - unprovable);
  });
});
