import { describe, expect, it } from "vitest";
import { decodeMidiText, importMidiToPattern, parseMidiFile } from "../audio/MidiImporter";
function midiWithTrackName(nameBytes: number[]): ArrayBuffer {
  const track: number[] = [
    0x00, 0xff, 0x03, nameBytes.length, ...nameBytes, // delta 0, meta 0x03 (track name)
    0x00, 0xff, 0x2f, 0x00, // delta 0, end of track
  ];
  const bytes = [
    0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06, // MThd, length 6
    0x00, 0x00, // format 0
    0x00, 0x01, // one track
    0x00, 0x60, // 96 ticks per quarter
    0x4d, 0x54, 0x72, 0x6b, // MTrk
    (track.length >> 24) & 0xff, (track.length >> 16) & 0xff, (track.length >> 8) & 0xff, track.length & 0xff,
    ...track,
  ];
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}
const utf8 = (text: string) => [...new TextEncoder().encode(text)];
const GBK_MOJIBAKE: Record<string, string> = { "明天会更好": "Ã÷Ìì»á¸üºÃ", "鼓": "¹Ä", "贝司": "±´Ë¾" };
const gbk = (text: string) => {
  const mojibake = GBK_MOJIBAKE[text];
  if (mojibake === undefined) throw new Error(`no measured GBK bytes for "${text}" — add the pair rather than guessing`);
  return [...Buffer.from(mojibake, "latin1")];
};
describe("text in a MIDI file", () => {
  it("leaves ASCII exactly as it was", () => {
    expect(decodeMidiText(new TextEncoder().encode("Piano Template"))).toBe("Piano Template");
    expect(decodeMidiText(new Uint8Array([]))).toBe("");
  });
  it("decodes a UTF-8 name, which is what one half of the real files use", () => {
    expect(decodeMidiText(new TextEncoder().encode("钢琴"))).toBe("钢琴");
    expect(decodeMidiText(new TextEncoder().encode("明天会更好"))).toBe("明天会更好");
  });
  it("decodes a GBK name, which is what the other half use", () => {
    const mojibake = "Ã÷Ìì»á¸üºÃ";
    const bytes = new Uint8Array([...mojibake].map((character) => character.charCodeAt(0)));
    expect(decodeMidiText(bytes)).toBe("明天会更好");
    expect(decodeMidiText(new Uint8Array([...Buffer.from(mojibake, "latin1")]))).toBe("明天会更好");
  });
  it("strips the NULs a real file pads a short name with", () => {
    const padded = new Uint8Array([...Buffer.from("¹Ä    (BB)", "latin1"), 0x00]);
    expect(decodeMidiText(padded)).toBe("鼓    (BB)");
  });
  it("reads the name out of a file, not only out of a byte array", () => {
    const parsed = parseMidiFile(midiWithTrackName(utf8("钢琴")));
    expect(parsed.trackNames).toEqual(["钢琴"]);
    expect(parsed.format).toBe(0);
    expect(parsed.tracksCount).toBe(1);
  });
  it("reads a GBK name out of a file as well", () => {
    const parsed = parseMidiFile(midiWithTrackName(gbk("明天会更好")));
    expect(parsed.trackNames).toEqual(["明天会更好"]);
  });
  it("still refuses a file that is not MIDI, with the reason", () => {
    const notMidi = new ArrayBuffer(8);
    new Uint8Array(notMidi).set([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00]);
    expect(() => parseMidiFile(notMidi)).toThrow(/MThd/);
  });
});
function multiTrackMidi(): ArrayBuffer {
  const vlq = (value: number) => (value < 0x80 ? [value] : [0x81, value & 0x7f]);
  const track = (name: string, program: number, note: number, channel: number) => {
    const events = [
      ...[0x00, 0xff, 0x03, name.length, ...[...name].map((character) => character.charCodeAt(0))],
      ...[0x00, 0xc0 | channel, program], // program change at tick 0
      ...[0x00, 0x90 | channel, note, 100], // note on
      ...[...vlq(240), 0x80 | channel, note, 0], // note off, a quarter note later at 480 ticks per quarter
      ...[0x00, 0xff, 0x2f, 0x00],
    ];
    return [0x4d, 0x54, 0x72, 0x6b, (events.length >> 24) & 0xff, (events.length >> 16) & 0xff, (events.length >> 8) & 0xff, events.length & 0xff, ...events];
  };
  const conductor = [
    0x00, 0xff, 0x51, 0x03, 0x07, 0xa1, 0x20, // tempo: 500000 µs per quarter, i.e. 120 bpm
    0x00, 0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08, // 4/4
    0x00, 0xff, 0x2f, 0x00,
  ];
  const conductorTrack = [0x4d, 0x54, 0x72, 0x6b, 0x00, 0x00, 0x00, conductor.length, ...conductor];
  const body = [...conductorTrack, ...track("Bass", 33, 36, 0), ...track("Piano", 0, 60, 1), ...track("Drums", 0, 38, 9)];
  const bytes = [
    0x4d, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06,
    0x00, 0x01, // format 1: several tracks played together
    0x00, 0x04, // four tracks: one conductor and three instruments
    0x01, 0xe0, // 480 ticks per quarter
    ...body,
  ];
  const buffer = new ArrayBuffer(bytes.length);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}
describe("a multi-track MIDI file, built here", () => {
  it("reads every track, its name and its notes", () => {
    const parsed = parseMidiFile(multiTrackMidi());
    expect(parsed.format).toBe(1);
    expect(parsed.tracksCount).toBe(4);
    expect(parsed.division).toBe(480);
    expect(parsed.bpm).toBe(120);
    expect(parsed.trackNames).toEqual(["Bass", "Piano", "Drums"]);
    expect(parsed.notes.map((note) => note.note).sort((a, b) => a - b)).toEqual([36, 38, 60]);
  });
  it("places each note where its ticks say, at the file's own division", () => {
    const parsed = parseMidiFile(multiTrackMidi());
    expect(parsed.notes.every((note) => note.tick === 0)).toBe(true);
  });
  it("imports it into a pattern with the tempo it declares", () => {
    const result = importMidiToPattern(multiTrackMidi(), { totalSteps: 32 });
    expect(result.bpm).toBe(120);
    expect(result.notesFound).toBe(3);
    expect(result.pattern.tracks.length).toBeGreaterThan(0);
  });
});
