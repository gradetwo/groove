import { describe, expect, it } from "vitest";
import { resolveInstrumentNote, loopModeOf } from "../audio/sfz/instrument";
import { createSampleLoader } from "../audio/sampleLoader";
import { scheduleOfflineAudioLanes } from "../audio/offlineAudioLanes";
import { startSamplerNote } from "../audio/samplerVoice";
import { FakeAudioBuffer, FakeBufferSourceNode, FakeGainNode, FakeOfflineAudioContext } from "./helpers/fakeAudio";
import type { SampleAsset } from "../data/sampleCatalogue";
import type { SequencerPattern } from "../types/genre";
const RATE = 44100;
const SAMPLE_SECONDS = 0.6;
const NOTE_SECONDS = 4;
const RENDER_SECONDS = 5;
const asset: Pick<SampleAsset, "assetId" | "sfz"> = { assetId: "test:sustain", sfz: { url: "https://example.test/prog.sfz", path: "prog.sfz" } };
const LOOP_START_FRAMES = 4410;
const LOOP_END_FRAMES = 17640;
const sfz = (regionLines: readonly string[]): string => ["<control>", "default_path=Samples/", "<global>", "pitch_keycenter=60", "<region>", "sample=tone.wav", "lokey=60", "hikey=60", ...regionLines].join("\n");
const LOOP_CONTINUOUS = sfz(["loop_mode=loop_continuous", `loop_start=${LOOP_START_FRAMES}`, `loop_end=${LOOP_END_FRAMES}`]);
const LOOP_SUSTAIN = sfz(["loop_mode=loop_sustain", `loop_start=${LOOP_START_FRAMES}`, `loop_end=${LOOP_END_FRAMES}`]);
const LOOP_WITHOUT_POINTS = sfz(["loop_mode=loop_continuous"]);
const LOOP_END_ZERO = sfz(["loop_mode=loop_continuous", "loop_start=0", "loop_end=0"]);
const ONE_SHOT = sfz(["loop_mode=one_shot"]);
const NO_LOOP = sfz([]);
function toneBuffer(): FakeAudioBuffer {
  const buffer = new FakeAudioBuffer(1, Math.round(RATE * SAMPLE_SECONDS), RATE);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / RATE);
  return buffer;
}
class LoopAwareOfflineContext extends FakeOfflineAudioContext {
  decodeAudioData = async (): Promise<AudioBuffer> => toneBuffer() as unknown as AudioBuffer;
  startRendering(): Promise<FakeAudioBuffer> {
    const out = new FakeAudioBuffer(1, this.length, this.sampleRate);
    const target = out.getChannelData(0);
    for (const source of this.createdBufferSources as FakeBufferSourceNode[]) {
      const buffer = source.buffer as unknown as FakeAudioBuffer | null;
      if (!buffer || source.started.length === 0) continue;
      const data = buffer.getChannelData(0);
      const when = source.started[0]!.when;
      const rate = source.playbackRate.value > 0 ? source.playbackRate.value : 1;
      const edge = source.outgoing[0]?.node;
      const gain = edge instanceof FakeGainNode ? edge.gain.value : 1;
      const startedAt = Math.max(0, Math.round(when * this.sampleRate));
      const scheduled = source.started[0]!.duration;
      const explicitStops = source.stopCalls.filter((value): value is number => typeof value === "number");
      const stopAt = Math.min(explicitStops.length ? Math.min(...explicitStops) : Number.POSITIVE_INFINITY, scheduled === undefined || source.loop ? Number.POSITIVE_INFINITY : when + scheduled);
      const stopFrame = Number.isFinite(stopAt) ? Math.round(stopAt * this.sampleRate) : Number.POSITIVE_INFINITY;
      const loopStart = source.loop ? Math.max(0, Math.round((source.loopStart || 0) * this.sampleRate)) : 0;
      const loopEnd = source.loop ? Math.round((source.loopEnd || buffer.duration) * this.sampleRate) : 0;
      const looping = source.loop && loopEnd > loopStart;
      const limit = Math.min(target.length, stopFrame);
      for (let i = startedAt; i < limit; i += 1) {
        let position = (i - startedAt) * rate;
        if (looping && position >= loopEnd) position = loopStart + ((position - loopStart) % (loopEnd - loopStart));
        const low = Math.floor(position);
        if (low < 0 || low >= data.length) continue;
        const high = Math.min(data.length - 1, low + 1);
        const fraction = position - low;
        target[i] += (data[low]! * (1 - fraction) + data[high]! * fraction) * gain;
      }
    }
    return Promise.resolve(out);
  }
}
const laneAsset: SampleAsset = {
  assetId: "test:sustain",
  name: "sustain",
  kind: "loop",
  seconds: SAMPLE_SECONDS,
  url: "https://example.test/none",
  sfz: { url: "https://example.test/prog.sfz", path: "prog.sfz" },
};
function pattern(noteSeconds: number): SequencerPattern {
  const gateSteps = (noteSeconds * 120 * 4) / 60;
  return {
    genre_id: "custom",
    bpm: 120,
    scale: "chromatic",
    resolution: "1/16",
    totalSteps: 32,
    tracks: [
      {
        track_id: "audio",
        laneId: "sampler-1",
        name: "Strings",
        instrument: "sampler",
        steps: [1, ...new Array(31).fill(0)],
        velocity: [100, ...new Array(31).fill(0)],
        pitch: [60, ...new Array(31).fill(0)],
        gate: [gateSteps, ...new Array(31).fill(1)],
        sample: { assetId: "test:sustain" },
      },
    ],
  } as unknown as SequencerPattern;
}
async function renderProgram(program: string, noteSeconds = NOTE_SECONDS): Promise<{ channel: Float32Array; sources: FakeBufferSourceNode[] }> {
  const context = new LoopAwareOfflineContext(1, Math.round(RATE * RENDER_SECONDS), RATE);
  const loader = createSampleLoader(
    async () => toneBuffer() as unknown as AudioBuffer,
    [laneAsset],
    async () => program
  );
  await scheduleOfflineAudioLanes({
    catalogue: [laneAsset],
    pattern: pattern(noteSeconds),
    loader,
    sink: {
      start(buffer, event, ratio, note) {
        startSamplerNote({
          context: context as never,
          destination: context.createGain() as never,
          buffer,
          ratio,
          whenSeconds: Math.max(0, event.atSeconds),
          seconds: event.seconds ?? buffer.duration,
          ...(note?.loopMode === undefined ? {} : { loopMode: note.loopMode }),
          ...(note?.loopStartFrames === undefined ? {} : { loopStartFrames: note.loopStartFrames }),
          ...(note?.loopEndFrames === undefined ? {} : { loopEndFrames: note.loopEndFrames }),
        });
      },
    },
  });
  const rendered = await context.startRendering();
  return { channel: rendered.getChannelData(0) as Float32Array, sources: context.createdBufferSources };
}
function windowRms(channel: Float32Array, from: number, to: number): number[] {
  const window = Math.round(0.05 * RATE);
  const values: number[] = [];
  for (let start = Math.round(from * RATE); start + window <= Math.round(to * RATE); start += window) {
    let sum = 0;
    for (let i = start; i < start + window; i += 1) sum += channel[i]! * channel[i]!;
    values.push(Math.sqrt(sum / window));
  }
  return values;
}
const ratio = (values: readonly number[]): number => Math.min(...values) / (values.reduce((a, b) => a + b, 0) / values.length);
describe("SFZ loop_mode in the resolver", () => {
  it("reads the two looping values and the frames they loop between", () => {
    const resolved = resolveInstrumentNote(asset, LOOP_CONTINUOUS, 60).note;
    expect(resolved?.loopMode).toBe("loop_continuous");
    expect(resolved?.loopStartFrames).toBe(LOOP_START_FRAMES);
    expect(resolved?.loopEndFrames).toBe(LOOP_END_FRAMES);
    expect(resolveInstrumentNote(asset, LOOP_SUSTAIN, 60).note?.loopMode).toBe("loop_sustain");
  });
  it("leaves a region that asks for no loop without a loop mode, one_shot included", () => {
    expect(resolveInstrumentNote(asset, NO_LOOP, 60).note?.loopMode).toBeUndefined();
    expect(resolveInstrumentNote(asset, ONE_SHOT, 60).note?.loopMode).toBeUndefined();
    expect(resolveInstrumentNote(asset, ONE_SHOT, 60).note?.oneShot).toBe(true);
    expect(resolveInstrumentNote(asset, sfz(["loop_mode=no_loop"]), 60).note?.loopMode).toBeUndefined();
  });
  it("does not invent loop points the file did not write", () => {
    const resolved = resolveInstrumentNote(asset, LOOP_WITHOUT_POINTS, 60).note;
    expect(resolved?.loopMode).toBe("loop_continuous");
    expect(resolved?.loopStartFrames).toBeUndefined();
    expect(resolved?.loopEndFrames).toBeUndefined();
  });
  it("accepts only the spellings sfizz accepts", () => {
    expect(loopModeOf("loop_continuous")).toBe("loop_continuous");
    expect(loopModeOf("LOOP_SUSTAIN")).toBe("loop_sustain");
    expect(loopModeOf("one_shot")).toBe("one_shot");
    expect(loopModeOf("continuous")).toBeUndefined();
    expect(loopModeOf("sustain")).toBeUndefined();
    expect(loopModeOf("loop_until_release")).toBeUndefined();
    expect(loopModeOf("loop_continuous_release")).toBeUndefined();
    expect(loopModeOf(undefined)).toBeUndefined();
  });
});
describe("SFZ loop_mode on the voice", () => {
  it("sets the node's loop surface to the region's own frames, in the buffer's time", () => {
    const context = new FakeOfflineAudioContext(1, RATE, RATE);
    const buffer = toneBuffer() as unknown as AudioBuffer;
    const voice = startSamplerNote({
      context: context as never,
      destination: context.createGain() as never,
      buffer,
      ratio: 1,
      loopMode: "loop_continuous",
      loopStartFrames: LOOP_START_FRAMES,
      loopEndFrames: LOOP_END_FRAMES,
    });
    const source = context.createdBufferSources[0]!;
    expect(source.loop).toBe(true);
    expect(source.loopStart).toBeCloseTo(LOOP_START_FRAMES / RATE, 9);
    expect(source.loopEnd).toBeCloseTo(LOOP_END_FRAMES / RATE, 9);
    expect(voice.looping).toBe(true);
  });
  it("loops the whole recording when the file gives no loop points", () => {
    const context = new FakeOfflineAudioContext(1, RATE, RATE);
    startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer: toneBuffer() as unknown as AudioBuffer, ratio: 1, loopMode: "loop_continuous" });
    const source = context.createdBufferSources[0]!;
    expect(source.loop).toBe(true);
    expect(source.loopStart).toBe(0);
    expect(source.loopEnd).toBeCloseTo(SAMPLE_SECONDS, 6);
  });
  it("refuses a degenerate loop rather than silencing the note, which is where sfizz and this differ", () => {
    const context = new FakeOfflineAudioContext(1, RATE, RATE);
    const voice = startSamplerNote({
      context: context as never,
      destination: context.createGain() as never,
      buffer: toneBuffer() as unknown as AudioBuffer,
      ratio: 1,
      loopMode: "loop_continuous",
      loopStartFrames: 0,
      loopEndFrames: 0,
    });
    expect(context.createdBufferSources[0]!.loop).toBe(false);
    expect(voice.looping).toBe(false);
  });
  it("does not loop a region that declared no loop", () => {
    const context = new FakeOfflineAudioContext(1, RATE, RATE);
    const voice = startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer: toneBuffer() as unknown as AudioBuffer, ratio: 1 });
    expect(context.createdBufferSources[0]!.loop).toBe(false);
    expect(voice.looping).toBe(false);
  });
  it("gives a looped note the note's end as a stop, not as a start duration", () => {
    const context = new FakeOfflineAudioContext(1, RATE, RATE);
    startSamplerNote({
      context: context as never,
      destination: context.createGain() as never,
      buffer: toneBuffer() as unknown as AudioBuffer,
      ratio: 1,
      whenSeconds: 2,
      seconds: 0.45,
      loopMode: "loop_continuous",
      loopStartFrames: LOOP_START_FRAMES,
      loopEndFrames: LOOP_END_FRAMES,
    });
    const source = context.createdBufferSources[0]!;
    expect(source.started[0]).toEqual({ when: 2, offset: 0 });
    expect(source.stopCalls).toEqual([2.45]);
  });
  it("exits the loop on a key release for loop_sustain, and stops outright for loop_continuous", () => {
    const make = (loopMode: "loop_sustain" | "loop_continuous") => {
      const context = new FakeOfflineAudioContext(1, RATE, RATE);
      const voice = startSamplerNote({
        context: context as never,
        destination: context.createGain() as never,
        buffer: toneBuffer() as unknown as AudioBuffer,
        ratio: 1,
        loopMode,
        loopStartFrames: LOOP_START_FRAMES,
        loopEndFrames: LOOP_END_FRAMES,
      });
      voice.stop(1);
      return context.createdBufferSources[0]!;
    };
    expect(make("loop_sustain").loop).toBe(false);
    expect(make("loop_continuous").loop).toBe(true);
  });
});
describe("SFZ loop_mode through the render chain", () => {
  it("carries the loop fields from the SFZ to the sink", async () => {
    const { sources } = await renderProgram(LOOP_SUSTAIN);
    expect(sources).toHaveLength(1);
    expect(sources[0]!.loop).toBe(true);
    expect(sources[0]!.loopStart).toBeCloseTo(LOOP_START_FRAMES / RATE, 9);
  });
  it("⭐ a note twenty times its sample's length keeps its level instead of collapsing", async () => {
    const { channel } = await renderProgram(LOOP_CONTINUOUS);
    const values = windowRms(channel, 0, NOTE_SECONDS);
    const fluctuation = ratio(values);
    expect(fluctuation).toBeGreaterThanOrEqual(0.5);
    expect(Math.min(...values)).toBeGreaterThan(0);
  });
  it("⚠️ one_shot still does not loop: its envelope decays to silence and stays there", async () => {
    const { channel, sources } = await renderProgram(ONE_SHOT);
    expect(sources[0]!.loop).toBe(false);
    const early = windowRms(channel, 0, SAMPLE_SECONDS);
    const late = windowRms(channel, SAMPLE_SECONDS, NOTE_SECONDS);
    expect(Math.min(...early)).toBeGreaterThan(0.1);
    expect(Math.max(...late)).toBe(0);
  });
  it("⚠️ a region that declares nothing still does not loop", async () => {
    const { channel, sources } = await renderProgram(NO_LOOP);
    expect(sources[0]!.loop).toBe(false);
    expect(Math.max(...windowRms(channel, SAMPLE_SECONDS, NOTE_SECONDS))).toBe(0);
  });
  it("a declared loop with no declared frames loops the whole recording, as sfizz does", async () => {
    const { channel, sources } = await renderProgram(LOOP_WITHOUT_POINTS);
    expect(sources[0]!.loop).toBe(true);
    expect(ratio(windowRms(channel, 0, NOTE_SECONDS))).toBeGreaterThanOrEqual(0.5);
  });
  it("a degenerate loop plays the recording through rather than going silent", async () => {
    const { channel, sources } = await renderProgram(LOOP_END_ZERO);
    expect(sources[0]!.loop).toBe(false);
    expect(Math.min(...windowRms(channel, 0, SAMPLE_SECONDS))).toBeGreaterThan(0.1);
    expect(Math.max(...windowRms(channel, SAMPLE_SECONDS, NOTE_SECONDS))).toBe(0);
  });
});
