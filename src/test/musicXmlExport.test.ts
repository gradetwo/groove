import { describe, expect, it } from "vitest";
import { DIVISIONS_PER_QUARTER, noteTypeFor, pitchToMusicXml, toMusicXml } from "../data/musicxml";
import { fromMusicXml } from "../data/musicxmlImport";
const note = (pitch: number, startBeats: number, lengthBeats = 1, velocity = 100) => ({ pitch, startBeats, lengthBeats, velocity });
function parse(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
  return doc;
}
const measures = (doc: Document) => Array.from(doc.querySelectorAll("part > measure"));
const notesOf = (measure: Element) => Array.from(measure.querySelectorAll(":scope > note"));
const durationOf = (entry: Element) => Number(entry.querySelector("duration")?.textContent ?? 0);
const textOf = (parent: Element | Document, tag: string) => parent.querySelector(tag)?.textContent ?? undefined;
describe("MusicXML export", () => {
  it("writes a document a reader can parse, with the frame a notation program expects", () => {
    const xml = toMusicXml([note(60, 0)], 1, { title: "明天会更好", partName: "Right Hand" });
    const doc = parse(xml);
    expect(textOf(doc, "work-title")).toBe("明天会更好");
    expect(textOf(doc, "part-name")).toBe("Right Hand");
    expect(measures(doc)).toHaveLength(1);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain("score-partwise");
  });
  it("writes the divisions, key and time in the first measure only", () => {
    const doc = parse(toMusicXml([note(60, 0)], 3));
    const first = measures(doc)[0]!;
    expect(textOf(first, "divisions")).toBe(String(DIVISIONS_PER_QUARTER));
    expect(textOf(first, "beats")).toBe("4");
    expect(textOf(first, "beat-type")).toBe("4");
    expect(measures(doc)[1]!.querySelector("attributes")).toBeNull();
  });
  it("spells a MIDI note as a step, an alter and an octave, with middle C as C4", () => {
    expect(pitchToMusicXml(60)).toEqual({ step: "C", octave: 4 });
    expect(pitchToMusicXml(61)).toEqual({ step: "C", alter: 1, octave: 4 });
    expect(pitchToMusicXml(59)).toEqual({ step: "B", octave: 3 });
    expect(pitchToMusicXml(72)).toEqual({ step: "C", octave: 5 });
  });
  it("writes a duration in divisions and a type that matches it", () => {
    const doc = parse(toMusicXml([note(60, 0, 2)], 1));
    const first = notesOf(measures(doc)[0]!)[0]!;
    expect(durationOf(first)).toBe(2 * DIVISIONS_PER_QUARTER);
    expect(textOf(first, "type")).toBe("half");
    expect(noteTypeFor(0.25)).toBe("sixteenth");
    expect(noteTypeFor(1 / 3)).toBeNull();
  });
  it("splits a note at the barline and ties the halves, because MusicXML cannot hold a note across one", () => {
    const doc = parse(toMusicXml([note(60, 2, 6)], 2));
    const pitched = (measure: Element) => notesOf(measure).filter((entry) => entry.querySelector("pitch"));
    const firstPitched = pitched(measures(doc)[0]!)[0]!;
    const secondPitched = pitched(measures(doc)[1]!)[0]!;
    expect(durationOf(firstPitched)).toBe(2 * DIVISIONS_PER_QUARTER);
    expect(firstPitched.querySelector("tie")?.getAttribute("type")).toBe("start");
    expect(durationOf(secondPitched)).toBe(4 * DIVISIONS_PER_QUARTER);
    expect(secondPitched.querySelector("tie")?.getAttribute("type")).toBe("stop");
  });
  it("fills what a measure does not cover with rests, so every measure adds up", () => {
    const doc = parse(toMusicXml([note(60, 0, 1)], 1));
    const entries = notesOf(measures(doc)[0]!);
    expect(entries.reduce((sum, entry) => sum + durationOf(entry), 0)).toBe(4 * DIVISIONS_PER_QUARTER);
    expect(entries.filter((entry) => entry.querySelector("rest")).length).toBeGreaterThan(0);
  });
  it("writes simultaneous notes as a chord, because a track is a voice", () => {
    const doc = parse(toMusicXml([note(60, 0, 1), note(64, 0, 1), note(67, 0, 1)], 1));
    const entries = notesOf(measures(doc)[0]!).filter((entry) => entry.querySelector("pitch"));
    expect(entries).toHaveLength(3);
    expect(entries[0]!.querySelector("chord")).toBeNull();
    expect(entries[1]!.querySelector("chord")).not.toBeNull();
    expect(entries[2]!.querySelector("chord")).not.toBeNull();
  });
  it("writes a whole note for a bar-long note rather than a rest beside it", () => {
    const doc = parse(toMusicXml([note(60, 0, 4)], 1));
    const entries = notesOf(measures(doc)[0]!);
    expect(entries).toHaveLength(1);
    expect(textOf(entries[0]!, "type")).toBe("whole");
  });
  it("writes the measures the arrangement is long, even where nothing is written", () => {
    const doc = parse(toMusicXml([], 4));
    expect(measures(doc)).toHaveLength(4);
    for (const measure of measures(doc)) {
      expect(notesOf(measure).reduce((sum, entry) => sum + durationOf(entry), 0)).toBe(4 * DIVISIONS_PER_QUARTER);
    }
  });
  it("escapes what a title may contain, because a title is text and not markup", () => {
    const xml = toMusicXml([], 1, { title: 'Rock & Roll <"live">' });
    expect(xml).toContain("Rock &amp; Roll &lt;&quot;live&quot;&gt;");
    expect(textOf(parse(xml), "work-title")).toBe('Rock & Roll <"live">');
  });
  it("writes the tempo as a mark and as a sound, which is what a reader shows and what it plays", () => {
    const doc = parse(toMusicXml([note(60, 0)], 1, { tempoBpm: 132 }));
    expect(textOf(doc, "per-minute")).toBe("132");
    expect(doc.querySelector("sound")?.getAttribute("tempo")).toBe("132");
    expect(doc.querySelector("direction")).not.toBeNull();
  });
  it("keeps every voice moving forward, so no bar rewinds the cursor past its own start", () => {
    const walks = [
      [note(60, 0, 1), note(64, 0.5, 3), note(67, 2.5, 2), note(70, 3, 2)],
      [note(60, 0, 4), note(62, 0, 3), note(64, 0, 2), note(65, 0, 1)],
      [note(60, 0, 2), note(62, 2, 5), note(64, 1, 1), note(65, 6, 3)],
      [note(48, 0, 6), note(55, 4, 5), note(60, 4, 2), note(67, 11, 1)],
      [note(60, 0, 4.5), note(62, 3, 2), note(64, 4, 2), note(67, 4, 1)],
    ];
    for (const original of walks) {
      const doc = parse(toMusicXml(original, 3));
      measures(doc).forEach((measure, index) => {
        const voiceEnds: number[] = [];
        let cursor = 0;
        for (const child of Array.from(measure.children)) {
          if (child.tagName === "backup" || child.tagName === "forward" || child.tagName === "note") {
            const duration = Number(child.querySelector("duration")?.textContent ?? 0);
            if (child.tagName === "backup") {
              voiceEnds.push(cursor);
              cursor -= duration;
            } else {
              cursor += duration;
            }
          }
          expect(cursor, `measure ${index + 1} cursor after <${child.tagName}>`).toBeGreaterThanOrEqual(0);
        }
        voiceEnds.push(cursor);
        for (const end of voiceEnds) expect(end, `measure ${index + 1} a voice ends at the barline`).toBe(4 * DIVISIONS_PER_QUARTER);
      });
      const back = fromMusicXml(toMusicXml(original, 3)).parts[0]!.notes;
      expect(back).toEqual([...original].sort((a, b) => a.startBeats - b.startBeats || a.pitch - b.pitch));
    }
  });
  it("keeps a voice number on one line of music across a barline", () => {
    const doc = parse(toMusicXml([note(48, 0, 8), note(60, 0, 8), note(64, 4, 1), note(67, 8, 2)], 2));
    const voices = notesOf(measures(doc)[1]!)
      .filter((entry) => entry.querySelector("pitch"))
      .map((entry) => textOf(entry, "voice"));
    expect(new Set(voices).size).toBeGreaterThanOrEqual(2);
    const tied = notesOf(measures(doc)[1]!).filter((entry) => entry.querySelector('tie[type="stop"]'));
    expect(tied.length).toBeGreaterThan(0);
    const tiedVoices = new Set(tied.map((entry) => textOf(entry, "voice")));
    const fresh = notesOf(measures(doc)[1]!).filter((entry) => textOf(entry, "tie") !== "stop" && entry.querySelector("pitch"));
    expect(fresh.some((entry) => !tiedVoices.has(textOf(entry, "voice")))).toBe(true);
  });
});
