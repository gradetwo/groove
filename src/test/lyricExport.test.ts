import { describe, expect, it } from "vitest";
import { generateMidiBytes } from "../audio/MidiExporter";
import { importMidiToPattern, parseMidiFile } from "../audio/MidiImporter";
import { toMusicXml } from "../data/musicxml";
import { fromMusicXml } from "../data/musicxmlImport";
import { fromMidi } from "../data/midiToArrangement";
import { arrangementToMidi } from "../data/arrangementToMidi";
import { TOOLS } from "../../mcp/registry";
import type { SequencerPattern, SequencerTrack } from "../types/genre";
import type { ArrangementV2, NoteEvent } from "../types/arrangementV2";
const STEPS = 16;
function lane(track_id: SequencerTrack["track_id"], name: string, instrument: string, extra: Partial<SequencerTrack> = {}): SequencerTrack {
  return { track_id, name, instrument, steps: new Array(STEPS).fill(0), ...extra };
}
const VOCAL_SYLLABLES: (string | null)[] = (() => {
  const syllables = new Array(STEPS).fill(null) as (string | null)[];
  syllables[0] = "能";
  syllables[8] = "够";
  return syllables;
})();
function sungPattern(): SequencerPattern {
  const leadSteps = new Array(STEPS).fill(0);
  leadSteps[0] = 1;
  leadSteps[4] = 1;
  leadSteps[8] = 1;
  const leadPitch = new Array(STEPS).fill(null) as (number | null)[];
  leadPitch[0] = 60;
  leadPitch[4] = 62;
  leadPitch[8] = 64;
  const kickSteps = new Array(STEPS).fill(0);
  kickSteps[0] = 1;
  return {
    genre_id: "test",
    bpm: 120,
    scale: "C major",
    swing: 0,
    totalSteps: STEPS,
    tracks: [
      lane("kick", "Kick", "kick", { steps: kickSteps }),
      lane("snare", "Snare", "snare"),
      lane("hihat", "HiHat", "hihat"),
      lane("percussion", "Perc", "percussion"),
      lane("bass", "Bass", "synth"),
      lane("chords", "Pad", "synth"),
      lane("lead", "Lead", "synth", { steps: leadSteps, pitch: leadPitch, gate: new Array(STEPS).fill(2), velocity: new Array(STEPS).fill(100), syllables: VOCAL_SYLLABLES }),
      lane("fx", "FX", "synth"),
    ],
  };
}
const bufferOf = (bytes: Uint8Array) => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBufferLike;
const parse = (bytes: Uint8Array) => parseMidiFile(bufferOf(bytes));
const soundingOf = (notes: Array<{ tick: number; note: number; channel: number; syllable?: string }>, channel: number) =>
  notes.filter((note) => note.channel === channel).map((note) => [note.tick, note.note, note.syllable]);
