import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportMasterWav } from "../audio/WavExporter";
import { FakeAudioBuffer, FakeGainNode, FakeOfflineAudioContext, FakeStereoPannerNode } from "./helpers/fakeAudio";
import { resetGs1OfflineCapability, setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
import type { OfflineAudioLaneReport } from "../audio/offlineAudioLanes";
import type { SampleAsset } from "../data/sampleCatalogue";
import type { SequencerPattern, SequencerTrack } from "../types/genre";
const SAMPLE_RATE = 44100;
const LANE_FRAMES = 441;
function laneSample(): FakeAudioBuffer {
  const buffer = new FakeAudioBuffer(1, LANE_FRAMES, SAMPLE_RATE);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.cos((2 * Math.PI * i) / 64);
  return buffer;
}
class MixingOfflineAudioContext extends FakeOfflineAudioContext {
  decoded = laneSample();
  decodeAudioData = async (): Promise<AudioBuffer> => this.decoded as unknown as AudioBuffer;
  startRendering(): Promise<FakeAudioBuffer> {
    const out = new FakeAudioBuffer(this.numberOfChannels, this.length, this.sampleRate);
    for (const source of this.createdBufferSources) {
      const buffer = source.buffer as FakeAudioBuffer | null;
      if (!buffer || source.started.length === 0 || typeof buffer.getChannelData !== "function") continue;
      const when = source.started[0]!.when;
      const at = Math.max(0, Math.round(when * this.sampleRate));
      const rate = source.playbackRate.value > 0 ? source.playbackRate.value : 1;
      const edge = source.outgoing[0]?.node;
      const gain = edge instanceof FakeGainNode ? edge.gain.value : 1;
      const data = buffer.getChannelData(0);
      for (let channel = 0; channel < out.numberOfChannels; channel += 1) {
        const target = out.getChannelData(channel);
        const limit = Math.min(target.length, at + Math.ceil(data.length / rate));
        for (let i = at; i < limit; i += 1) {
          const src = (i - at) * rate;
          const lo = Math.floor(src);
          const hi = Math.min(data.length - 1, lo + 1);
          const frac = src - lo;
          target[i] += (data[lo]! * (1 - frac) + data[hi]! * frac) * gain;
        }
      }
    }
    return Promise.resolve(out);
  }
}
function decodeWavBytes(bytes: Uint8Array): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const id = String.fromCharCode(bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "data") {
      const frames = Math.floor(size / 2);
      const out = new Float32Array(frames);
      for (let i = 0; i < frames; i += 1) out[i] = view.getInt16(body + i * 2, true) / 32768;
      return out;
    }
    offset = body + size + (size % 2);
  }
  throw new Error("the encoded WAV has no data chunk");
}
const catalogue: SampleAsset[] = [
  { assetId: "probe-impulse", name: "Probe impulse", kind: "one-shot", seconds: 0.01, url: "https://example.test/probe.wav" },
];
function audioLanePattern(track: Partial<SequencerTrack> = {}): SequencerPattern {
  const steps = new Array(16).fill(0);
  steps[0] = 1;
  const pitch = new Array(16).fill(null);
  pitch[0] = 60;
  return {
    genre_id: "custom",
    bpm: 120,
    scale: "chromatic",
    resolution: "1/16",
    totalSteps: 16,
    tracks: [{ track_id: "audio", name: "Sampler", instrument: "sampler", steps, pitch, sample: { assetId: "probe-impulse" }, ...track }],
  } as SequencerPattern;
}
function installGraph(): () => void {
  const g = globalThis as { OfflineAudioContext?: unknown; window?: { OfflineAudioContext?: unknown } };
  const previousGlobal = g.OfflineAudioContext;
  const previousWindow = g.window?.OfflineAudioContext;
  g.OfflineAudioContext = MixingOfflineAudioContext;
  if (g.window) g.window.OfflineAudioContext = MixingOfflineAudioContext;
  return () => {
    g.OfflineAudioContext = previousGlobal;
    if (g.window) g.window.OfflineAudioContext = previousWindow;
  };
}
let restoreGraph: () => void;
beforeEach(() => {
  restoreGraph = installGraph();
  setGs1OfflineCapability("unmeasured");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8), text: async () => "" }))
  );
});
afterEach(() => {
  restoreGraph();
  resetGs1OfflineCapability();
  vi.unstubAllGlobals();
});
describe("an audio lane through the real export path", () => {
  it("puts the lane's music in the exported WAV, and creates no synth voice for it", async () => {
    const pattern = audioLanePattern();
    let report: OfflineAudioLaneReport | undefined;
    const exported = await exportMasterWav(pattern, "custom", {
      audioLaneCatalogue: catalogue,
      onAudioLanes: (laneReport) => {
        report = laneReport;
      },
    });
    const samples = decodeWavBytes(new Uint8Array(await exported.blob.arrayBuffer()));
    const energy = samples.reduce((sum, value) => sum + value * value, 0);
    const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
    expect(energy).toBeGreaterThan(0);
    expect(peak).toBeGreaterThan(0.2);
    expect(report?.lanes.map((lane) => lane.name)).toEqual(["Sampler"]);
    expect(report?.problems).toEqual([]);
    const ctx = MixingOfflineAudioContext.lastInstance as MixingOfflineAudioContext;
    expect(ctx.createdOscillators).toHaveLength(0);
    expect(ctx.createdBufferSources).toHaveLength(1);
    expect(ctx.createdBufferSources[0]!.buffer).toBe(ctx.decoded);
    expect(ctx.createdBufferSources[0]!.started[0]!.when).toBe(0);
    expect(ctx.createdBufferSources[0]!.playbackRate.value).toBe(1);
  });
  it("is silent when the catalogue resolves nothing — the same render with no lane audio", async () => {
    const pattern = audioLanePattern();
    let report: OfflineAudioLaneReport | undefined;
    const exported = await exportMasterWav(pattern, "custom", {
      audioLaneCatalogue: [],
      onAudioLanes: (laneReport) => {
        report = laneReport;
      },
    });
    const samples = decodeWavBytes(new Uint8Array(await exported.blob.arrayBuffer()));
    expect(samples.reduce((sum, value) => sum + Math.abs(value), 0)).toBe(0);
    expect(report?.lanes).toEqual([]);
    expect(report?.problems[0]?.reason).toMatch(/no sample "probe-impulse"/);
  });
  it("treats a track_id spelled \"Audio\" as an audio lane instead of silencing it unplanned", async () => {
    const pattern = audioLanePattern({ track_id: "Audio" as SequencerTrack["track_id"] });
    let report: OfflineAudioLaneReport | undefined;
    const exported = await exportMasterWav(pattern, "custom", {
      audioLaneCatalogue: catalogue,
      onAudioLanes: (laneReport) => {
        report = laneReport;
      },
    });
    const samples = decodeWavBytes(new Uint8Array(await exported.blob.arrayBuffer()));
    expect(samples.reduce((sum, value) => sum + value * value, 0)).toBeGreaterThan(0);
    expect(report?.lanes).toHaveLength(1);
    expect(MixingOfflineAudioContext.lastInstance!.createdOscillators).toHaveLength(0);
  });
  it("does not sound a muted lane, and says it was not in the render", async () => {
    const pattern = audioLanePattern({ mute: true });
    let report: OfflineAudioLaneReport | undefined;
    const exported = await exportMasterWav(pattern, "custom", {
      audioLaneCatalogue: catalogue,
      onAudioLanes: (laneReport) => {
        report = laneReport;
      },
    });
    const samples = decodeWavBytes(new Uint8Array(await exported.blob.arrayBuffer()));
    expect(samples.reduce((sum, value) => sum + Math.abs(value), 0)).toBe(0);
    expect(MixingOfflineAudioContext.lastInstance!.createdBufferSources).toHaveLength(0);
    expect(report?.lanes).toEqual([]);
    expect(report?.problems[0]?.reason).toMatch(/muted/);
  });
  it("routes the lane's own gain and pan into the graph", async () => {
    const gainDb = -6.0206;
    const volume = Math.pow(10, gainDb / 20);
    const pattern = audioLanePattern({ volume, pan: -1 });
    await exportMasterWav(pattern, "custom", { audioLaneCatalogue: catalogue });
    const ctx = MixingOfflineAudioContext.lastInstance as MixingOfflineAudioContext;
    const source = ctx.createdBufferSources.find((candidate) => candidate.buffer === ctx.decoded)!;
    const gainNode = source.outgoing[0]!.node as FakeGainNode;
    expect(gainNode).toBeInstanceOf(FakeGainNode);
    expect(gainNode.gain.value).toBeCloseTo(volume, 4);
    const panner = gainNode.outgoing[0]!.node as FakeStereoPannerNode;
    expect(panner).toBeInstanceOf(FakeStereoPannerNode);
    expect(panner.pan.value).toBeCloseTo(-1, 6);
  });
  it("reports an unreadable catalogue instead of returning an empty, unexplained reply", async () => {
    const pattern = audioLanePattern();
    let report: OfflineAudioLaneReport | undefined;
    await exportMasterWav(pattern, "custom", {
      audioLaneCatalogue: [],
      audioLaneCatalogueProblem: "the sample manifest could not be read at /tmp/none/manifest.json (ENOENT)",
      onAudioLanes: (laneReport) => {
        report = laneReport;
      },
    });
    expect(report?.catalogueProblem).toMatch(/\/tmp\/none\/manifest\.json/);
  });
});
