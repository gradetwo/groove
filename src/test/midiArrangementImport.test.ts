import { describe, expect, it } from "vitest";
import { fromMidi, DEFAULT_UNRELEASED_LENGTH_BEATS } from "../data/midiToArrangement";
import { buildMidiFile, GBK_TRACK_NAME, GBK_TRACK_NAME_BYTES } from "./fixtures/midi_file.mjs";
import { parseMidiFile } from "../audio/MidiImporter";
import { clearMcpArrangements, createMcpArrangement, getMcpArrangement, importMcpMidi } from "../../mcp/arrangement";
import { resetTrackIdsForTests } from "../data/arrangementEdits";
import { sampledAssetForLane } from "../data/sampledInstruments";
describe("the note lengths the step importer never kept", () => {
  it("pairs a note-off with its note-on and reports the length in ticks", () => {
    const bytes = buildMidiFile({ division: 480, tracks: [{ name: "Lead", notes: [{ note: 64, startTicks: 480, durationTicks: 240 }] }] });
    const parsed = parseMidiFile(bytes.buffer);
    expect(parsed.notes).toHaveLength(1);
    expect(parsed.notes[0]!.durationTicks).toBe(240);
    expect(parsed.notes[0]!.track).toBe(0);
  });
  it("treats a note-on with velocity zero as the note-off it is", () => {
    const bytes = buildMidiFile({ tracks: [{ notes: [{ note: 60, startTicks: 0, durationTicks: 120, releaseWithVelocityZero: true }] }] });
    expect(parseMidiFile(bytes.buffer).notes[0]!.durationTicks).toBe(120);
  });
  it("pairs note-offs first-in-first-out, which is all a MIDI file allows", () => {
    const bytes = buildMidiFile({ tracks: [{ notes: [{ note: 60, startTicks: 0, durationTicks: 960 }, { note: 60, startTicks: 240, durationTicks: 240 }] }] });
    const notes = parseMidiFile(bytes.buffer).notes;
    const first = notes.find((note) => note.tick === 0)!;
    const second = notes.find((note) => note.tick === 240)!;
    expect(first.durationTicks).toBe(480);
    expect(second.durationTicks).toBe(720);
  });
  it("never gives a note a length of zero, because a zero-length note cannot sound", () => {
    const bytes = buildMidiFile({ tracks: [{ notes: [{ note: 60, startTicks: 0, durationTicks: 0 }] }] });
    expect(parseMidiFile(bytes.buffer).notes[0]!.durationTicks).toBe(1);
  });
  it("leaves a note the file never released without a length, rather than inventing one", () => {
    const bytes = buildMidiFile({ tracks: [{ notes: [{ note: 60, startTicks: 0 }] }] });
    expect(parseMidiFile(bytes.buffer).notes[0]!.durationTicks).toBeUndefined();
  });
});
describe("a MIDI file imported as arrangement parts", () => {
  it("makes one part per named track, with the names the file wrote", () => {
    const bytes = buildMidiFile({ division: 480, tracks: [{ name: "Piano", notes: [{ note: 60, startTicks: 0, durationTicks: 480 }] }, { name: "Bass", notes: [{ note: 40, startTicks: 0, durationTicks: 960 }] }] });
    const imported = fromMidi(bytes);
    expect(imported.parts.map((part) => part.name)).toEqual(["Piano", "Bass"]);
    expect(imported.parts.map((part) => part.notes.length)).toEqual([1, 1]);
  });
  it("reads a Chinese track name written in GBK", () => {
    const bytes = buildMidiFile({
      tracks: [
        { nameBytes: GBK_TRACK_NAME_BYTES, notes: [{ note: 69, startTicks: 0, durationTicks: 480 }] },
        { name: "Piano", notes: [{ note: 60, startTicks: 0, durationTicks: 480 }] },
      ],
    });
    expect(fromMidi(bytes).parts.map((part) => part.name)).toEqual([GBK_TRACK_NAME, "Piano"]);
  });
  it("turns ticks into beats with the file's own resolution", () => {
    const at480 = fromMidi(buildMidiFile({ division: 480, tracks: [{ name: "A", notes: [{ note: 60, startTicks: 240, durationTicks: 720 }] }] }));
    expect(at480.parts[0]!.notes[0]).toMatchObject({ startBeats: 0.5, lengthBeats: 1.5 });
    const at960 = fromMidi(buildMidiFile({ division: 960, tracks: [{ name: "A", notes: [{ note: 60, startTicks: 240, durationTicks: 720 }] }] }));
    expect(at960.parts[0]!.notes[0]).toMatchObject({ startBeats: 0.25, lengthBeats: 0.75 });
  });
  it("splits a format-0 file by channel, because one track there holds a whole song", () => {
    const bytes = buildMidiFile({ format: 0, tracks: [{ name: "Song", notes: [{ note: 36, startTicks: 0, durationTicks: 120, channel: 9 }, { note: 60, startTicks: 0, durationTicks: 480, channel: 0 }] }] });
    const imported = fromMidi(bytes);
    expect(imported.parts).toHaveLength(2);
    expect(imported.parts.map((part) => part.name)).toEqual(["Song (channel 10)", "Song (channel 1)"]);
    expect(imported.format).toBe(0);
  });
  it("keeps a multi-channel track together when a format-1 file uses several channels for one part", () => {
    const bytes = buildMidiFile({ format: 1, tracks: [{ name: "Keys", notes: [{ note: 60, startTicks: 0, durationTicks: 480, channel: 0 }, { note: 64, startTicks: 0, durationTicks: 480, channel: 1 }] }] });
    expect(fromMidi(bytes).parts.map((part) => part.name)).toEqual(["Keys"]);
  });
  it("names a track the file left unnamed after its position, rather than leaving it blank", () => {
    const bytes = buildMidiFile({ tracks: [{ notes: [{ note: 60, startTicks: 0, durationTicks: 480 }] }] });
    expect(fromMidi(bytes).parts[0]!.name).toBe("Track 1");
  });
  it("reports the file's tempo instead of leaving the caller to assume 120", () => {
    const bytes = buildMidiFile({ microsecondsPerQuarter: 500000, tracks: [{ name: "A", notes: [{ note: 60, startTicks: 0, durationTicks: 480 }] }] });
    expect(fromMidi(bytes).tempoBpm).toBe(120);
    const fast = buildMidiFile({ microsecondsPerQuarter: 300000, tracks: [{ name: "A", notes: [{ note: 60, startTicks: 0, durationTicks: 480 }] }] });
    expect(fromMidi(fast).tempoBpm).toBe(200);
  });
  it("reads the meter the file states, so the arrangement can be given the one it was written in", () => {
    const waltz = buildMidiFile({ tracks: [{ name: "Waltz", timeSignature: { numerator: 3, denominator: 4 }, notes: [{ note: 60, startTicks: 0, durationTicks: 480 }] }] });
    expect(fromMidi(waltz).timeSignature).toBe("3/4");
    const compound = buildMidiFile({ tracks: [{ name: "Jig", timeSignature: { numerator: 6, denominator: 8 }, notes: [{ note: 60, startTicks: 0, durationTicks: 240 }] }] });
    expect(fromMidi(compound).timeSignature).toBe("6/8");
    const silent = buildMidiFile({ tracks: [{ name: "A", notes: [{ note: 60, startTicks: 0, durationTicks: 480 }] }] });
    expect(fromMidi(silent).timeSignature).toBeUndefined();
  });
  it("sorts notes by start and then pitch, so two reads of one file agree", () => {
    const bytes = buildMidiFile({ tracks: [{ notes: [{ note: 67, startTicks: 480, durationTicks: 120 }, { note: 60, startTicks: 0, durationTicks: 120 }, { note: 64, startTicks: 480, durationTicks: 120 }] }] });
    expect(fromMidi(bytes).parts[0]!.notes.map((note) => [note.startBeats, note.pitch])).toEqual([[0, 60], [1, 64], [1, 67]]);
  });
  it("says what it could not read instead of returning an empty arrangement in silence", () => {
    const empty = fromMidi(buildMidiFile({ tracks: [{ name: "Empty", notes: [] }] }));
    expect(empty.parts).toHaveLength(0);
    expect(empty.problems.join(" ")).toContain("no notes");
    const hanging = fromMidi(buildMidiFile({ tracks: [{ name: "Pad", notes: [{ note: 60, startTicks: 0 }] }] }));
    expect(hanging.parts[0]!.notes[0]!.lengthBeats).toBe(DEFAULT_UNRELEASED_LENGTH_BEATS);
    expect(hanging.problems.join(" ")).toContain("never released");
  });
  it("carries velocity through, because an imported performance is not all one dynamic", () => {
    const bytes = buildMidiFile({ tracks: [{ name: "A", notes: [{ note: 60, velocity: 33, startTicks: 0, durationTicks: 120 }, { note: 62, velocity: 120, startTicks: 240, durationTicks: 120 }] }] });
    expect(fromMidi(bytes).parts[0]!.notes.map((note) => note.velocity)).toEqual([33, 120]);
  });
});
describe("naming an imported part's instrument, so it sounds a recording", () => {
  const twoParts = () =>
    buildMidiFile({ tracks: [{ name: "Piano", notes: [{ note: 60, startTicks: 0, durationTicks: 480 }] }, { name: "Bass", notes: [{ note: 36, startTicks: 0, durationTicks: 480 }] }] });
  const importAll = (instruments?: Record<number, string>) => {
    clearMcpArrangements();
    resetTrackIdsForTests();
    const arrangement = createMcpArrangement({ songId: "import-identity" });
    const result = importMcpMidi(arrangement.arrangementId, Buffer.from(twoParts()).toString("base64"), { partIndex: "all", ...(instruments === undefined ? {} : { instruments }) });
    return { arrangementId: arrangement.arrangementId, result, tracks: getMcpArrangement(arrangement.arrangementId)!.tracks };
  };
  it("leaves an unnamed part an anonymous synthesiser, which is what it was before", () => {
    const { tracks } = importAll();
    const imported = tracks.filter((track) => track.name === "Piano" || track.name === "Bass");
    expect(imported).toHaveLength(2);
    expect(imported.every((track) => track.instrument === undefined)).toBe(true);
    expect(imported.every((track) => track.kind === "synth")).toBe(true);
  });
  it("writes the name onto the track, and it resolves to the catalogue recording the lane plays", () => {
    const { tracks } = importAll({ 0: "piano_lead", 1: "walking_upright" });
    const piano = tracks.find((track) => track.name === "Piano")!;
    const bass = tracks.find((track) => track.name === "Bass")!;
    expect(piano.instrument).toBe("piano_lead");
    expect(bass.instrument).toBe("walking_upright");
    expect(sampledAssetForLane({ track_id: "lead", instrument: piano.instrument })).toBe("salamander-grand");
    expect(sampledAssetForLane({ track_id: "lead", instrument: bass.instrument })).toBe("dsmolken-double-bass:d-smolken-rubner-bass-pizz");
  });
  it("reports a name no recording or built-in voice serves, and does not write it", () => {
    const { result, tracks } = importAll({ 1: "banjo_lead" });
    const bass = tracks.find((track) => track.name === "Bass")!;
    expect(bass.instrument).toBeUndefined();
    expect(result.problems.join(" ")).toContain('part 2 "Bass" was named instrument "banjo_lead"');
    expect(result.problems.join(" ")).toContain("keeps its built-in voice");
  });
  it("accepts a name that means a synthesiser rather than a missing recording", () => {
    const { result, tracks } = importAll({ 0: "warm_pad" });
    expect(tracks.find((track) => track.name === "Piano")!.instrument).toBe("warm_pad");
    expect(sampledAssetForLane({ track_id: "lead", instrument: "warm_pad" })).toBeUndefined();
    expect(result.problems.join(" ")).not.toContain("warm_pad");
  });
  it("reports an index that names no part instead of silently applying nothing", () => {
    const { result, tracks } = importAll({ 5: "walking_upright" });
    expect(result.problems.join(" ")).toContain("an instrument was named for part 6");
    expect(result.problems.join(" ")).toContain("the file has 2 part(s)");
    expect(tracks.filter((track) => track.instrument !== undefined)).toEqual([]);
  });
  it("counts parts as the reader reports them, so an empty chunk cannot shift an index", () => {
    const bytes = buildMidiFile({ tracks: [{ name: "Empty", notes: [] }, { name: "Bass", notes: [{ note: 36, startTicks: 0, durationTicks: 480 }] }] });
    expect(fromMidi(bytes).parts.map((part) => part.name)).toEqual(["Bass"]);
    clearMcpArrangements();
    resetTrackIdsForTests();
    const arrangement = createMcpArrangement({ songId: "import-identity-skip" });
    const result = importMcpMidi(arrangement.arrangementId, Buffer.from(bytes).toString("base64"), { partIndex: "all", instruments: { 0: "walking_upright" } });
    const tracks = getMcpArrangement(arrangement.arrangementId)!.tracks;
    expect(tracks.find((track) => track.name === "Bass")!.instrument).toBe("walking_upright");
    expect(result.problems.join(" ")).not.toContain("an instrument was named for part");
  });
});
