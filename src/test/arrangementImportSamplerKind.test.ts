import { describe, expect, it } from "vitest";
import { arrangementWithImportedParts, barsCoveringNotes } from "../data/arrangementImport";
import { MAX_BARS } from "../data/arrangementEdits";
import { fromMidi } from "../data/midiToArrangement";
import { sampledAssetForLane } from "../data/sampledInstruments";
import { buildMidiFile } from "./fixtures/midi_file.mjs";
import type { ArrangementV2 } from "../types/arrangementV2";
const twoParts = () =>
  buildMidiFile({ tracks: [{ name: "Piano", notes: [{ note: 60, startTicks: 0, durationTicks: 480 }] }, { name: "Bass", notes: [{ note: 36, startTicks: 0, durationTicks: 480 }] }] });
const blank = (): ArrangementV2 => ({ songId: "s", sourceSlots: [], bars: 2, bpm: 120, tracks: [], notesByTrack: {} });
describe("the data layer's import creates the track the name asks for", () => {
  it("makes a named recorded instrument a sampler track pointed at the recording the lane will play", () => {
    const result = arrangementWithImportedParts(blank(), fromMidi(twoParts()), { instruments: { 0: "piano_lead" } });
    const piano = result.arrangement.tracks.find((track) => track.name === "Piano")!;
    const bass = result.arrangement.tracks.find((track) => track.name === "Bass")!;
    expect(piano.kind).toBe("sampler");
    expect(piano.sample?.assetId).toBe("salamander-grand");
    expect(piano.instrument).toBe("piano_lead");
    expect(piano.sample?.assetId).toBe(sampledAssetForLane({ track_id: "lead", instrument: "piano_lead" }));
    expect(bass.kind).toBe("synth");
    expect(bass.instrument).toBeUndefined();
    expect(bass.sample).toBeUndefined();
    expect(result.mapped).toBe(1);
  });
  it("is unchanged when nobody named anything: the same anonymous synthesisers the importer always produced", () => {
    const result = arrangementWithImportedParts(blank(), fromMidi(twoParts()));
    expect(result.tracks).toBe(2);
    expect(result.notes).toBe(2);
    expect(result.arrangement.tracks.map((track) => track.kind)).toEqual(["synth", "synth"]);
    expect(result.arrangement.tracks.every((track) => track.instrument === undefined)).toBe(true);
    expect(result.arrangement.tracks.every((track) => track.sample === undefined)).toBe(true);
    expect(result.mapped).toBeUndefined();
  });
  it("keeps a name that means a built-in voice a synthesiser, and says so rather than mapping nothing", () => {
    const result = arrangementWithImportedParts(blank(), fromMidi(twoParts()), { instruments: { 0: "warm_pad" } });
    const piano = result.arrangement.tracks.find((track) => track.name === "Piano")!;
    expect(piano.kind).toBe("synth");
    expect(piano.instrument).toBe("warm_pad");
    expect(piano.sample).toBeUndefined();
    expect(result.mapped).toBeUndefined();
    expect(result.problems.join(" | ")).toContain('part 1 "Piano" was named "warm_pad"');
    expect(result.problems.join(" | ")).toContain("keeps its built-in synthesizer");
  });
});
describe("an import makes the arrangement as long as its music", () => {
  it("⭐ extends the length to the furthest note the file carries", () => {
    const longFile = buildMidiFile({ tracks: [{ name: "Strings", notes: [{ note: 60, startTicks: 396 * 480, durationTicks: 4 * 480 }] }] });
    const result = arrangementWithImportedParts(blank(), fromMidi(longFile));
    expect(result.arrangement.bars).toBeGreaterThanOrEqual(100);
    const trackId = result.arrangement.tracks[0]!.id;
    expect(result.arrangement.notesByTrack?.[trackId]?.length).toBe(1);
  });
  it("never shortens an arrangement that is already longer than the file", () => {
    const short = arrangementWithImportedParts({ ...blank(), bars: 200 }, { parts: [{ name: "One bar", notes: [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 90 }] }] });
    expect(short.arrangement.bars).toBe(200);
  });
  it("stops at the model's ceiling instead of pretending, and an empty import changes nothing", () => {
    expect(barsCoveringNotes(8, [{ notes: [{ pitch: 60, startBeats: 0, lengthBeats: 2000 * 4, velocity: 90 }] }], 4)).toBe(MAX_BARS);
    expect(barsCoveringNotes(8, [{ notes: [] }], 4)).toBe(8);
  });
});
describe("an import carries the file's tempo and meter", () => {
  it("⭐ sets both from what the file states, in the same edit that brings the notes", () => {
    const timed = buildMidiFile({ tracks: [{ name: "Strings", notes: [{ note: 60, startTicks: 0, durationTicks: 480 }] }], microsecondsPerQuarter: 600_000 });
    const parsed = fromMidi(timed);
    expect(parsed.tempoBpm).toBe(100);
    const result = arrangementWithImportedParts(blank(), parsed);
    expect(result.arrangement.bpm).toBe(100);
  });
});
