import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { importMidiToPattern, parseMidiFile } from "../audio/MidiImporter";
const DIR = process.env.GROOVE_MIDI_CORPUS ?? join(homedir(), "music", "midi-corpus", "midi");
const present = existsSync(DIR);
const files = () => (present ? readdirSync(DIR).filter((name) => name.toLowerCase().endsWith(".mid")) : []);
const read = (name: string) => {
  const bytes = readFileSync(join(DIR, name));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
};
describe.skipIf(!present)("a directory of real MIDI files", () => {
  it("says where it looked, so a skip is not mistaken for a pass", () => {
    console.log(`   MIDI corpus : ${files().length} file(s) read from ${DIR}`);
    expect(files().length).toBeGreaterThan(0);
  });
  it("parses every one of them, and every one of them has notes", () => {
    for (const name of files()) {
      const parsed = parseMidiFile(read(name));
      expect(parsed.notes.length, `${name} produced no notes`).toBeGreaterThan(0);
      expect(parsed.tracksCount, `${name} claims no tracks`).toBeGreaterThan(0);
      expect(parsed.division, `${name} has no division`).toBeGreaterThan(0);
      expect(parsed.bpm, `${name} has no tempo`).toBeGreaterThan(0);
    }
  });
  it("builds a playable pattern from each, with the notes on it", () => {
    for (const name of files()) {
      const result = importMidiToPattern(read(name), { totalSteps: 64 });
      expect(result.notesFound, `${name} read no notes`).toBeGreaterThan(0);
      expect(result.pattern.tracks.length, `${name} produced no tracks`).toBeGreaterThan(0);
      const stepsOn = result.pattern.tracks.reduce((sum, track) => sum + track.steps.filter((value) => value !== 0).length, 0);
      expect(stepsOn, `${name} produced no steps`).toBeGreaterThan(0);
      expect(result.bpm, `${name} has no tempo`).toBeGreaterThan(0);
      expect(Array.isArray(result.trackNames), `${name} reported no names`).toBe(true);
    }
  });
  it("decodes a GBK name, measured on a real file", () => {
    const names = parseMidiFile(read("result.mid")).trackNames;
    expect(names[0]).toBe("明天会更好");
    expect(names.join(" ")).toContain("贝司");
    expect(names.join(" ")).toContain("鼓");
  });
  it("decodes a UTF-8 name, measured on a real file", () => {
    const names = parseMidiFile(read("call-of-silence-animenz-arr-attack-on-titan-hiroyuki-sawano-钢琴.mid")).trackNames;
    expect(names).toContain("钢琴");
  });
  it("reads a format 0 file, which is the one shape that has no track list to fall back on", () => {
    const parsed = parseMidiFile(read("THE BEATLES.Blackbird K.mid"));
    expect(parsed.format).toBe(0);
    expect(parsed.tracksCount).toBe(1);
    expect(parsed.division).toBe(96);
    expect(parsed.notes.length).toBeGreaterThan(0);
  });
  it("reads an eight-track file, the widest in the corpus", () => {
    const parsed = parseMidiFile(read("result.mid"));
    expect(parsed.tracksCount).toBe(8);
    expect(parsed.trackNames.length).toBeGreaterThan(3);
  });
  it("keeps a name that a real file pads with NULs readable", () => {
    const names = parseMidiFile(read("result.mid")).trackNames;
    expect(names.some((name) => name.includes("\u0000"))).toBe(false);
  });
});
