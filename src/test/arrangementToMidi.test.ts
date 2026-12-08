import { beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ARRANGEMENT_MIDI_DIVISION, arrangementToMidi } from "../data/arrangementToMidi";
import { fromMidi } from "../data/midiToArrangement";
import { parseMidiFile } from "../audio/MidiImporter";
import type { ArrangementV2, NoteEvent, TrackKindV2, TrackV2 } from "../types/arrangementV2";
import { TOOLS } from "../../mcp/registry";
import {
  addMcpTrackNotes,
  clearMcpArrangements,
  createMcpArrangement,
  exportMcpArrangementMidi,
  getMcpArrangement,
  importMcpMidi,
  setMcpArrangementTempo,
  setMcpArrangementTimeSignature,
  setMcpTrackSteps,
} from "../../mcp/arrangement";
const note = (pitch: number, startBeats: number, lengthBeats = 1, velocity = 100): NoteEvent => ({ pitch, startBeats, lengthBeats, velocity });
const track = (id: string, name: string, kind: TrackKindV2 = "synth"): TrackV2 => ({ id, kind, name });
function arrangementOf(lanes: Array<{ track: TrackV2; notes: NoteEvent[] }>, rest: Partial<ArrangementV2> = {}): ArrangementV2 {
  return {
    songId: "test",
    tracks: lanes.map((lane) => lane.track),
    notesByTrack: Object.fromEntries(lanes.map((lane) => [lane.track.id, lane.notes])),
    sourceSlots: [],
    ...rest,
  };
}
const threeLanes = () =>
  arrangementOf([
    { track: track("t1", "Piano"), notes: [note(60, 0, 1, 100), note(64, 1.5, 0.5, 80), note(67, 2, 2, 127)] },
    { track: track("t2", "Bass"), notes: [note(36, 0, 4, 90), note(43, 4, 1, 70)] },
    { track: track("t3", "Drums", "drumkit"), notes: [note(36, 0, 0.25, 120), note(42, 0.5, 0.25, 64), note(38, 1, 0.25, 110)] },
  ]);
const partsByName = (bytes: Uint8Array) =>
  Object.fromEntries(fromMidi(bytes).parts.map((part) => [part.name, part.notes]));
