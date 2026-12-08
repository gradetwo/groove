import { describe, expect, it } from "vitest";
import { audioLaneReplyFields } from "../../mcp/pattern";
import { compileArrangementToLanes, compileArrangementToPattern } from "../../src/data/arrangementCompile";
import { planOfflineAudioLanes, scheduleOfflineAudioLanes, type OfflineAudioLaneEvent, type OfflineAudioLaneSink } from "../../src/audio/offlineAudioLanes";
import type { SampleLoader } from "../../src/audio/sampleLoader";
import type { SampleAsset } from "../../src/data/sampleCatalogue";
import type { ArrangementV2 } from "../../src/types/arrangementV2";
const SAMPLE_RATE = 44100;
function fakeBuffer(frames = 441, amplitude = 1): AudioBuffer {
  const data = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) data[i] = amplitude * Math.cos((2 * Math.PI * i) / 64);
  return {
    length: frames,
    duration: frames / SAMPLE_RATE,
    sampleRate: SAMPLE_RATE,
    numberOfChannels: 1,
    getChannelData: () => data,
  } as unknown as AudioBuffer;
}
function fakeLoader(): { loader: SampleLoader; loads: string[]; notes: Array<{ assetId: string; pitch: number }> } {
  const loads: string[] = [];
  const notes: Array<{ assetId: string; pitch: number }> = [];
  const loader = {
    async load(assetId: string) {
      loads.push(assetId);
      return fakeBuffer();
    },
    async loadNote(assetId: string, pitch: number) {
      notes.push({ assetId, pitch });
      return { buffer: fakeBuffer(), ratio: 1, samplePath: `${assetId}/${pitch}.wav` };
    },
    decodes: () => loads.length + notes.length,
  } as unknown as SampleLoader;
  return { loader, loads, notes };
}
function summingSink(totalFrames: number) {
  const out = new Float32Array(totalFrames);
  const starts: Array<{ atFrame: number; gainDb: number; ratio: number; assetId: string; seconds?: number }> = [];
  const sink: OfflineAudioLaneSink = {
    start(buffer: AudioBuffer, event: OfflineAudioLaneEvent, ratio: number) {
      const atFrame = Math.round(event.atSeconds * SAMPLE_RATE);
      const gain = Math.pow(10, event.gainDb / 20);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length && atFrame + i < out.length; i += 1) out[atFrame + i] += data[i]! * gain;
      starts.push({ atFrame, gainDb: event.gainDb, ratio, assetId: event.assetId, seconds: event.seconds });
    },
  };
  const energy = () => out.reduce((sum, value) => sum + value * value, 0);
  const firstNonZero = () => out.findIndex((value) => Math.abs(value) > 1e-6);
  return { out, starts, sink, energy, firstNonZero };
}
function samplerArrangement(assetId: string, gainDb?: number): ArrangementV2 {
  return { songId: "song", sourceSlots: [], bars: 1, tracks: [{ id: "t1", kind: "sampler", name: "Drums", sample: { assetId }, ...(gainDb === undefined ? {} : { gainDb }) }] };
}
const plainAsset: SampleAsset = { assetId: "probe-impulse", name: "Probe impulse", kind: "one-shot", seconds: 0.01 };
const instrumentAsset: SampleAsset = {
  assetId: "probe-kit",
  name: "Probe kit",
  kind: "one-shot",
  seconds: 1,
  sfz: { url: "https://example.test/kit.sfz", path: "kit.sfz" },
};
describe("an arrangement's audio lane in the offline render", () => {
  it("renders a silent-but-known lane instead of reporting it skipped, and its bytes reach the mix", async () => {
    const arrangement = samplerArrangement("probe-impulse");
    const pattern = compileArrangementToPattern(arrangement, { t1: [] });
    expect(pattern.tracks[0]!.track_id).toBe("audio");
    expect(pattern.tracks[0]!.steps.every((value) => value === 0)).toBe(true);
    const plan = planOfflineAudioLanes(pattern, [plainAsset]);
    expect(plan.problems).toEqual([]);
    expect(plan.lanes).toHaveLength(1);
    const { loader, loads } = fakeLoader();
    const mix = summingSink(SAMPLE_RATE);
    const report = await scheduleOfflineAudioLanes({ pattern, catalogue: [plainAsset], loader, sink: mix.sink });
    expect(loads).toEqual(["probe-impulse"]);
    expect(report.events).toBe(1);
    expect(report.problems).toEqual([]);
    expect(mix.energy()).toBeGreaterThan(0);
    expect(mix.firstNonZero()).toBe(0);
    expect(mix.starts[0]!.atFrame).toBe(0);
    const fields = audioLaneReplyFields(report);
    expect(fields.skippedLanes).toBeUndefined();
    expect(fields.renderedAudioLanes).toEqual([{ track_id: "audio", name: "Drums" }]);
  });
  it("places an instrument's notes at their own start offsets, which is the arrangement sampler case", async () => {
    const arrangement = samplerArrangement("probe-kit");
    const pattern = compileArrangementToPattern(arrangement, { t1: [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }, { pitch: 64, startBeats: 2, lengthBeats: 1, velocity: 100 }] });
    const { loader, notes } = fakeLoader();
    const mix = summingSink(SAMPLE_RATE * 2);
    const report = await scheduleOfflineAudioLanes({ pattern, catalogue: [instrumentAsset], loader, sink: mix.sink });
    expect(notes).toEqual([{ assetId: "probe-kit", pitch: 60 }, { assetId: "probe-kit", pitch: 64 }]);
    expect(report.events).toBe(2);
    expect(report.problems).toEqual([]);
    expect(mix.starts.map((start) => start.atFrame)).toEqual([0, SAMPLE_RATE]);
    expect(mix.energy()).toBeGreaterThan(0);
    const secondNoteEnergy = mix.out.slice(SAMPLE_RATE).reduce((sum, value) => sum + value * value, 0);
    expect(secondNoteEnergy).toBeGreaterThan(0);
  });
  it("starts one voice per note when a column holds a chord, because the stack reaches the lane", async () => {
    const arrangement = samplerArrangement("probe-kit");
    const pattern = compileArrangementToPattern(arrangement, {
      t1: [
        { pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 },
        { pitch: 64, startBeats: 0, lengthBeats: 1, velocity: 100 },
        { pitch: 67, startBeats: 0, lengthBeats: 1, velocity: 100 },
      ],
    });
    expect(pattern.tracks[0]!.pitches?.[0]).toEqual([60, 64, 67]);
    const { loader, notes } = fakeLoader();
    const mix = summingSink(SAMPLE_RATE * 2);
    const report = await scheduleOfflineAudioLanes({ pattern, catalogue: [instrumentAsset], loader, sink: mix.sink });
    expect(notes).toEqual([{ assetId: "probe-kit", pitch: 60 }, { assetId: "probe-kit", pitch: 64 }, { assetId: "probe-kit", pitch: 67 }]);
    expect(report.events).toBe(3);
    expect(report.problems).toEqual([]);
    expect(mix.starts.map((start) => start.atFrame)).toEqual([0, 0, 0]);
  });
  it("applies the lane's own gain from the arrangement model, measurably", async () => {
    const gainDb = -6.0206;
    const arrangement = samplerArrangement("probe-impulse", gainDb);
    const compiled = compileArrangementToLanes(arrangement, { t1: [] });
    expect(compiled[0]!.track.volume).toBeCloseTo(0.5, 4);
    const quietPattern = compileArrangementToPattern(arrangement, { t1: [] });
    const unityPattern = compileArrangementToPattern(samplerArrangement("probe-impulse"), { t1: [] });
    const unity = summingSink(SAMPLE_RATE);
    const quiet = summingSink(SAMPLE_RATE);
    await scheduleOfflineAudioLanes({ pattern: unityPattern, catalogue: [plainAsset], loader: fakeLoader().loader, sink: unity.sink });
    await scheduleOfflineAudioLanes({ pattern: quietPattern, catalogue: [plainAsset], loader: fakeLoader().loader, sink: quiet.sink });
    const expectedGain = Math.min(2, Math.pow(10, gainDb / 20));
    expect(quiet.energy() / unity.energy()).toBeCloseTo(expectedGain * expectedGain, 3);
  });
  it("counts a partly-resolved instrument as rendered, and still reports the note that failed", async () => {
    const arrangement = samplerArrangement("probe-kit");
    const pattern = compileArrangementToPattern(arrangement, { t1: [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }, { pitch: 64, startBeats: 2, lengthBeats: 1, velocity: 100 }] });
    const partial = {
      async load() {
        throw new Error("unused");
      },
      async loadNote(_assetId: string, pitch: number) {
        if (pitch === 64) throw new Error("note 64 has no playback: the file's regions cover keys 35–59");
        return { buffer: fakeBuffer(), ratio: 1, samplePath: "kit/60.wav" };
      },
      decodes: () => 1,
    } as unknown as SampleLoader;
    const mix = summingSink(SAMPLE_RATE * 2);
    const report = await scheduleOfflineAudioLanes({ pattern, catalogue: [instrumentAsset], loader: partial, sink: mix.sink });
    expect(report.events).toBe(1);
    expect(report.lanes).toHaveLength(1);
    expect(report.problems).toHaveLength(1);
    expect(report.problems[0]!.reason).toMatch(/note 64/);
    expect(mix.energy()).toBeGreaterThan(0);
    const fields = audioLaneReplyFields(report);
    expect((fields.renderedAudioLanes as unknown[]).length).toBe(1);
    expect((fields.skippedLanes as unknown[]).length).toBe(1);
  });
  it("keeps going after a failed note, so a note outside the kit's range cannot silence the rest", async () => {
    const arrangement = samplerArrangement("probe-kit");
    const pattern = compileArrangementToPattern(arrangement, { t1: [{ pitch: 20, startBeats: 0, lengthBeats: 1, velocity: 100 }, { pitch: 40, startBeats: 2, lengthBeats: 1, velocity: 100 }] });
    const partial = {
      async load() {
        throw new Error("unused");
      },
      async loadNote(_assetId: string, pitch: number) {
        if (pitch === 20) throw new Error("note 20 has no playback: the file's regions cover keys 35–59");
        return { buffer: fakeBuffer(), ratio: 1, samplePath: "kit/40.wav" };
      },
      decodes: () => 1,
    } as unknown as SampleLoader;
    const mix = summingSink(SAMPLE_RATE * 2);
    const report = await scheduleOfflineAudioLanes({ pattern, catalogue: [instrumentAsset], loader: partial, sink: mix.sink });
    expect(report.events).toBe(1);
    expect(report.lanes).toHaveLength(1);
    expect(report.problems).toHaveLength(1);
    expect(report.problems[0]!.reason).toMatch(/note 20/);
    expect(mix.starts.map((start) => start.atFrame)).toEqual([SAMPLE_RATE]);
    expect(mix.energy()).toBeGreaterThan(0);
  });
  it("gives every note the length the lane states, so a held note ends where it was written", async () => {
    const arrangement = samplerArrangement("probe-kit");
    const pattern = compileArrangementToPattern(arrangement, {
      t1: [
        { pitch: 60, startBeats: 0, lengthBeats: 0.9, velocity: 100 },
        { pitch: 64, startBeats: 2, lengthBeats: 0.9, velocity: 100 },
        { pitch: 67, startBeats: 4, lengthBeats: 0.9, velocity: 100 },
      ],
    });
    expect(pattern.tracks[0]!.gate?.[0]).toBeCloseTo(3.6, 6);
    expect(pattern.tracks[0]!.gate?.[8]).toBeCloseTo(3.6, 6);
    const plan = planOfflineAudioLanes(pattern, [instrumentAsset]);
    expect(plan.events.map((event) => event.atSeconds)).toEqual([0, 1, 2]);
    expect(plan.events.map((event) => event.seconds)).toEqual([0.45, 0.45, 0.45]);
    const { loader } = fakeLoader();
    const mix = summingSink(SAMPLE_RATE * 3);
    await scheduleOfflineAudioLanes({ pattern, catalogue: [instrumentAsset], loader, sink: mix.sink });
    expect(mix.starts.map((start) => start.seconds)).toEqual([0.45, 0.45, 0.45]);
  });
  it("keeps notes written on consecutive steps separate, because a step grid cannot tie a note", () => {
    const arrangement = samplerArrangement("probe-kit");
    const pattern = compileArrangementToPattern(arrangement, {
      t1: [
        { pitch: 60, startBeats: 0, lengthBeats: 0.25, velocity: 100 },
        { pitch: 60, startBeats: 0.25, lengthBeats: 0.25, velocity: 100 },
        { pitch: 60, startBeats: 0.5, lengthBeats: 0.25, velocity: 100 },
      ],
    });
    expect(pattern.tracks[0]!.steps.slice(0, 3)).toEqual([1, 1, 1]);
    expect(pattern.tracks[0]!.gate?.slice(0, 3)).toEqual([1, 1, 1]);
    const plan = planOfflineAudioLanes(pattern, [instrumentAsset]);
    expect(plan.events.map((event) => event.atSeconds)).toEqual([0, 0.125, 0.25]);
    expect(plan.events.map((event) => event.seconds)).toEqual([0.125, 0.125, 0.125]);
  });
  it("reports a muted lane and does not sound it", () => {
    const arrangement: ArrangementV2 = { songId: "song", sourceSlots: [], bars: 1, tracks: [{ id: "t1", kind: "sampler", name: "Drums", sample: { assetId: "probe-impulse" }, muted: true }] };
    const pattern = compileArrangementToPattern(arrangement, { t1: [] });
    const plan = planOfflineAudioLanes(pattern, [plainAsset]);
    expect(plan.events).toEqual([]);
    expect(plan.lanes).toEqual([]);
    expect(plan.problems).toHaveLength(1);
    expect(plan.problems[0]!.reason).toMatch(/muted/);
    expect(audioLaneReplyFields({ lanes: [], events: 0, problems: plan.problems }).skippedLanes).toHaveLength(1);
  });
  it("plans a lane whose track_id is spelled \"Audio\", because the guard and the planner share one test", () => {
    const pattern = compileArrangementToPattern(samplerArrangement("probe-impulse"), { t1: [] });
    pattern.tracks[0]!.track_id = "Audio" as (typeof pattern.tracks)[number]["track_id"];
    const plan = planOfflineAudioLanes(pattern, [plainAsset]);
    expect(plan.problems).toEqual([]);
    expect(plan.lanes).toHaveLength(1);
    expect(plan.events).toHaveLength(1);
  });
  it("reports a lane whose bytes cannot be resolved, named, rather than passing silently", async () => {
    const arrangement = samplerArrangement("not-in-the-catalogue");
    const pattern = compileArrangementToPattern(arrangement, { t1: [] });
    const plan = planOfflineAudioLanes(pattern, [plainAsset]);
    expect(plan.lanes).toEqual([]);
    expect(plan.problems).toHaveLength(1);
    expect(plan.problems[0]).toMatchObject({ track_id: "audio", name: "Drums", assetId: "not-in-the-catalogue" });
    expect(plan.problems[0]!.reason).toMatch(/not-in-the-catalogue/);
    const fields = audioLaneReplyFields({ lanes: plan.lanes, events: 0, problems: plan.problems });
    const skipped = fields.skippedLanes as Array<Record<string, unknown>>;
    expect(skipped).toHaveLength(1);
    expect(skipped[0]!.name).toBe("Drums");
    expect(String(skipped[0]!.reason)).toMatch(/not-in-the-catalogue/);
  });
  it("reports an instrument whose lane carries no note to resolve, rather than inventing one", () => {
    const arrangement = samplerArrangement("probe-kit");
    const pattern = compileArrangementToPattern(arrangement, { t1: [] });
    const plan = planOfflineAudioLanes(pattern, [instrumentAsset]);
    expect(plan.events).toEqual([]);
    expect(plan.problems).toHaveLength(1);
    expect(plan.problems[0]!.reason).toMatch(/no pitched steps/);
  });
  it("reports a lane whose sample resolves but whose bytes fail to load, once, with the loader's reason", async () => {
    const arrangement = samplerArrangement("probe-impulse");
    const pattern = compileArrangementToPattern(arrangement, { t1: [] });
    const failing = {
      async load() {
        throw new Error("sample \"probe-impulse\": neither address served the bytes");
      },
      async loadNote() {
        throw new Error("unused");
      },
      decodes: () => 1,
    } as unknown as SampleLoader;
    const mix = summingSink(SAMPLE_RATE);
    const report = await scheduleOfflineAudioLanes({ pattern, catalogue: [plainAsset], loader: failing, sink: mix.sink });
    expect(report.lanes).toEqual([]);
    expect(report.events).toBe(0);
    expect(report.problems).toHaveLength(1);
    expect(report.problems[0]).toMatchObject({ track_id: "audio", name: "Drums", assetId: "probe-impulse" });
    expect(report.problems[0]!.reason).toMatch(/neither address served the bytes/);
    expect(mix.energy()).toBe(0);
    expect(audioLaneReplyFields(report).skippedLanes).toHaveLength(1);
  });
});
