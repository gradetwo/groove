import { describe, expect, it } from "vitest";
import { scheduleOfflineAudioLanes, planOfflineAudioLanes } from "../audio/offlineAudioLanes";
import { createOfflineSamplerSink } from "../audio/samplerLaneSink";
import { createLegatoVoiceLedger } from "../audio/legatoVoices";
import { startSamplerNote } from "../audio/samplerVoice";
import { compileArrangementToPattern } from "../data/arrangementCompile";
import { FakeAudioBuffer, FakeAudioContext } from "./helpers/fakeAudio";
import type { SampleLoader } from "../audio/sampleLoader";
import type { SampleAsset } from "../data/sampleCatalogue";
import type { ArrangementV2, NoteEvent } from "../types/arrangementV2";
const SUSTAIN = "vsco2ce:ViolinEnsSusVib";
const PIZZ = "vsco2ce:ViolinEnsPizz";
const SUSTAIN_LANE = "strings_lead";
const PIZZ_LANE = "violin_section_pizzicato";
const RECORDING_SECONDS = 11.7;
const SAMPLE_RATE = 44100;
const asset = (assetId: string): SampleAsset => ({
  assetId,
  name: assetId,
  kind: "one-shot",
  seconds: RECORDING_SECONDS,
  sfz: { url: "https://example.test/program.sfz", path: "program.sfz" },
});
function ownerShapedNotes(chordCount = 20, holdBeats = 8.5): NoteEvent[] {
  const voicings = [[57, 60, 64], [58, 62, 65], [60, 64, 67], [62, 65, 69]];
  const notes: NoteEvent[] = [];
  for (let index = 0; index < chordCount; index += 1) {
    for (const pitch of voicings[index % voicings.length]!) {
      notes.push({ pitch, startBeats: 32 + index * 8, lengthBeats: holdBeats, velocity: 50 });
    }
  }
  return notes;
}
function arrangement(instrument = SUSTAIN_LANE): ArrangementV2 {
  return { songId: "song", sourceSlots: [], bars: 52, tracks: [{ id: "t1", kind: "synth", name: "弦乐", instrument } as never] } as ArrangementV2;
}
function loaderOf(durationSeconds = RECORDING_SECONDS): { loader: SampleLoader; loads: number } {
  const state = { loads: 0 };
  const loader = {
    async load() {
      throw new Error("unused: every lane in these criteria is an instrument");
    },
    async loadNote(_assetId: string, pitch: number) {
      state.loads += 1;
      return {
        buffer: new FakeAudioBuffer(1, Math.round(durationSeconds * SAMPLE_RATE), SAMPLE_RATE) as unknown as AudioBuffer,
        ratio: 1,
        samplePath: `${pitch}.wav`,
      };
    },
    decodes: () => state.loads,
  } as unknown as SampleLoader;
  return { loader, get loads() { return state.loads; } } as never;
}
async function render(notes: NoteEvent[], instrument = SUSTAIN_LANE, loadSeconds = RECORDING_SECONDS) {
  const pattern = compileArrangementToPattern(arrangement(instrument), { t1: notes });
  const catalogue = [asset(SUSTAIN), asset(PIZZ)];
  const plan = planOfflineAudioLanes(pattern, catalogue);
  const context = new FakeAudioContext();
  const sink = createOfflineSamplerSink({ context: context as never, destination: context.createGain() as never });
  const loader = loaderOf(loadSeconds);
  const report = await scheduleOfflineAudioLanes({ pattern, catalogue, loader: loader.loader, sink });
  return { pattern, plan, report, context, loader };
}
describe("the voices at a chord change", () => {
  it("⭐ hands every note over in the plan, and carries the sounding voice at the changes the recording can reach", async () => {
    const { plan, report, context } = await render(ownerShapedNotes());
    expect(plan.legato).toMatchObject({ overlappingOnsets: 19, notesAtOverlaps: 57, joins: 57, reattacks: 0 });
    expect(report.legato!.planned).toMatchObject({ overlappingOnsets: 19, notesAtOverlaps: 57, joins: 57 });
    const voices = report.legato!.voices!;
    expect(voices.joins).toBe(32);
    expect(voices.refusals).toHaveLength(25);
    expect(new Set(voices.refusals.map((one) => one.reason))).toEqual(new Set(["recording-would-run-out"]));
    expect(context.createdBufferSources).toHaveLength(28);
    expect(voices.joins + voices.refusals.length).toBe(57);
    expect(voices.joins + context.createdBufferSources.length).toBe(60);
    expect(context.createdBufferSources.filter((source) => source.started.length > 1)).toHaveLength(0);
    const carried = context.createdBufferSources.filter((source) => source.stopCalls.length > 1);
    expect(carried.length).toBeGreaterThan(0);
    expect(Math.max(...carried.map((source) => source.stopCalls.length))).toBe(3);
  });
  it("⭐ leaves a repeated pitch to a fresh attack at every change, while the other two lines are carried", async () => {
    const notes: NoteEvent[] = [];
    for (let index = 0; index < 4; index += 1) {
      for (const [offset, pitch] of [[0, 57 + index], [1, 60], [2, 64 + index]] as const) {
        void offset;
        notes.push({ pitch, startBeats: 32 + index * 8, lengthBeats: 8.5, velocity: 50 });
      }
    }
    const { report } = await render(notes);
    const refused = report.legato!.planned.lanes[0]!.refusals;
    expect(refused.map((one) => one.reason)).toEqual(["repeated-pitch", "repeated-pitch", "repeated-pitch"]);
    expect(refused.map((one) => one.pitch)).toEqual([60, 60, 60]);
    expect(report.legato!.planned.joins).toBe(6);
    expect(report.legato!.voices!.joins).toBe(4);
    expect(report.legato!.voices!.refusals.map((one) => one.reason)).toEqual(["recording-would-run-out", "recording-would-run-out"]);
    expect(report.legato!.voices!.refusals.map((one) => one.atSeconds)).toEqual([24, 24]);
    expect(report.legato!.voices!.refusals[0]!.because).toContain("only 3.084 s is left");
  });
  it("⭐ renders a staccato-class technique with every note its own attack, and says why", async () => {
    const { plan, report, context } = await render(ownerShapedNotes(), PIZZ_LANE);
    expect(plan.legato!.joins).toBe(0);
    expect(plan.legato!.lanes[0]!.technique).toBe("pizzicato");
    expect(plan.legato!.lanes[0]!.legatoCapable).toBe(false);
    expect(new Set(plan.legato!.lanes[0]!.refusals.map((one) => one.reason))).toEqual(new Set(["technique-is-not-sustained"]));
    expect(report.legato!.voices!.joins).toBe(0);
    expect(report.legato!.voices!.refusals).toEqual([]);
    expect(context.createdBufferSources).toHaveLength(60);
  });
  it("⭐ changes nothing when the writing has a gap, since an overlap is the rule's whole input", async () => {
    const { plan, report, context } = await render(ownerShapedNotes(20, 7));
    expect(plan.legato).toBeUndefined();
    expect(report.legato).toBeUndefined();
    expect(context.createdBufferSources).toHaveLength(60);
  });
});
describe("the voice ledger", () => {
  const buffer = new FakeAudioBuffer(1, SAMPLE_RATE * 20, SAMPLE_RATE) as unknown as AudioBuffer;
  it("carries the same node when the recording can reach, and starts a new one when it cannot", () => {
    const context = new FakeAudioContext();
    const ledger = createLegatoVoiceLedger();
    const start = () =>
      startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1, whenSeconds: 0, seconds: 4.25, releaseSeconds: 0.25 });
    const first = ledger.play({ trackIndex: 0, name: "s", rank: 0, pitch: 60, atSeconds: 0, seconds: 4.25, ratio: 1, recordingSeconds: 11.7, start });
    const second = ledger.play({
      trackIndex: 0,
      name: "s",
      rank: 0,
      pitch: 64,
      atSeconds: 4,
      seconds: 4.25,
      ratio: 1,
      recordingSeconds: 11.7,
      join: { rank: 0, fromPitch: 60, fromSeconds: 0, overlapSeconds: 0.25, because: "the bow has not stopped" },
      start,
    });
    expect(second).toBe(first);
    expect(context.createdBufferSources).toHaveLength(1);
    expect(ledger.reading().joins).toBe(1);
    const third = ledger.play({
      trackIndex: 0,
      name: "s",
      rank: 0,
      pitch: 67,
      atSeconds: 8,
      seconds: 4.25,
      ratio: 1,
      recordingSeconds: 11.7,
      join: { rank: 0, fromPitch: 64, fromSeconds: 4, overlapSeconds: 0.25, because: "the bow has not stopped" },
      start,
    });
    expect(third).not.toBe(first);
    expect(context.createdBufferSources).toHaveLength(2);
    expect(ledger.reading()).toMatchObject({ joins: 1 });
    expect(ledger.reading().refusals).toHaveLength(1);
    expect(ledger.reading().refusals[0]).toMatchObject({ reason: "recording-would-run-out", pitch: 67, fromPitch: 64 });
    expect(ledger.reading().refusals[0]!.because).toContain('4.25 s of "s"\'s recording and only 1.776 s is left');
  });
  it("refuses a handover when the voice it names is not sounding, and never joins across lanes or ranks", () => {
    const context = new FakeAudioContext();
    const ledger = createLegatoVoiceLedger();
    const start = () =>
      startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1, whenSeconds: 0, seconds: 4.25, releaseSeconds: 0.25 });
    ledger.play({ trackIndex: 0, name: "s", rank: 0, pitch: 60, atSeconds: 0, seconds: 4.25, ratio: 1, recordingSeconds: 11.7, start });
    ledger.play({
      trackIndex: 0,
      name: "s",
      rank: 1,
      pitch: 64,
      atSeconds: 4,
      seconds: 4.25,
      ratio: 1,
      recordingSeconds: 11.7,
      join: { rank: 1, fromPitch: 60, fromSeconds: 0, overlapSeconds: 0.25, because: "x" },
      start,
    });
    ledger.play({
      trackIndex: 9,
      name: "other",
      rank: 0,
      pitch: 60,
      atSeconds: 4,
      seconds: 4.25,
      ratio: 1,
      recordingSeconds: 11.7,
      join: { rank: 0, fromPitch: 60, fromSeconds: 0, overlapSeconds: 0.25, because: "x" },
      start,
    });
    expect(context.createdBufferSources).toHaveLength(3);
    expect(ledger.reading().joins).toBe(0);
    expect(ledger.reading().refusals.map((one) => one.reason)).toEqual(["no-sounding-voice", "no-sounding-voice"]);
  });
  it("refuses when the sounding voice is not the pitch the plan named, rather than carrying the wrong note", () => {
    const context = new FakeAudioContext();
    const ledger = createLegatoVoiceLedger();
    const start = () =>
      startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1, whenSeconds: 0, seconds: 4.25, releaseSeconds: 0.25 });
    ledger.play({ trackIndex: 0, name: "s", rank: 0, pitch: 60, atSeconds: 0, seconds: 4.25, ratio: 1, recordingSeconds: 11.7, start });
    ledger.play({
      trackIndex: 0,
      name: "s",
      rank: 0,
      pitch: 64,
      atSeconds: 4,
      seconds: 4.25,
      ratio: 1,
      recordingSeconds: 11.7,
      join: { rank: 0, fromPitch: 62, fromSeconds: 0, overlapSeconds: 0.25, because: "x" },
      start,
    });
    expect(ledger.reading().refusals[0]!.reason).toBe("no-sounding-voice");
    expect(ledger.reading().refusals[0]!.because).toMatch(/sounding 60, not 62/);
  });
  it("refuses a voice whose end is fixed in its node, which is a voice the take-over cannot move", () => {
    const context = new FakeAudioContext();
    const ledger = createLegatoVoiceLedger();
    const start = () =>
      startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1, whenSeconds: 0, seconds: 11.7 });
    ledger.play({ trackIndex: 0, name: "s", rank: 0, pitch: 60, atSeconds: 0, seconds: 11.7, ratio: 1, recordingSeconds: 11.7, start });
    ledger.play({
      trackIndex: 0,
      name: "s",
      rank: 0,
      pitch: 64,
      atSeconds: 4,
      seconds: 4.25,
      ratio: 1,
      recordingSeconds: 11.7,
      join: { rank: 0, fromPitch: 60, fromSeconds: 0, overlapSeconds: 0.25, because: "x" },
      start,
    });
    expect(ledger.reading().joins).toBe(0);
    expect(ledger.reading().refusals[0]!.reason).toBe("voice-cannot-be-extended");
  });
});