describe("lyrics in a MIDI export", () => {
  it("writes a 0x05 lyric on the note it is sung on, not on the note that happens to share its tick", () => {
    const bytes = generateMidiBytes({ bpm: 120, pattern: sungPattern() });
    const parsed = parse(bytes);
    expect(soundingOf(parsed.notes, 2)).toEqual([[0, 60, "能"], [480, 62, undefined], [960, 64, "够"]]);
    expect(soundingOf(parsed.notes, 9)).toEqual([[0, 36, undefined]]);
  });
  it("puts the syllables back on their own steps, so the null between them does not shift the rest", () => {
    const result = importMidiToPattern(bufferOf(generateMidiBytes({ bpm: 120, pattern: sungPattern() })), { totalSteps: STEPS, quantization: "1/16" });
    const lead = result.pattern.tracks.find((candidate) => candidate.track_id === "lead")!;
    expect(lead.syllables).toEqual(VOCAL_SYLLABLES);
    expect(result.pattern.tracks.find((candidate) => candidate.track_id === "kick")!.syllables).toBeUndefined();
  });
  it("keeps two drum lanes' words apart although every drum lane is channel 10", () => {
    const kickSteps = new Array(STEPS).fill(0);
    kickSteps[0] = 1;
    const snareSteps = new Array(STEPS).fill(0);
    snareSteps[0] = 1;
    const kickSyllables = new Array(STEPS).fill(null) as (string | null)[];
    kickSyllables[0] = "咚";
    const snareSyllables = new Array(STEPS).fill(null) as (string | null)[];
    snareSyllables[0] = "哒";
    const kickPitches = new Array(STEPS).fill(null) as (number[] | null)[];
    kickPitches[0] = [36, 43];
    const pattern: SequencerPattern = {
      genre_id: "test",
      bpm: 120,
      scale: "C major",
      totalSteps: STEPS,
      tracks: [
        lane("kick", "Kick", "kick", { steps: kickSteps, pitches: kickPitches, syllables: kickSyllables }),
        lane("snare", "Snare", "snare", { steps: snareSteps, syllables: snareSyllables }),
      ],
    };
    const result = importMidiToPattern(bufferOf(generateMidiBytes({ bpm: 120, pattern })), { totalSteps: STEPS });
    expect(result.pattern.tracks.find((candidate) => candidate.track_id === "kick")!.syllables?.[0]).toBe("咚");
    expect(result.pattern.tracks.find((candidate) => candidate.track_id === "snare")!.syllables?.[0]).toBe("哒");
  });
});
describe("lyrics in a MusicXML export", () => {
  const sung: NoteEvent[] = [
    { pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100, syllable: "能" },
    { pitch: 62, startBeats: 1, lengthBeats: 1, velocity: 100 },
    { pitch: 64, startBeats: 2, lengthBeats: 1, velocity: 100, syllable: "够" },
  ];
  it("writes a <lyric> with a <syllabic> and a <text>, on the sung notes only", () => {
    const xml = toMusicXml(sung, 1);
    expect(xml).toContain('<lyric number="1"><syllabic>single</syllabic><text>能</text></lyric>');
    expect(xml).toContain('<lyric number="1"><syllabic>single</syllabic><text>够</text></lyric>');
    expect(xml.match(/<lyric /g) ?? []).toHaveLength(2);
  });
  it("reads them back onto the same notes, in the same order", () => {
    const back = fromMusicXml(toMusicXml(sung, 1)).parts[0]!.notes;
    expect(back).toEqual(sung);
    expect(back.map((note) => [note.pitch, note.syllable])).toEqual([[60, "能"], [62, undefined], [64, "够"]]);
  });
  it("writes a tied note's lyric once, on its head, and reads it back on the one note", () => {
    const tied: NoteEvent[] = [{ pitch: 60, startBeats: 0, lengthBeats: 6, velocity: 100, syllable: "长" }];
    const xml = toMusicXml(tied, 2);
    expect(xml.match(/<lyric /g) ?? []).toHaveLength(1);
    expect(fromMusicXml(xml).parts[0]!.notes).toEqual(tied);
  });
  it("moves a lyric written under a chord member onto the note the chord hangs off", () => {
    const imported = fromMusicXml(
      `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type></note>
      <note><chord/><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><type>quarter</type><lyric number="1"><syllabic>single</syllabic><text>梦</text></lyric></note>
      <note><rest/><duration>2</duration><type>half</type></note>
    </measure>
  </part>
</score-partwise>`
    ).parts[0]!.notes;
    expect(imported).toEqual([{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100, syllable: "梦" }, { pitch: 64, startBeats: 0, lengthBeats: 1, velocity: 100 }]);
  });
  it("moves a lyric written under a tie's continuation back to the note the tie began on", () => {
    const imported = fromMusicXml(
      `<?xml version="1.0" encoding="UTF-8"?>
<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Voice</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time></attributes>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><tie type="start"/></note>
      <note><pitch><step>C</step><octave>4</octave></pitch><duration>2</duration><tie type="stop"/><lyric number="1"><syllabic>single</syllabic><text>一</text></lyric></note>
    </measure>
  </part>
</score-partwise>`
    ).parts[0]!.notes;
    expect(imported).toEqual([{ pitch: 60, startBeats: 0, lengthBeats: 4, velocity: 100, syllable: "一" }]);
  });
});
describe("the two formats together", () => {
  it("carries the lyrics from the step grid through the MIDI file and into the score, note for note", () => {
    const notes = fromMidi(generateMidiBytes({ bpm: 120, pattern: sungPattern() })).parts.find((part) => part.notes.some((note) => note.syllable))!.notes;
    expect(notes.map((note) => [note.pitch, note.startBeats, note.syllable])).toEqual([[60, 0, "能"], [62, 1, undefined], [64, 2, "够"]]);
    const back = fromMusicXml(toMusicXml(notes, 1)).parts[0]!.notes;
    expect(back).toEqual(notes);
  });
  it("carries an arrangement's lyrics through `arrangementToMidi`, chord and all", () => {
    const arrangement: ArrangementV2 = {
      songId: "s",
      tracks: [{ id: "t1", kind: "synth", name: "Voice" }],
      notesByTrack: {
        t1: [
          { pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100, syllable: "能" },
          { pitch: 64, startBeats: 0, lengthBeats: 1, velocity: 100 },
          { pitch: 62, startBeats: 1, lengthBeats: 1, velocity: 100, syllable: "够" },
        ],
      },
      sourceSlots: [],
    };
    expect(fromMidi(arrangementToMidi(arrangement).bytes).parts[0]!.notes).toEqual([
      { pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100, syllable: "能" },
      { pitch: 64, startBeats: 0, lengthBeats: 1, velocity: 100 },
      { pitch: 62, startBeats: 1, lengthBeats: 1, velocity: 100, syllable: "够" },
    ]);
  });
});
describe("a file with no lyrics", () => {
  it("imports exactly as it did before, without gaining an empty lyric anywhere", () => {
    const instrumental: SequencerPattern = {
      ...sungPattern(),
      tracks: sungPattern().tracks.map(({ syllables: _dropped, ...rest }) => rest),
    };
    const bytes = generateMidiBytes({ bpm: 120, pattern: instrumental });
    expect(parse(bytes).notes.every((note) => note.syllable === undefined)).toBe(true);
    expect(fromMidi(bytes).parts.every((part) => part.notes.every((note) => note.syllable === undefined))).toBe(true);
    expect(importMidiToPattern(bufferOf(bytes)).pattern.tracks.every((track) => track.syllables === undefined)).toBe(true);
    const notes: NoteEvent[] = [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }];
    const xml = toMusicXml(notes, 1);
    expect(xml).not.toContain("<lyric");
    expect(fromMusicXml(xml).parts[0]!.notes).toEqual(notes);
  });
});
