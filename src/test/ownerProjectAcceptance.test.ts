import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fromMidi } from "../data/midiToArrangement";
import { compileArrangementToPattern } from "../data/arrangementCompile";
import { scheduleOfflineAudioLanes } from "../audio/offlineAudioLanes";
import { createOfflineSamplerSink } from "../audio/samplerLaneSink";
import { FakeAudioBuffer, FakeAudioContext } from "./helpers/fakeAudio";
import { resolveInstrumentNote } from "../audio/sfz/instrument";
import { legatoGapsFor } from "../data/legatoGaps";
import { chordChangeReattacks } from "../data/stringTechniques";
import type { SampleAsset } from "../data/sampleCatalogue";
import type { NoteEvent } from "../types/arrangementV2";
const PROJECT = process.env.GROOVE_OWNER_MIDI ?? "/tmp/groove-fx/fate-echoes.mid";
const PROJECT_SHA = "35d7f3e5c9fa50e9cd13fb00e22eaf0e3923848e9d4483a17b86f33c6017e323";
const PROGRAM = join("src", "test", "fixtures", "sfz", "vsco2ce", "ViolinEnsSusVib.sfz");
const PROGRAM_SHA = "4591e212cccf1cbcff0c78cf8429a8221bb0820b70cb7c8dd6685f470ace4eaa";
const PIN = "6dd651d55dde97fd4028699be9d4481f26917891";
const VIOLIN_SFZ = `https://raw.githubusercontent.com/schollz/VSCO-2-CE/${PIN}/ViolinEnsSusVib.sfz`;
const ASSET: Pick<SampleAsset, "assetId" | "sfz"> = { assetId: "vsco2ce:ViolinEnsSusVib", sfz: { url: VIOLIN_SFZ, path: "ViolinEnsSusVib.sfz" } };
const RECORDING_SECONDS = 11.7;
const present = existsSync(PROJECT);
function stringsPart(): NoteEvent[] {
  const imported = fromMidi(new Uint8Array(readFileSync(PROJECT)));
  const strings = imported.parts.find((part) => part.name.includes("弦"));
  if (!strings) throw new Error(`the project has no strings part: ${imported.parts.map((part) => part.name).join(", ")}`);
  return strings.notes;
}
describe.skipIf(!present)("the owner's project (宿命回响)", () => {
  it("says where it looked, so a skip is not mistaken for a pass", () => {
    console.log(`   owner project : ${PROJECT} (sha256 ${PROJECT_SHA.slice(0, 12)}…)`);
    expect(existsSync(PROJECT)).toBe(true);
  });
  it("is a clean standard MIDI file — the re-sent copy, not the one that arrived corrupted", () => {
    const bytes = readFileSync(PROJECT);
    expect(bytes.length).toBe(1902);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(PROJECT_SHA);
    let replaced = 0;
    for (let i = 0; i + 2 < bytes.length; i += 1) if (bytes[i] === 0xef && bytes[i + 1] === 0xbf && bytes[i + 2] === 0xbd) replaced += 1;
    expect(replaced).toBe(0);
    let offset = 14;
    let chunks = 0;
    while (offset + 8 <= bytes.length && bytes.toString("latin1", offset, offset + 4) === "MTrk") {
      offset += 8 + bytes.readUInt32BE(offset + 4);
      chunks += 1;
    }
    expect(chunks).toBe(4);
    expect(offset).toBe(bytes.length);
  });
  it("reads into the three parts the report names, with the numbers the report names", () => {
    const imported = fromMidi(new Uint8Array(readFileSync(PROJECT)));
    expect(imported.problems).toEqual([]);
    expect(imported.tempoBpm).toBe(120);
    expect(imported.division).toBe(480);
    const counts = Object.fromEntries(imported.parts.map((part) => [part.name, part.notes.length]));
    expect(counts["钢琴"]).toBe(58);
    expect(counts["弦乐"]).toBe(60);
    expect(counts["贝斯"]).toBe(80);
    expect(imported.parts.reduce((total, part) => total + part.notes.length, 0)).toBe(198);
  });
  it("⭐ writes the strings as 8.5-beat chords that overlap, shorter than the recording they play", () => {
    const strings = stringsPart();
    const byOnset = new Map<number, NoteEvent[]>();
    for (const note of strings) byOnset.set(note.startBeats, [...(byOnset.get(note.startBeats) ?? []), note]);
    const onsets = [...byOnset.keys()].sort((a, b) => a - b);
    expect(onsets).toHaveLength(20);
    expect(strings.every((note) => note.lengthBeats === 8.5)).toBe(true);
    expect([...new Set(strings.map((note) => note.velocity))]).toEqual([50]);
    expect([...new Set(strings.map((note) => note.pitch))].sort((a, b) => a - b)).toEqual([57, 58, 60, 61, 62, 64, 65, 67, 69]);
    for (let index = 0; index + 1 < onsets.length; index += 1) {
      const chord = byOnset.get(onsets[index]!)!;
      const end = Math.max(...chord.map((note) => note.startBeats + note.lengthBeats));
      expect(onsets[index + 1]! - end).toBeCloseTo(-0.5, 6);
    }
    const noteSeconds = (8.5 * 60) / 120;
    expect(noteSeconds).toBe(4.25);
    expect(noteSeconds).toBeLessThan(RECORDING_SECONDS);
    expect(RECORDING_SECONDS / noteSeconds).toBeGreaterThan(2.7);
  });
  it("resolves all 60 string notes to real VSCO recordings, and this program declares no loop", () => {
    const programText = readFileSync(PROGRAM, "utf8");
    expect(createHash("sha256").update(programText).digest("hex")).toBe(PROGRAM_SHA);
    const strings = stringsPart();
    const samples = new Set<string>();
    for (const note of strings) {
      const resolved = resolveInstrumentNote(ASSET, programText, note.pitch, { velocity: note.velocity });
      expect(resolved.ok, `note ${note.pitch} has no playback`).toBe(true);
      samples.add(resolved.note!.samplePath);
      expect(resolved.note!.loopMode).toBeUndefined();
      expect(resolved.note!.loopStartFrames).toBeUndefined();
      expect(resolved.note!.loopEndFrames).toBeUndefined();
      expect(resolved.note!.oneShot).toBeUndefined();
    }
    expect([...samples].sort()).toEqual(["VlnEns_susVib_A2_v1.wav", "VlnEns_susVib_A3_v1.wav", "VlnEns_susVib_B2_v1.wav", "VlnEns_susVib_D3_v1.wav", "VlnEns_susVib_F#3_v1.wav"]);
  });
  it("has a recording longer than the note, measured from the delivered bytes when they are here", () => {
    let seconds: number;
    try {
      const wav = readFileSync(join(process.env.GROOVE_VSCO_DIR ?? "/tmp/vsco", "strings", "VlnEns_susVib_D3_v1.wav"));
      seconds = wav.readUInt32LE(40) / (wav.readUInt16LE(22) * (wav.readUInt16LE(34) / 8)) / wav.readUInt32LE(24);
    } catch {
      return;
    }
    expect(seconds).toBeCloseTo(RECORDING_SECONDS, 1);
    expect(seconds).toBeGreaterThan(4.25);
  });
  it("⭐ locates the owner's break at a chord change: beat 48 = 24.00 s, 0.02 s from the cursor", () => {
    const strings = stringsPart();
    const bpm = 120;
    const seconds = (beats: number) => (beats * 60) / bpm;
    const onsets = [...new Set(strings.map((note) => note.startBeats))].sort((a, b) => a - b);
    expect(onsets[0]).toBe(32);
    expect(seconds(onsets[0]!)).toBe(16);
    expect(onsets).toContain(48);
    expect(seconds(48)).toBe(24);
    expect(Math.abs(seconds(48) - 23.98)).toBeLessThan(0.05);
    const chordsAt = (beat: number) => strings.filter((note) => note.startBeats === beat);
    const previousEnd = Math.max(...chordsAt(40).map((note) => note.startBeats + note.lengthBeats));
    expect(previousEnd - 48).toBeCloseTo(0.5, 6);
    const reports = chordChangeReattacks({ tracks: [{ id: "strings", name: "弦乐" }], notesByTrack: { strings } }, bpm);
    expect(reports).toHaveLength(1);
    expect(reports[0]!.changesTotal).toBe(19);
    const at48 = reports[0]!.changes.find((change) => change.atBeats === 48)!;
    expect(at48.atSeconds).toBe(24);
    expect(at48.overlapSeconds).toBe(0.25);
    expect(at48.attacks).toBe(3);
    const gaps = legatoGapsFor({ tracks: [{ id: "strings", name: "弦乐" }], notesByTrack: { strings } } as never);
    expect(gaps.filter((gap) => gap.trackName === "弦乐")).toEqual([]);
  });
  it("⭐ carries the strings at every change the recording can reach, and says where it cannot", async () => {
    const strings = stringsPart();
    const bpm = 120;
    const arrangement = { songId: "owner", sourceSlots: [], bars: 52, tracks: [{ id: "t1", kind: "synth", name: "弦乐", instrument: "strings_lead" }] } as never;
    const pattern = compileArrangementToPattern(arrangement, { t1: strings });
    const catalogue: SampleAsset[] = [
      { assetId: "vsco2ce:ViolinEnsSusVib", name: "Violin Section, sustained", kind: "one-shot", seconds: 11.7, sfz: { url: "https://example.test/ViolinEnsSusVib.sfz", path: "ViolinEnsSusVib.sfz" } },
    ];
    const programText = readFileSync(PROGRAM, "utf8");
    const measured: Record<string, number> = { "VlnEns_susVib_A2_v1.wav": 11.22, "VlnEns_susVib_B2_v1.wav": 13.12, "VlnEns_susVib_D3_v1.wav": 11.688, "VlnEns_susVib_F#3_v1.wav": 8.988, "VlnEns_susVib_A3_v1.wav": 10.716 };
    const loader = {
      async load() {
        throw new Error("unused: the strings lane is an instrument");
      },
      async loadNote(_assetId: string, pitch: number) {
        const resolved = resolveInstrumentNote(ASSET, programText, pitch, { velocity: 50 });
        if (!resolved.ok) throw new Error(resolved.reason);
        const name = resolved.note!.samplePath.replace(/^.*[\\/]/, "");
        const seconds = measured[name] ?? RECORDING_SECONDS;
        return { buffer: new FakeAudioBuffer(1, Math.round(seconds * 44100), 44100) as unknown as AudioBuffer, ratio: resolved.note!.ratio, samplePath: resolved.note!.samplePath };
      },
      decodes: () => 0,
    } as never;
    const context = new FakeAudioContext();
    const sink = createOfflineSamplerSink({ context: context as never, destination: context.createGain() as never });
    const report = await scheduleOfflineAudioLanes({ pattern, catalogue, loader, sink });
    expect(report.legato!.planned).toMatchObject({ overlappingOnsets: 19, notesAtOverlaps: 57, joins: 57, reattacks: 0 });
    expect(report.legato!.planned.lanes[0]!.technique).toBe("sustain");
    const voices = report.legato!.voices!;
    expect(voices.joins).toBe(32);
    expect(voices.refusals).toHaveLength(25);
    expect(new Set(voices.refusals.map((one) => one.reason))).toEqual(new Set(["recording-would-run-out"]));
    const at24 = (one: { atSeconds: number }) => one.atSeconds === 24;
    expect(voices.refusals.filter(at24)).toHaveLength(1);
    expect(voices.refusals.find(at24)!.fromPitch).toBe(67);
    expect(context.createdBufferSources).toHaveLength(28);
    expect(voices.joins + context.createdBufferSources.length).toBe(strings.length);
    console.log(
      `   弦乐 legato : ${report.legato!.planned.overlappingOnsets} overlapping chord change(s), ` +
        `${report.legato!.planned.notesAtOverlaps} note(s) on them, ${report.legato!.planned.joins} handed over by the rule; ` +
        `at the voice: ${voices.joins} carried, ${voices.refusals.length} refused (${[...new Set(voices.refusals.map((one) => one.reason))].join(", ")}); ` +
        `${context.createdBufferSources.length} recording(s) started for ${strings.length} notes; ` +
        `at beat 48 = 24 s: 3 attacks before, ${voices.refusals.filter(at24).length} after`
    );
  });
});
