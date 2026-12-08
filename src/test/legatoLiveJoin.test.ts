import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fromMidi } from "../data/midiToArrangement";
import { compileArrangementToLanes, compileArrangementToPattern } from "../data/arrangementCompile";
import { planSamplerSteps, scheduleSamplerSteps } from "../audio/samplerSteps";
import { planAudioLaneEvents } from "../audio/audioLanePlan";
import { scheduleAudioLaneSamples } from "../audio/audioLaneScheduler";
import { browserSampleSink } from "../audio/browserSampleGraph";
import { createLegatoVoiceLedger } from "../audio/legatoVoices";
import { decideLegatoJoin, planLegatoJoins } from "../audio/legatoJoin";
import { planOfflineAudioLanes } from "../audio/offlineAudioLanes";
import { resolveInstrumentNote } from "../audio/sfz/instrument";
import { audioLaneReplyFields } from "../../mcp/pattern";
import { FakeAudioBuffer, FakeAudioContext } from "./helpers/fakeAudio";
import type { OfflineAudioLaneEvent } from "../audio/offlineAudioLanes";
import type { SampleLoader } from "../audio/sampleLoader";
import type { SampleAsset } from "../data/sampleCatalogue";
import type { NoteEvent } from "../types/arrangementV2";
import type { SequencerTrack } from "../types/genre";
const SUSTAIN = "vsco2ce:ViolinEnsSusVib";
const PROGRAM = join("src", "test", "fixtures", "sfz", "vsco2ce", "ViolinEnsSusVib.sfz");
const PROJECT = process.env.GROOVE_OWNER_MIDI ?? "/tmp/groove-fx/fate-echoes.mid";
const MEASURED: Record<string, number> = { "VlnEns_susVib_A2_v1.wav": 11.22, "VlnEns_susVib_B2_v1.wav": 13.12, "VlnEns_susVib_D3_v1.wav": 11.688, "VlnEns_susVib_F#3_v1.wav": 8.988, "VlnEns_susVib_A3_v1.wav": 10.716 };
const SUSTAIN_ASSET: SampleAsset = {
  assetId: SUSTAIN,
  name: "Violin Section, sustained",
  kind: "one-shot",
  seconds: 11.7,
  sfz: { url: "https://example.test/ViolinEnsSusVib.sfz", path: "ViolinEnsSusVib.sfz" },
};
function vscoLoader() {
  const programText = readFileSync(PROGRAM, "utf8");
  return {
    async load(): Promise<AudioBuffer> {
      throw new Error("unused: the strings lane is an instrument");
    },
    async loadNote(_assetId: string, pitch: number) {
      const resolved = resolveInstrumentNote(SUSTAIN_ASSET, programText, pitch, { velocity: 50 });
      if (!resolved.ok || !resolved.note) throw new Error(resolved.reason ?? `note ${pitch} has no playback`);
      const name = resolved.note.samplePath.replace(/^.*[\\/]/, "");
      const seconds = MEASURED[name] ?? 11.7;
      return { buffer: new FakeAudioBuffer(1, Math.round(seconds * 44100), 44100) as unknown as AudioBuffer, ratio: resolved.note.ratio, samplePath: resolved.note.samplePath };
    },
    decodes: () => 0,
  } as unknown as SampleLoader;
}
function laneOf(notes: Array<{ step: number; pitch: number; gate: number }>, length = 16): SequencerTrack {
  const steps = new Array<number>(length).fill(0);
  const pitch = new Array<number | null>(length).fill(null);
  const gate = new Array<number>(length).fill(0);
  for (const note of notes) {
    steps[note.step] = 1;
    pitch[note.step] = note.pitch;
    gate[note.step] = note.gate;
  }
  return { track_id: "audio", laneId: "strings", name: "弦乐", instrument: "sampler", steps, pitch, gate, sample: { assetId: SUSTAIN } } as unknown as SequencerTrack;
}
function songOf(lane: SequencerTrack) {
  return { clips: { A: { tracks: [lane] } }, sections: [{ id: "s1", slot: "A", bars: 1 }], boundaries: [0], bpm: 120 };
}
const owner = existsSync(PROJECT);
describe.skipIf(!owner)("⭐ the owner's strings, on the arrangement player's own path", () => {
  it("⭐ carries 32 and refuses 25, so 25 attacks land on a sounding chord where 57 did", async () => {
    const strings: NoteEvent[] = fromMidi(new Uint8Array(readFileSync(PROJECT))).parts.find((part) => part.name.includes("弦"))!.notes;
    const arrangement = { songId: "owner", sourceSlots: [], bars: 52, bpm: 120, tracks: [{ id: "t1", kind: "synth", name: "弦乐", instrument: "strings_lead" }] } as never;
    const compiled = compileArrangementToLanes(arrangement, { t1: strings });
    const samplerLanes = [{ sourceTrackId: "t1", lane: compiled[0]!.track }];
    const bpm = 120;
    const events = planSamplerSteps(samplerLanes, { bpm });
    expect(events).toHaveLength(60);
    expect(events.filter((event) => event.legato !== undefined)).toHaveLength(57);
    expect(events.filter((event) => event.handedOn === true)).toHaveLength(57);
    expect(events.filter((event) => event.legato !== undefined).every((event) => event.voiceRank !== undefined)).toBe(true);
    const stepSeconds = 60 / bpm / 4;
    const onsets = new Map<number, number[]>();
    const ends = new Map<number, number[]>();
    for (const event of events) {
      onsets.set(event.step, [...(onsets.get(event.step) ?? []), event.pitch]);
      ends.set(event.step, [...(ends.get(event.step) ?? []), event.step * stepSeconds + event.gateSteps * stepSeconds]);
    }
    const steps = [...onsets.keys()].sort((a, b) => a - b);
    const overlapping = steps.filter((step, index) => index > 0 && Math.max(...ends.get(steps[index - 1]!)!) > step * stepSeconds + 1e-6);
    const notesAtOverlaps = overlapping.reduce((total, step) => total + onsets.get(step)!.length, 0);
    expect(overlapping).toHaveLength(19);
    expect(notesAtOverlaps).toBe(57);
    const context = new FakeAudioContext();
    const report = await scheduleSamplerSteps(events, { context: context as never, destination: context.createGain() as never, loader: vscoLoader(), bpm });
    expect(report.problems).toEqual([]);
    expect(report.legato.joins).toBe(32);
    expect(report.legato.refusals).toHaveLength(25);
    expect(new Set(report.legato.refusals.map((refusal) => refusal.reason))).toEqual(new Set(["recording-would-run-out"]));
    expect(notesAtOverlaps - report.legato.joins).toBe(25);
    expect(context.createdBufferSources).toHaveLength(28);
    expect(report.legato.joins + context.createdBufferSources.length).toBe(strings.length);
    const at24 = (one: { atSeconds: number }) => Math.abs(one.atSeconds - 24) < 1e-6;
    expect(report.legato.refusals.filter(at24)).toHaveLength(1);
    expect(report.legato.refusals.find(at24)!.fromPitch).toBe(67);
    expect(onsets.get(steps.find((step) => Math.abs(step * stepSeconds - 24) < 1e-6)!)!).toHaveLength(3);
  });
  it("⭐ the MCP reply carries the reading: 19 changes, 57 notes, 57 requested, 0 silent", () => {
    const strings: NoteEvent[] = fromMidi(new Uint8Array(readFileSync(PROJECT))).parts.find((part) => part.name.includes("弦"))!.notes;
    const arrangement = { songId: "owner", sourceSlots: [], bars: 52, bpm: 120, tracks: [{ id: "t1", kind: "synth", name: "弦乐", instrument: "strings_lead" }] } as never;
    const pattern = compileArrangementToPattern(arrangement, { t1: strings });
    const plan = planOfflineAudioLanes(pattern, [SUSTAIN_ASSET]);
    expect(plan.legato).toBeDefined();
    const fields = audioLaneReplyFields({ lanes: [], events: 0, problems: [], legato: { planned: plan.legato! } });
    expect(fields.audioLaneLegato).toMatchObject({ overlappingChordChanges: 19, notesOnThem: 57, handedOverByTheRule: 57, refusedByTheRule: 0, attacksOnSoundingChords: 57 });
    expect((fields.audioLaneLegato as { lanes: unknown[] }).lanes).toHaveLength(1);
    expect(String(fields.audioLaneLegatoNote)).toMatch(/refusedBecause/);
  });
});
describe("⭐ the audio-lane playback plan and the browser sink", () => {
  it("⭐ marks the second note as a handover and starts one recording instead of two", async () => {
    const lane = laneOf([{ step: 0, pitch: 57, gate: 24 }, { step: 8, pitch: 64, gate: 24 }]);
    const song = songOf(lane);
    const catalogue = [SUSTAIN_ASSET];
    const plan = planAudioLaneEvents(song, catalogue);
    expect(plan.problems).toEqual([]);
    expect(plan.events).toHaveLength(2);
    expect(plan.events.map((event) => event.voiceRank)).toEqual([0, 0]);
    const first = plan.events[0]!;
    const second = plan.events[1]!;
    expect(first.legato).toBeUndefined();
    expect(first.handedOn).toBe(true);
    expect(second.handedOn).toBeUndefined();
    expect(second.legato).toMatchObject({ rank: 0, fromPitch: 57, fromSeconds: 0, overlapSeconds: 2 });
    const context = new FakeAudioContext();
    const ledger = createLegatoVoiceLedger();
    const report = await scheduleAudioLaneSamples(song, vscoLoader(), browserSampleSink(context as never, context.createGain() as never, ledger), 0, catalogue);
    expect(report.problems).toEqual([]);
    expect(report.scheduled).toBe(2);
    expect(ledger.reading().joins).toBe(1);
    expect(ledger.reading().refusals).toEqual([]);
    expect(context.createdBufferSources).toHaveLength(1);
    expect(context.createdBufferSources[0]!.started[0]!.duration).toBeUndefined();
  });
  it("⭐ releases a plain note whose gate ends before its recording, exactly as the offline sink does", async () => {
    const lane = laneOf([{ step: 0, pitch: 57, gate: 24 }]);
    const catalogue = [SUSTAIN_ASSET];
    const context = new FakeAudioContext();
    const report = await scheduleAudioLaneSamples(songOf(lane), vscoLoader(), browserSampleSink(context as never, context.createGain() as never), 0, catalogue);
    expect(report.problems).toEqual([]);
    expect(report.scheduled).toBe(1);
    expect(context.createdBufferSources).toHaveLength(1);
    expect(context.createdBufferSources[0]!.started[0]!.duration, "released rather than cut, because the recording outlasts the gate").toBeUndefined();
  });
  it("leaves a repeated pitch and a lane with no recording alone, so the boundary cases do not move", () => {
    const repeated = laneOf([{ step: 0, pitch: 60, gate: 24 }, { step: 8, pitch: 60, gate: 24 }]);
    const repeatedPlan = planAudioLaneEvents(songOf(repeated), [SUSTAIN_ASSET]);
    expect(repeatedPlan.events.map((event) => event.legato)).toEqual([undefined, undefined]);
    expect(repeatedPlan.events.map((event) => event.handedOn)).toEqual([undefined, undefined]);
    const noTempo = planAudioLaneEvents({ clips: { A: { tracks: [repeated] } }, sections: [{ id: "s1", slot: "A", bars: 1 }] }, [SUSTAIN_ASSET]);
    expect(noTempo.events.every((event) => event.legato === undefined && event.voiceRank === undefined)).toBe(true);
  });
});
describe("⭐ one rule, three callers", () => {
  const previousEndSeconds = 1.5;
  const startSeconds = 1;
  it("gives the same answer, word for word, from the offline planner, the audio-lane plan and the sampler steps", () => {
    const rule = decideLegatoJoin({ previousEndSeconds, startSeconds, previousPitch: 60, pitch: 64, technique: "sustain" });
    expect(rule.kind).toBe("legato");
    const offlineEvents: OfflineAudioLaneEvent[] = [
      { trackIndex: 0, track_id: "audio", name: "弦乐", assetId: SUSTAIN, pitch: 60, atSeconds: 0, seconds: 1.5, gainDb: 0 },
      { trackIndex: 0, track_id: "audio", name: "弦乐", assetId: SUSTAIN, pitch: 64, atSeconds: 1, seconds: 1.5, gainDb: 0 },
    ];
    const offline = planLegatoJoins(offlineEvents);
    const lane = laneOf([{ step: 0, pitch: 60, gate: 12 }, { step: 8, pitch: 64, gate: 12 }]);
    const live = planSamplerSteps([{ sourceTrackId: "t1", lane }], { bpm: 120 });
    const playback = planAudioLaneEvents(songOf(lane), [SUSTAIN_ASSET]);
    const marks = [
      offline.events.find((event) => event.legato !== undefined)!.legato!,
      live.find((event) => event.legato !== undefined)!.legato!,
      playback.events.find((event) => event.legato !== undefined)!.legato!,
    ];
    for (const mark of marks) {
      expect(mark).toMatchObject({ rank: 0, fromPitch: 60, fromSeconds: 0, overlapSeconds: 0.5 });
      expect(mark.because).toBe(rule.because);
    }
    expect(offline.events[0]!.handedOn).toBe(true);
    expect(live[0]!.handedOn).toBe(true);
    expect(playback.events[0]!.handedOn).toBe(true);
  });
  it("refuses the same pairs for the same reasons, so a repeated pitch is a new stroke on every path", () => {
    const rule = decideLegatoJoin({ previousEndSeconds, startSeconds, previousPitch: 60, pitch: 60, technique: "sustain" });
    expect(rule).toMatchObject({ kind: "bow-change", refusal: "repeated-pitch" });
    const offlineEvents: OfflineAudioLaneEvent[] = [
      { trackIndex: 0, track_id: "audio", name: "弦乐", assetId: SUSTAIN, pitch: 60, atSeconds: 0, seconds: 1.5, gainDb: 0 },
      { trackIndex: 0, track_id: "audio", name: "弦乐", assetId: SUSTAIN, pitch: 60, atSeconds: 1, seconds: 1.5, gainDb: 0 },
    ];
    const offline = planLegatoJoins(offlineEvents);
    expect(offline.reading.lanes[0]!.refusals.map((refusal) => refusal.reason)).toEqual(["repeated-pitch"]);
    expect(offline.reading.lanes[0]!.refusals[0]!.because).toBe(rule.because);
    const lane = laneOf([{ step: 0, pitch: 60, gate: 12 }, { step: 8, pitch: 60, gate: 12 }]);
    expect(planSamplerSteps([{ sourceTrackId: "t1", lane }], { bpm: 120 }).every((event) => event.legato === undefined)).toBe(true);
    expect(planAudioLaneEvents(songOf(lane), [SUSTAIN_ASSET]).events.every((event) => event.legato === undefined)).toBe(true);
  });
});
