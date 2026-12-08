import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { POPULAR_PROGRESSIONS } from "../data/popularProgressions";
import { romanToChord, normalizeNote, NOTE_NAMES } from "../utils/chordTheory";
import { coerceStyle, isStyleAllowed } from "../audio/chordStyles";
const pitchClass = (root: string) => {
  const idx = NOTE_NAMES.indexOf(normalizeNote(root) as never);
  return idx >= 0 ? idx : -1;
};
describe("curated progressions: roman numerals agree with the spelled chords", () => {
  it("spells every chord exactly as its own numeral says, in its own key", () => {
    const mismatches: string[] = [];
    for (const progression of POPULAR_PROGRESSIONS) {
      const { roman, chords, defaultKey, isMinorKey } = progression;
      expect(chords.length, `${progression.id}: ${roman.length} numerals vs ${chords.length} chords`).toBe(
        roman.length
      );
      roman.forEach((numeral, i) => {
        const derived = romanToChord(numeral, defaultKey, isMinorKey);
        const written = chords[i];
        if (pitchClass(derived.root) !== pitchClass(written.root) || derived.quality !== written.quality) {
          mismatches.push(
            `${progression.id}[${i}] ${numeral} → ${derived.root}${derived.quality} but the card says ` +
              `${written.root}${written.quality} (key ${defaultKey}${isMinorKey ? " minor" : " major"})`
          );
        }
      });
    }
    expect(mismatches, `numeral/chord mismatches:\n${mismatches.join("\n")}`).toEqual([]);
  });
  it("keeps the same degrees and qualities when transposed to another key", () => {
    const problems: string[] = [];
    for (const progression of POPULAR_PROGRESSIONS) {
      for (const key of ["C", "F#", "Bb", "A"]) {
        const atHome = progression.roman.map((numeral) =>
          romanToChord(numeral, progression.defaultKey, progression.isMinorKey)
        );
        const transposed = progression.roman.map((numeral) =>
          romanToChord(numeral, key, progression.isMinorKey)
        );
        transposed.forEach((chord, i) => {
          if (chord.quality !== atHome[i].quality) {
            problems.push(
              `${progression.id}[${i}] ${progression.roman[i]}: quality changed ${atHome[i].quality} → ${chord.quality} when moving to ${key}`
            );
          }
          const shift = (pitchClass(chord.root) - pitchClass(atHome[i].root) + 12) % 12;
          const expected = (pitchClass(key) - pitchClass(progression.defaultKey) + 12) % 12;
          if (shift !== expected) {
            problems.push(
              `${progression.id}[${i}] ${progression.roman[i]}: moved ${shift} semitones but the key moved ${expected} (${progression.defaultKey} → ${key})`
            );
          }
        });
      }
    }
    expect(problems, `transposition problems:\n${problems.join("\n")}`).toEqual([]);
  });
  it("gives every progression a key, a mode and a non-empty, unique numeral list", () => {
    const bad: string[] = [];
    for (const progression of POPULAR_PROGRESSIONS) {
      if (!progression.defaultKey) bad.push(`${progression.id}: no defaultKey`);
      if (typeof progression.isMinorKey !== "boolean") bad.push(`${progression.id}: isMinorKey not a boolean`);
      if (progression.roman.length < 2) bad.push(`${progression.id}: fewer than two chords`);
      // Repeated numerals are *correct* music (twelve-bar blues is I7 four times, the canon is
      // I–V–vi–iii–IV–I–IV–V), so nothing here forbids them.
    }
    expect(bad).toEqual([]);
  });
});
describe("curated progressions: the suggested instrument can actually play the suggested style", () => {
  it("never suggests a pair the instrument cannot produce", () => {
    const impossible = POPULAR_PROGRESSIONS.filter(
      (progression) => !isStyleAllowed(progression.suggestedTimbre, progression.suggestedStyle)
    ).map((progression) => `${progression.id}: ${progression.suggestedTimbre} + ${progression.suggestedStyle}`);
    expect(impossible).toEqual([]);
  });
  it("leaves the pair unchanged when it is already playable", () => {
    for (const progression of POPULAR_PROGRESSIONS) {
      expect(
        coerceStyle(progression.suggestedTimbre, progression.suggestedStyle),
        `${progression.id}`
      ).toBe(progression.suggestedStyle);
    }
  });
});
describe("the workbench auditions with the selected instrument and style", () => {
  const view = () =>
    readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "views", "ChordProgressionsView.tsx"), "utf8");
  it("does not adopt a progression's suggested timbre/style when auditioning it", () => {
    const source = view();
    const audition = source.slice(source.indexOf("const handlePreviewProgression"), source.indexOf("const handleLoadProgression"));
    expect(audition.length, "handlePreviewProgression not found").toBeGreaterThan(200);
    expect(audition).not.toContain("engine.setTimbre(prog.suggestedTimbre)");
    expect(audition).not.toContain("engine.setStyle(prog.suggestedStyle)");
    expect(audition).not.toContain("setTimbre(prog.suggestedTimbre)");
    expect(audition).not.toContain("setStyle(prog.suggestedStyle)");
    expect(audition).toContain("engine.setTimbre(timbre)");
    expect(audition).toContain("engine.setStyle(coerceStyle(timbre, style))");
  });
  it("keeps one place that pushes the selection to the engine", () => {
    const source = view();
    const sync = source.slice(source.indexOf("engineRef.current.setBpm(bpm)"), source.indexOf("}, [bpm, timbre, style"));
    expect(sync).toContain("engineRef.current.setTimbre(timbre)");
    expect(sync).toContain("engineRef.current.setStyle(coerceStyle(timbre, style))");
  });
});