const parse = (bytes: Uint8Array) => parseMidiFile(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
describe("an arrangement written as a Standard MIDI File", () => {
  it("is a format 1 file with a conductor track and one track per lane", () => {
    const file = arrangementToMidi(threeLanes());
    const parsed = parse(file.bytes);
    expect(parsed.format).toBe(1);
    expect(parsed.tracksCount).toBe(4);
    expect(parsed.division).toBe(ARRANGEMENT_MIDI_DIVISION);
    expect(file.tracks.map((entry) => entry.name)).toEqual(["Piano", "Bass", "Drums"]);
    expect(file.notes).toBe(8);
  });
  it("re-imports to the same notes, lane by lane — pitch, start, length and velocity", () => {
    const original = threeLanes();
    const parts = partsByName(arrangementToMidi(original).bytes);
    expect(Object.keys(parts)).toEqual(["Piano", "Bass", "Drums"]);
    expect(parts.Piano).toEqual([
      { pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 },
      { pitch: 64, startBeats: 1.5, lengthBeats: 0.5, velocity: 80 },
      { pitch: 67, startBeats: 2, lengthBeats: 2, velocity: 127 },
    ]);
    expect(parts.Bass).toEqual([{ pitch: 36, startBeats: 0, lengthBeats: 4, velocity: 90 }, { pitch: 43, startBeats: 4, lengthBeats: 1, velocity: 70 }]);
    expect(parts.Drums).toEqual([
      { pitch: 36, startBeats: 0, lengthBeats: 0.25, velocity: 120 },
      { pitch: 42, startBeats: 0.5, lengthBeats: 0.25, velocity: 64 },
      { pitch: 38, startBeats: 1, lengthBeats: 0.25, velocity: 110 },
    ]);
  });
  it("keeps a lane's name its own, which a track with no name event would break", () => {
    const parts = fromMidi(arrangementToMidi(threeLanes()).bytes).parts;
    expect(parts.map((part) => [part.name, part.notes[0]!.pitch])).toEqual([["Piano", 60], ["Bass", 36], ["Drums", 36]]);
  });
  it("writes an empty lane as a named track and leaves a folder out, because MIDI has no folder", () => {
    const arrangement = arrangementOf([
      { track: track("t1", "Silent"), notes: [] },
      { track: track("t2", "Piano"), notes: [note(60, 0, 1)] },
      { track: track("t3", "Group", "folder"), notes: [note(72, 0, 1)] },
    ]);
    const file = arrangementToMidi(arrangement);
    expect(file.tracks.map((entry) => entry.name)).toEqual(["Silent", "Piano"]);
    expect(fromMidi(file.bytes).parts.map((part) => part.name)).toEqual(["Piano"]);
  });
  it("round-trips the arrangement's tempo", () => {
    const file = arrangementToMidi(arrangementOf([], { bpm: 140 }));
    expect(parse(file.bytes).tempoStated).toBe(true);
    expect(fromMidi(file.bytes).tempoBpm).toBe(140);
    expect(fromMidi(arrangementToMidi(arrangementOf([], { bpm: 66 })).bytes).tempoBpm).toBe(66);
    expect(fromMidi(arrangementToMidi(arrangementOf([], { bpm: 168 })).bytes).tempoBpm).toBe(168);
  });
  it("round-trips the arrangement's time signature", () => {
    expect(fromMidi(arrangementToMidi(arrangementOf([], { timeSignature: "3/4" })).bytes).timeSignature).toBe("3/4");
    expect(fromMidi(arrangementToMidi(arrangementOf([], { timeSignature: "6/8" })).bytes).timeSignature).toBe("6/8");
    expect(fromMidi(arrangementToMidi(arrangementOf([], { timeSignature: "7/8" })).bytes).timeSignature).toBe("7/8");
    expect(fromMidi(arrangementToMidi(arrangementOf([])).bytes).timeSignature).toBe("4/4");
  });
  it("writes every tempoTrack point into the conductor track and reads the last one back", () => {
    const arrangement = arrangementOf([], { bpm: 100, tempoTrack: [{ atBar: 0, bpm: 66 }, { atBar: 4, bpm: 168 }] });
    const file = arrangementToMidi(arrangement);
    expect(file.tempoEvents).toEqual([{ atBar: 0, tick: 0, bpm: 66 }, { atBar: 4, tick: 4 * 4 * ARRANGEMENT_MIDI_DIVISION, bpm: 168 }]);
    const imported = fromMidi(file.bytes);
    expect(parse(file.bytes).tempoStated).toBe(true);
    expect(imported.tempoBpm).toBe(168);
    const fromBarZero = fromMidi(arrangementToMidi(arrangementOf([], { bpm: 100, tempoTrack: [{ atBar: 0, bpm: 66 }] })).bytes);
    expect(fromBarZero.tempoBpm).toBe(66);
  });
  it("places a tempo change by the arrangement's own bar length, not by four beats", () => {
    const file = arrangementToMidi(arrangementOf([], { timeSignature: "3/4", bpm: 90, tempoTrack: [{ atBar: 4, bpm: 150 }] }));
    expect(file.tempoEvents).toEqual([{ atBar: 0, tick: 0, bpm: 90 }, { atBar: 4, tick: 4 * 3 * ARRANGEMENT_MIDI_DIVISION, bpm: 150 }]);
    expect(fromMidi(file.bytes).timeSignature).toBe("3/4");
    expect(fromMidi(file.bytes).tempoBpm).toBe(150);
  });
  it("says what MIDI cannot carry instead of dropping it in silence", () => {
    const overlapping = arrangementOf([{ track: track("t1", "Pad"), notes: [note(60, 0, 2), note(60, 1, 2)] }]);
    expect(arrangementToMidi(overlapping).problems.join(" ")).toMatch(/overlap/);
    const finer = arrangementOf([{ track: track("t1", "Lead"), notes: [note(60, 1 / 7, 1)] }]);
    expect(arrangementToMidi(finer).problems.join(" ")).toMatch(/between ticks/);
    const silent = arrangementOf([{ track: track("t1", "Lead"), notes: [note(60, 0, 1, 0)] }]);
    expect(arrangementToMidi(silent).problems.join(" ")).toMatch(/velocity/);
    expect(fromMidi(arrangementToMidi(silent).bytes).parts[0]!.notes[0]!.velocity).toBe(1);
  });
});
describe("the MCP export of an arrangement", () => {
  beforeEach(() => {
    clearMcpArrangements();
  });
  it("returns the bytes and a .mid filename, and imports back into an equivalent arrangement", () => {
    const created = createMcpArrangement({ songId: "s" });
    const trackId = created.tracks[0]!.id;
    setMcpTrackSteps(created.arrangementId, trackId, []);
    addMcpTrackNotes(created.arrangementId, trackId, [note(60, 0, 1, 100), note(63, 1, 0.5, 90)]);
    setMcpArrangementTempo(created.arrangementId, 96);
    setMcpArrangementTimeSignature(created.arrangementId, "3/4");
    const file = exportMcpArrangementMidi(created.arrangementId);
    expect(file.filename).toBe(`${created.arrangementId}.mid`);
    expect(file.mimeType).toBe("audio/midi");
    expect(file.format).toBe(1);
    expect(file.timeSignature).toBe("3/4");
    expect(file.bpm).toBe(96);
    const target = createMcpArrangement({ songId: "s2" });
    const imported = importMcpMidi(target.arrangementId, Buffer.from(file.bytes).toString("base64"), { partIndex: "all" });
    expect(imported.tempoBpm).toBe(96);
    expect(imported.timeSignature).toBe("3/4");
    const notes = getMcpArrangement(target.arrangementId)!.notesByTrack![imported.trackIds![0]!]!;
    expect(notes).toEqual([note(60, 0, 1, 100), note(63, 1, 0.5, 90)]);
  });
  it("is registered as a writing tool that writes a real file under the output directory", () => {
    const created = createMcpArrangement({ songId: "s" });
    setMcpTrackSteps(created.arrangementId, created.tracks[0]!.id, []);
    addMcpTrackNotes(created.arrangementId, created.tracks[0]!.id, [note(60, 0, 1)]);
    const tool = TOOLS.find((candidate) => candidate.name === "export_arrangement_midi");
    expect(tool, "export_arrangement_midi must be on the MCP surface").toBeTruthy();
    expect(tool!.readOnly).toBe(false);
    const dir = mkdtempSync(join(tmpdir(), "groove-midi-"));
    const result = tool!.handler({ arrangementId: created.arrangementId, outputDir: dir }) as { path: string; bytes: number; format: number; timeSignature: string; problems: string[]; };
    expect(result.path.startsWith(dir)).toBe(true);
    expect(result.bytes).toBe(statSync(result.path).size);
    expect(parseMidiFile(new Uint8Array(readFileSync(result.path)).buffer).format).toBe(1);
    expect(fromMidi(new Uint8Array(readFileSync(result.path))).parts[0]!.notes).toEqual([note(60, 0, 1)]);
  });
});
describe("a lyric written into an arrangement's midi file", () => {
  beforeEach(() => {
    clearMcpArrangements();
  });
  it("writes the syllable as the FF 05 event the format reserves for a lyric", () => {
    const created = createMcpArrangement({ songId: "s" });
    const trackId = created.tracks[0]!.id;
    setMcpTrackSteps(created.arrangementId, trackId, []);
    addMcpTrackNotes(created.arrangementId, trackId, [{ ...note(60, 0, 1, 100), syllable: "够" }]);
    const bytes = exportMcpArrangementMidi(created.arrangementId).bytes;
    let at = -1;
    for (let i = 0; i + 3 < bytes.length; i += 1) {
      if (bytes[i] === 0xff && bytes[i + 1] === 0x05) {
        at = i;
        break;
      }
    }
    expect(at, "the file must carry a lyric meta event").toBeGreaterThan(-1);
    const length = bytes[at + 2]!;
    expect(Buffer.from(bytes.subarray(at + 3, at + 3 + length)).toString("utf8")).toBe("够");
  });
});
