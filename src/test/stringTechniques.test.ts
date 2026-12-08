import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  LENGTH_REMEDIES,
  STRING_SITUATION_RULES,
  STRING_TECHNIQUES,
  chooseTechnique,
  chordChangeReattackNote,
  chordChangeReattacks,
  dynamicSteps,
  playableTechniques,
  programFor,
  resolveLengthConstraint,
  ruleFor,
  techniquesFor,
  unmirroredTechniques,
  velocityLayerFor,
  type StringInstrument,
  type StringSituation,
  type StringTechnique,
} from "../data/stringTechniques";
import { parseManifest } from "../data/sampleManifest";
import { catalogueFromManifestText } from "../data/sampleCatalogue";
import type { NoteEvent } from "../types/arrangementV2";
const manifestText = readFileSync("public/samples/manifest.json", "utf8");
const manifest = parseManifest(manifestText).manifest!;
const catalogue = catalogueFromManifestText(manifestText, process.env.GROOVE_SAMPLE_ROOT ?? "");
const catalogueIds = new Set(catalogue.assets.map((asset) => asset.assetId));
const vscoEntry = manifest.entries.find((entry) => entry.id === "vsco2ce")!;
const vscoProgramFiles = new Set((vscoEntry.instruments ?? []).map((program) => program.sfz));
describe("the technique table and the shipped catalogue agree", () => {
  it("points every mirrored row at an asset id the catalogue really exposes", () => {
    const missing = playableTechniques().filter((program) => !catalogueIds.has(program.assetId));
    expect(missing.map((program) => `${program.assetId} (${program.program})`)).toEqual([]);
  });
  it("gives a row to every string program the catalogue exposes, so none is unreachable by technique", () => {
    const stringPrograms = (vscoEntry.instruments ?? []).filter((program) =>
      /^(Violin|Viola|Cello|Contrabass|SViolin)/.test(program.sfz)
    );
    const covered = new Set(STRING_TECHNIQUES.map((program) => program.program));
    const uncovered = stringPrograms.map((program) => program.sfz).filter((sfz) => !covered.has(sfz));
    expect(uncovered).toEqual([]);
  });
  it("only claims mirrored for programs the manifest's own file list carries", () => {
    const overclaimed = playableTechniques().filter((program) => !vscoProgramFiles.has(program.program));
    expect(overclaimed.map((program) => program.program)).toEqual([]);
  });
  it("does not claim an unmirrored technique is absent when the catalogue actually has it", () => {
    const wrong = unmirroredTechniques().filter((program) => catalogueIds.has(program.assetId));
    expect(wrong.map((program) => `${program.assetId} is in the catalogue but the row says unmirrored`)).toEqual([]);
  });
  it("names an asset id in the catalogue's own `<entry>:<program>` form", () => {
    for (const program of STRING_TECHNIQUES) {
      expect(program.assetId).toMatch(/^[a-z0-9-]+:[A-Za-z0-9-]+$/);
    }
  });
});
describe("the table is internally consistent", () => {
  it("has at most one program per (instrument, technique)", () => {
    const seen = new Set<string>();
    for (const program of STRING_TECHNIQUES) {
      const key = `${program.instrument}/${program.technique}`;
      expect(seen.has(key), `${key} appears twice`).toBe(false);
      seen.add(key);
    }
  });
  it("carries measured seconds for mirrored programs and no invented number for unmirrored ones", () => {
    for (const program of STRING_TECHNIQUES) {
      if (program.mirrored) {
        expect(program.maxSampleSeconds, `${program.assetId} maxSampleSeconds`).toBeGreaterThan(0);
        expect(program.safeSeconds, `${program.assetId} safeSeconds`).toBeGreaterThan(0);
        expect(program.safeSeconds).toBeLessThanOrEqual(program.maxSampleSeconds);
      } else {
        expect(program.maxSampleSeconds, `${program.program} claims a length it never measured`).toBe(0);
        expect(program.safeSeconds, `${program.program} claims a length it never measured`).toBe(0);
      }
    }
  });
  it("gives every program a range and a non-empty, ascending set of velocity layers", () => {
    for (const program of STRING_TECHNIQUES) {
      expect(program.lowestNote, `${program.program} lowestNote`).toBeLessThanOrEqual(program.highestNote);
      expect(program.lowestNote).toBeGreaterThanOrEqual(0);
      expect(program.highestNote).toBeLessThanOrEqual(127);
      expect(program.velocityLayers.length, `${program.program} has no layers`).toBeGreaterThan(0);
      for (const [low, high] of program.velocityLayers) {
        expect(low, `${program.program} layer low`).toBeGreaterThanOrEqual(0);
        expect(high, `${program.program} layer high`).toBeLessThanOrEqual(127);
        expect(low).toBeLessThanOrEqual(high);
      }
    }
  });
  it("gives every row a note explaining it", () => {
    for (const program of STRING_TECHNIQUES) {
      expect(program.note.length, `${program.program} has no note`).toBeGreaterThan(20);
      expect(program.name.length).toBeGreaterThan(0);
    }
  });
  it("covers all five string instruments the pinned library holds", () => {
    const instruments: StringInstrument[] = ["violin", "viola", "cello", "contrabass", "solo-violin"];
    for (const instrument of instruments) {
      expect(techniquesFor(instrument).length, `${instrument} has no rows`).toBeGreaterThan(0);
    }
  });
  it("reaches every technique the pinned library has a program for, on every instrument", () => {
    const playable = new Set(playableTechniques().map((program) => program.technique));
    expect([...playable].sort()).toEqual(["non-vibrato", "pizzicato", "quiet", "spiccato", "sustain", "tremolo"]);
    for (const instrument of ["violin", "viola", "cello", "solo-violin"] as const) {
      const reachable = new Set(
        playableTechniques()
          .filter((program) => program.instrument === instrument)
          .map((program) => program.technique)
      );
      expect([...reachable].sort(), `${instrument} reachable techniques`).toEqual(["pizzicato", "quiet", "spiccato", "sustain", "tremolo"]);
    }
    expect(
      [...new Set(playableTechniques().filter((p) => p.instrument === "contrabass").map((p) => p.technique))].sort()
    ).toEqual(["non-vibrato", "pizzicato", "quiet", "spiccato", "sustain", "tremolo"]);
  });
  it("counts twenty-six playable string programs out of twenty-six rows", () => {
    expect(playableTechniques()).toHaveLength(26);
    expect(STRING_TECHNIQUES).toHaveLength(26);
    expect(unmirroredTechniques()).toHaveLength(0);
    expect([...new Set(playableTechniques().map((program) => program.instrument))].sort()).toEqual(["cello", "contrabass", "solo-violin", "viola", "violin"]);
    expect(techniquesFor("solo-violin").every((program) => program.mirrored)).toBe(true);
    expect(playableTechniques().filter((program) => program.instrument === "solo-violin")).toHaveLength(5);
  });
  it("names the techniques the library has no program for, rather than omitting them", () => {
    const withRows = new Set(STRING_TECHNIQUES.map((program) => program.technique));
    const namedButAbsent: StringTechnique[] = ["col-legno", "harmonics"];
    for (const technique of namedButAbsent) {
      expect(withRows.has(technique), `${technique} unexpectedly has a row`).toBe(false);
    }
    expect(withRows.has("non-vibrato")).toBe(true);
  });
});
describe("velocity selects a recorded layer", () => {
  it("puts a soft velocity and a loud velocity in different layers of the sustained violin", () => {
    const violin = programFor("violin", "sustain")!;
    const soft = velocityLayerFor(violin, 50)!;
    const loud = velocityLayerFor(violin, 100)!;
    expect(soft.layer).toEqual([0, 62]);
    expect(loud.layer).toEqual([63, 127]);
    expect(soft.index).not.toBe(loud.index);
  });
  it("reports that velocities inside one layer are the same take, and the split is a cliff", () => {
    const violin = programFor("violin", "sustain")!;
    expect(dynamicSteps(violin)).toBe(2);
    const at40 = velocityLayerFor(violin, 40)!;
    const at62 = velocityLayerFor(violin, 62)!;
    const at63 = velocityLayerFor(violin, 63)!;
    expect(at40.layer).toEqual(at62.layer);
    expect(at40.index).toBe(at62.index);
    expect(at40.atEdge).toBe(false);
    expect(at62.atEdge).toBe(true);
    expect(at63.index).not.toBe(at62.index);
    expect(at63.layer).toEqual([63, 127]);
  });
  it("reports a velocity outside every declared layer rather than clamping it", () => {
    const quiet = programFor("violin", "quiet")!;
    expect(velocityLayerFor(quiet, 127)!.layer).toEqual([0, 127]);
    expect(velocityLayerFor(quiet, 0)!.index).toBe(0);
  });
});
describe("the length constraint of a one-shot recording", () => {
  const violin = programFor("violin", "sustain")!;
  it("calls a note inside the shortest sample a fit, with the headroom stated", () => {
    const verdict = resolveLengthConstraint(violin, 8, 120);
    expect(verdict.kind).toBe("fits");
    if (verdict.kind === "fits") expect(verdict.headroomSeconds).toBeCloseTo(8.988 - 4, 3);
  });
  it("calls a note between the shortest and longest sample risky, and says both numbers", () => {
    const verdict = resolveLengthConstraint(violin, 28, 120);
    expect(verdict.kind).toBe("risky");
    if (verdict.kind === "risky") {
      expect(verdict.safeSeconds).toBe(8.988);
      expect(verdict.maxSampleSeconds).toBe(15.2);
    }
  });
  it("calls a note past the longest sample an excess and offers exactly three remedies with costs", () => {
    const verdict = resolveLengthConstraint(violin, 80, 120);
    expect(verdict.kind).toBe("exceeds");
    if (verdict.kind === "exceeds") {
      expect(verdict.maxSampleSeconds).toBe(15.2);
      expect(verdict.remedies.map((remedy) => remedy.remedy)).toEqual(["truncate", "switch-technique", "retrigger"]);
      for (const remedy of verdict.remedies) expect(remedy.cost.length).toBeGreaterThan(40);
    }
  });
  it("exposes the remedy list once, so a caller and this criterion read the same three", () => {
    expect(LENGTH_REMEDIES.map((remedy) => remedy.remedy)).toEqual(["truncate", "switch-technique", "retrigger"]);
  });
  it("judges the same note differently on a pluck and on a bow, which is the point of a per-program limit", () => {
    const pizz = programFor("violin", "pizzicato")!;
    expect(resolveLengthConstraint(pizz, 12, 120).kind).toBe("exceeds");
    expect(resolveLengthConstraint(violin, 12, 120).kind).toBe("fits");
  });
  it("scales with tempo, because a beat is not a second", () => {
    expect(resolveLengthConstraint(violin, 24, 60).kind).toBe("exceeds");
    expect(resolveLengthConstraint(violin, 24, 240).kind).toBe("fits");
  });
});
describe("a musical situation chooses a technique", () => {
  it("gives a sustained bed the recorded vibrato section", () => {
    const choice = chooseTechnique({ instrument: "violin", situation: "sustained-bed", note: 60 });
    expect(choice.assetId).toBe("vsco2ce:ViolinEnsSusVib");
    expect(choice.firstChoice).toBe(true);
    expect(choice.rejected).toEqual([]);
  });
  it("gives a walking low line the contrabass pizzicato", () => {
    const choice = chooseTechnique({ instrument: "contrabass", situation: "plucked-walking", note: 36 });
    expect(choice.assetId).toBe("vsco2ce:ContrabassPizz");
    expect(choice.program!.maxSampleSeconds).toBe(6.024);
  });
  it("reaches spiccato for a short repeated figure, with no fallback to report", () => {
    const choice = chooseTechnique({ instrument: "violin", situation: "short-repeating", note: 67 });
    expect(choice.program!.technique).toBe("spiccato");
    expect(choice.assetId).toBe("vsco2ce:ViolinEnsSpic");
    expect(choice.firstChoice).toBe(true);
    expect(choice.rejected).toEqual([]);
  });
  it("reaches tremolo for a tension note, with no fallback to report", () => {
    const choice = chooseTechnique({ instrument: "cello", situation: "tension-tremolo", note: 48 });
    expect(choice.program!.technique).toBe("tremolo");
    expect(choice.assetId).toBe("vsco2ce:CelloEnsTrem");
    expect(choice.firstChoice).toBe(true);
    expect(choice.rejected).toEqual([]);
  });
  it("refuses a note outside the technique's range instead of playing the nearest sample", () => {
    const choice = chooseTechnique({ instrument: "viola", situation: "sustained-bed", note: 90 });
    expect(choice.program).toBeUndefined();
    expect(choice.rejected).toContainEqual({ technique: "sustain", reason: "out-of-range" });
  });
  it("carries the length verdict on the choice when a length and tempo are given", () => {
    const choice = chooseTechnique({ instrument: "violin", situation: "sustained-bed", note: 60, lengthBeats: 80, bpm: 120 });
    expect(choice.length!.kind).toBe("exceeds");
  });
  it("omits the length verdict when no length was given, rather than guessing one", () => {
    expect(chooseTechnique({ instrument: "violin", situation: "sustained-bed", note: 60 }).length).toBeUndefined();
  });
  it("writes a rule for each named situation, with preferences that exist in the table", () => {
    const situations: StringSituation[] = ["sustained-bed", "legato-line", "short-repeating", "plucked-walking", "tension-tremolo", "accent-attack"];
    expect(STRING_SITUATION_RULES.map((rule) => rule.situation).sort()).toEqual([...situations].sort());
    const known = new Set(STRING_TECHNIQUES.map((program) => program.technique));
    for (const rule of STRING_SITUATION_RULES) {
      expect(rule.preferred.length, `${rule.situation} has no preference`).toBeGreaterThan(0);
      for (const technique of rule.preferred) {
        expect(typeof technique).toBe("string");
      }
      expect(rule.why.length, `${rule.situation} has no why`).toBeGreaterThan(40);
      expect(rule.recognisedBy.length, `${rule.situation} does not say how it is recognised`).toBeGreaterThan(20);
      expect(rule.preferred.some((technique) => known.has(technique))).toBe(true);
    }
  });
  it("returns the rule for a situation and nothing for one it does not cover", () => {
    expect(ruleFor("plucked-walking")!.preferred).toEqual(["pizzicato"]);
    expect(ruleFor("no-such-situation" as StringSituation)).toBeUndefined();
  });
  it("names no program by a string pattern, which is the guess this table replaces", () => {
    for (const rule of STRING_SITUATION_RULES) {
      expect(rule.why).not.toMatch(/match(es|ing)? the (file ?name|name)/i);
    }
  });
});
describe("chord-change re-attacks: overlap is not legato", () => {
  const chord = (root: number, startBeats: number, lengthBeats: number, count = 3): NoteEvent[] =>
    Array.from({ length: count }, (_, i) => ({ pitch: root + i * 4, startBeats, lengthBeats, velocity: 50 }));
  const track = (notes: NoteEvent[]) => ({ tracks: [{ id: "t1", name: "弦乐" }], notesByTrack: { t1: notes } });
  it("reports every chord change where the previous chord is still sounding", () => {
    const notes = [chord(57, 0, 8.5), chord(59, 8, 8.5), chord(60, 16, 8.5)].flat();
    const reports = chordChangeReattacks(track(notes), 120);
    expect(reports).toHaveLength(1);
    expect(reports[0]!.trackName).toBe("弦乐");
    expect(reports[0]!.changesTotal).toBe(2);
    expect(reports[0]!.changes[0]!.overlapSeconds).toBe(0.25);
    expect(reports[0]!.changes[0]!.atBeats).toBe(8);
    expect(reports[0]!.changes[0]!.atSeconds).toBe(4);
    expect(reports[0]!.changes[0]!.attacks).toBe(3);
  });
  it("says nothing when the chords do not overlap, which is a seam and not a re-attack", () => {
    const notes = [chord(57, 0, 8), chord(59, 8, 8), chord(60, 16, 8)].flat();
    expect(chordChangeReattacks(track(notes), 120)).toEqual([]);
  });
  it("says nothing for a single note, or for a part that is not a sustained bed", () => {
    expect(chordChangeReattacks(track([{ pitch: 60, startBeats: 0, lengthBeats: 4, velocity: 90 }]), 120)).toEqual([]);
    const hits = Array.from({ length: 8 }, (_, i) => ({ pitch: 36, startBeats: i * 0.25, lengthBeats: 0.5, velocity: 90 }));
    expect(chordChangeReattacks(track(hits), 120)).toEqual([]);
  });
  it("counts only the changes that actually overlap, not every change", () => {
    const notes = [chord(57, 0, 8.5), chord(59, 8, 4), chord(60, 16, 8.5)].flat();
    const reports = chordChangeReattacks(track(notes), 120);
    expect(reports[0]!.changesTotal).toBe(1);
  });
  it("carries the count and the first instant into a sentence, and stays silent when there is nothing to say", () => {
    const notes = [chord(57, 0, 8.5), chord(59, 8, 8.5)].flat();
    const note = chordChangeReattackNote(chordChangeReattacks(track(notes), 120))!;
    expect(note).toContain("chordChangeReattacks:");
    expect(note).toContain("first at beat 8 = 4 s");
    expect(note).toContain("overlap is not legato");
    expect(chordChangeReattackNote([])).toBeNull();
  });
  it("reports each track separately", () => {
    const arrangement = {
      tracks: [{ id: "a", name: "Strings" }, { id: "b", name: "Pad" }],
      notesByTrack: { a: [chord(57, 0, 8.5), chord(59, 8, 8.5)].flat(), b: [chord(48, 0, 4), chord(50, 4, 4)].flat() },
    };
    const reports = chordChangeReattacks(arrangement, 120);
    expect(reports.map((report) => report.trackName)).toEqual(["Strings"]);
  });
});
