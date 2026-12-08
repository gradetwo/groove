import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { exportMasterWav } from "../audio/WavExporter";
import { createSampleLoader } from "../audio/sampleLoader";
import { browserSampleDecoder } from "../audio/browserSampleGraph";
import { FakeAudioBuffer, FakeAudioParam, FakeGainNode, FakeOfflineAudioContext } from "./helpers/fakeAudio";
import { fingerprintChannels } from "./helpers/timbre";
import { resetGs1OfflineCapability, setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
import { samplePeakDb } from "../audio/analysisMetrics";
import type { SampleAsset } from "../data/sampleCatalogue";
import type { SequencerPattern, SequencerTrack } from "../types/genre";
const SAMPLE_RATE = 44100;
const SAMPLE_FRAMES = Math.round(SAMPLE_RATE * 1.2);
const SAMPLE_HZ = 220;
const NOTE_SECONDS = 0.5;
const VSCO_SFZ = [
  "<control>",
  "",
  "default_path=Woodwinds\\Bassoon\\stac\\",
  "",
  "<global>",
  "",
  "ampeg_attack=0.001",
  "ampeg_release=0.7",
  "",
  "<group> //Begin Group for entire instrument",
  "",
  "<region>",
  "sample=PSBassoon_C2_v2_rr1.wav",
  "lokey=36",
  "hikey=59",
  "pitch_keycenter=60",
  "lovel=0",
  "hivel=127",
  "",
  "<region>",
  "sample=PSBassoon_D#2_v2_rr1.wav",
  "lokey=60",
  "hikey=72",
  "pitch_keycenter=60",
  "lovel=0",
  "hivel=127",
  "",
].join("\n");
const SAMPLE_PATHS = ["Woodwinds/Bassoon/stac/PSBassoon_C2_v2_rr1.wav", "Woodwinds/Bassoon/stac/PSBassoon_D#2_v2_rr1.wav"];
function startMirror(): Promise<{ server: Server; root: string; requested: string[]; sfzRequests: () => number }> {
  const requested: string[] = [];
  let sfzRequests = 0;
  const server = createServer((request, response) => {
    const url = request.url ?? "";
    requested.push(url);
    const decoded = decodeURIComponent(url);
    if (decoded === "/vsco2ce/BassoonStac.sfz") {
      sfzRequests += 1;
      response.writeHead(200, { "content-type": "text/plain" });
      response.end(VSCO_SFZ);
      return;
    }
    if (SAMPLE_PATHS.some((path) => decoded === `/vsco2ce/${path}`)) {
      response.writeHead(200, { "content-type": "audio/wav" });
      response.end(Buffer.alloc(64, 7));
      return;
    }
    response.writeHead(404);
    response.end("not found");
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, root: `http://127.0.0.1:${port}`, requested, sfzRequests: () => sfzRequests });
    });
  });
}
class MixingOfflineAudioContext extends FakeOfflineAudioContext {
  decodedAssets: string[] = [];
  decoder: (assetId: string) => FakeAudioBuffer = () => laneSample();
  decodeAudioData = async (): Promise<AudioBuffer> => {
    return laneSample() as unknown as AudioBuffer;
  };
  startRendering(): Promise<FakeAudioBuffer> {
    const out = new FakeAudioBuffer(this.numberOfChannels, this.length, this.sampleRate);
    for (const source of this.createdBufferSources) {
      const buffer = source.buffer as FakeAudioBuffer | null;
      if (!buffer || source.started.length === 0 || typeof buffer.getChannelData !== "function") continue;
      const when = source.started[0]!.when;
      const at = Math.max(0, Math.round(when * this.sampleRate));
      const rate = source.playbackRate.value > 0 ? source.playbackRate.value : 1;
      const edge = source.outgoing[0]?.node;
      const gainParam = edge instanceof FakeGainNode ? edge.gain : undefined;
      const data = buffer.getChannelData(0);
      const explicitStops = source.stopCalls.filter((when): when is number => typeof when === "number");
      const scheduled = source.started[0]!.duration;
      const stopAt = Math.min(explicitStops.length > 0 ? Math.min(...explicitStops) : Number.POSITIVE_INFINITY, scheduled === undefined ? Number.POSITIVE_INFINITY : when + scheduled);
      const stopFrame = Number.isFinite(stopAt) ? Math.round(stopAt * this.sampleRate) : Number.POSITIVE_INFINITY;
      for (let channel = 0; channel < out.numberOfChannels; channel += 1) {
        const target = out.getChannelData(channel);
        const limit = Math.min(target.length, at + Math.ceil(data.length / rate), stopFrame);
        for (let i = at; i < limit; i += 1) {
          const src = (i - at) * rate;
          const lo = Math.floor(src);
          const hi = Math.min(data.length - 1, lo + 1);
          const frac = src - lo;
          const gain = gainParam ? gainAt(gainParam, i / this.sampleRate) : 1;
          target[i] += (data[lo]! * (1 - frac) + data[hi]! * frac) * gain;
        }
      }
    }
    return Promise.resolve(out);
  }
}
function laneSample(): FakeAudioBuffer {
  const buffer = new FakeAudioBuffer(1, SAMPLE_FRAMES, SAMPLE_RATE);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i += 1) data[i] = Math.cos((2 * Math.PI * i) / 37);
  return buffer;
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
function gainAt(param: FakeAudioParam, t: number): number {
  const events = [...param.events].sort((a, b) => a.time - b.time);
  let previous = { value: param.value, time: 0, ramp: false };
  for (const event of events) {
    if (event.time <= t) {
      previous = { value: event.value, time: event.time, ramp: event.type !== "setValueAtTime" };
      continue;
    }
    if (!previous.ramp) return previous.value;
    const span = event.time - previous.time;
    if (span <= 0) return event.value;
    return previous.value + (event.value - previous.value) * ((t - previous.time) / span);
  }
  return previous.value;
}
function energyOf(samples: Float32Array): number {
  let energy = 0;
  for (const value of samples) energy += value * value;
  return energy;
}
function windowPeakDb(samples: Float32Array, fromSeconds: number, toSeconds: number, sampleRate = SAMPLE_RATE): number {
  const from = Math.max(0, Math.round(fromSeconds * sampleRate));
  const to = Math.min(samples.length, Math.round(toSeconds * sampleRate));
  let peak = 0;
  for (let i = from; i < to; i += 1) peak = Math.max(peak, Math.abs(samples[i]!));
  return peak === 0 ? Number.NEGATIVE_INFINITY : 20 * Math.log10(peak);
}
function bandL1(a: Float32Array, b: Float32Array, sampleRate: number): number {
  const left = fingerprintChannels([a], sampleRate).bandDb;
  const right = fingerprintChannels([b], sampleRate).bandDb;
  return left.reduce((sum, value, index) => sum + Math.abs(value - right[index]!), 0);
}
function vscoPattern(): SequencerPattern {
  const steps = new Array(16).fill(0);
  const pitch = new Array(16).fill(null);
  const laneNotes = [{ step: 0, pitch: 48 }, { step: 4, pitch: 55 }, { step: 8, pitch: 62 }, { step: 12, pitch: 67 }];
  for (const { step, pitch: note } of laneNotes) {
    steps[step] = 1;
    pitch[step] = note;
  }
  return {
    genre_id: "custom",
    bpm: 120,
    scale: "chromatic",
    resolution: "1/16",
    totalSteps: 16,
    tracks: [
      {
        track_id: "audio",
        laneId: "sampler-1",
        name: "VSCO Bassoon",
        instrument: "sampler",
        steps,
        velocity: new Array(16).fill(100),
        pitch,
        gate: new Array(16).fill(1),
        sample: { assetId: "vsco2ce:BassoonStac" },
      } as unknown as SequencerTrack,
    ],
  };
}
function controlPattern(pattern: SequencerPattern): SequencerPattern {
  return {
    ...pattern,
    tracks: pattern.tracks.map((track) => ({
      ...track,
      steps: track.steps.map(() => 0),
      pitch: (track.pitch ?? track.steps).map(() => null),
    })),
  };
}
function vscoAsset(mirrorRoot: string): SampleAsset {
  return {
    assetId: "vsco2ce:BassoonStac",
    name: "Bassoon, staccato",
    kind: "one-shot",
    seconds: 29.458163,
    sfz: {
      url: "https://raw.githubusercontent.invalid/schollz/VSCO-2-CE/6dd651d55dde97fd4028699be9d4481f26917891/BassoonStac.sfz",
      fallbackUrl: `${mirrorRoot}/vsco2ce/BassoonStac.sfz`,
      path: "BassoonStac.sfz",
    },
  };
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
let mirror: Awaited<ReturnType<typeof startMirror>>;
let restoreGraph: () => void;
let realFetch: typeof fetch;
beforeEach(async () => {
  realFetch = globalThis.fetch;
  mirror = await startMirror();
  restoreGraph = installGraph();
  setGs1OfflineCapability("unmeasured");
  vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("raw.githubusercontent.invalid")) return Promise.reject(new TypeError("Failed to fetch"));
    return realFetch(input as never, init);
  });
});
afterEach(async () => {
  restoreGraph();
  resetGs1OfflineCapability();
  vi.unstubAllGlobals();
  await new Promise<void>((resolve) => mirror.server.close(() => resolve()));
});
describe("a VSCO 2 CE sampler lane", () => {
  it("resolves a note through the mirror, at the address the file names, and percent-encodes `#`", async () => {
    const context = new MixingOfflineAudioContext(1, SAMPLE_FRAMES, SAMPLE_RATE);
    const assets = [vscoAsset(mirror.root)];
    const loader = createSampleLoader(browserSampleDecoder(context as unknown as BaseAudioContext), assets);
    const note = await loader.loadNote("vsco2ce:BassoonStac", 62);
    expect(mirror.sfzRequests()).toBe(1);
    expect(mirror.requested).toContain("/vsco2ce/Woodwinds/Bassoon/stac/PSBassoon_D%232_v2_rr1.wav");
    expect(note.samplePath).toBe("Woodwinds/Bassoon/stac/PSBassoon_D#2_v2_rr1.wav");
    expect(note.rootKey).toBe(60);
    expect(note.ratio).toBeCloseTo(2 ** ((62 - 60) / 12), 6);
  });
  it("renders the lane into the exported WAV, measurably different from the same arrangement with the lane silent", async () => {
    const pattern = vscoPattern();
    const assets = [vscoAsset(mirror.root)];
    let report: { lanes: unknown[]; events: number; problems: unknown[] } | undefined;
    const exported = await exportMasterWav(pattern, "custom", {
      audioLaneCatalogue: assets,
      onAudioLanes: (laneReport) => {
        report = laneReport as unknown as typeof report;
      },
    });
    const laneSamples = decodeWavBytes(new Uint8Array(await exported.blob.arrayBuffer()));
    const laneContext = MixingOfflineAudioContext.lastInstance as MixingOfflineAudioContext;
    const control = controlPattern(pattern);
    const controlExported = await exportMasterWav(control, "custom", { audioLaneCatalogue: assets });
    const controlSamples = decodeWavBytes(new Uint8Array(await controlExported.blob.arrayBuffer()));
    const laneEnergy = energyOf(laneSamples);
    const lanePeakDb = samplePeakDb([laneSamples]);
    const controlEnergy = energyOf(controlSamples);
    const l1 = bandL1(laneSamples, controlSamples, SAMPLE_RATE);
    // eslint-disable-next-line no-console
    console.log(
      `MEASURED laneEnergy=${laneEnergy.toExponential(4)} lanePeakDb=${lanePeakDb.toFixed(2)} dB ` +
        `controlEnergy=${controlEnergy} L1(lane,control)=${l1.toFixed(3)} dB`
    );
    expect(report?.problems).toEqual([]);
    expect(report?.events).toBe(4);
    expect(report?.lanes).toHaveLength(1);
    expect(laneEnergy, `lane energy = ${laneEnergy}`).toBeGreaterThan(0);
    expect(lanePeakDb, `lane peak = ${lanePeakDb.toFixed(2)} dB`).toBeGreaterThan(-60);
    expect(controlEnergy, `control energy = ${controlEnergy}`).toBe(0);
    expect(l1, `13-band L1 lane vs control = ${l1.toFixed(2)} dB (energy ${laneEnergy.toExponential(3)} vs ${controlEnergy})`).toBeGreaterThan(5);
    expect(laneContext.createdOscillators).toHaveLength(0);
    const numbered = (when: number | undefined): when is number => typeof when === "number";
    const voicesWithoutAnEnd = laneContext.createdBufferSources
      .filter((source) => source.started.length > 0)
      .filter((source) => source.started.every((entry) => entry.duration === undefined) && !source.stopCalls.some(numbered))
      .map((source) => source.started.filter((entry) => entry.duration === undefined));
    expect(voicesWithoutAnEnd, "a lane voice was started and never given a stop time, so the note has no end").toEqual([]);
    expect(laneContext.createdBufferSources.filter((source) => source.started.length > 0)).toHaveLength(4);
    const gapPeakDb = windowPeakDb(laneSamples, 0.3, 0.45);
    // eslint-disable-next-line no-console
    console.log(`MEASURED gapPeak(0.30–0.45 s)=${gapPeakDb.toFixed(2)} dBFS`);
    expect(gapPeakDb, `peak between the first two notes = ${gapPeakDb.toFixed(2)} dBFS`).toBeLessThan(-60);
  });
  it("gives a note the recording outlasts an end through a ramp, and leaves a note whose own bytes outlast it alone", async () => {
    const assets = [vscoAsset(mirror.root)];
    const renderAndCapture = async (pattern: SequencerPattern) => {
      await exportMasterWav(pattern, "custom", { audioLaneCatalogue: assets });
      const context = MixingOfflineAudioContext.lastInstance as MixingOfflineAudioContext;
      return context.createdBufferSources.filter((source) => source.started.length > 0);
    };
    const cut = await renderAndCapture(vscoPattern());
    expect(cut, "the fixture's four notes are four voices").toHaveLength(4);
    for (const source of cut) {
      const start = source.started[0]!;
      const gain = (source.outgoing[0]?.node as FakeGainNode).gain;
      expect(start.duration, "a cut-short note is given an end, not a length").toBeUndefined();
      const ramp = gain.events.find((event) => event.type === "linearRampToValueAtTime");
      expect(ramp, "the voice is ramped rather than cut").toBeTruthy();
      expect(ramp!.value, "the ramp reaches silence").toBe(0);
      expect(ramp!.time).toBeCloseTo(start.when + 0.125, 6);
      const stop = source.stopCalls.filter((when): when is number => typeof when === "number");
      expect(stop).toHaveLength(1);
      expect(stop[0]!).toBeGreaterThan(ramp!.time);
    }
    const long = vscoPattern();
    for (const track of long.tracks) track.gate = new Array(16).fill(40);
    const whole = await renderAndCapture(long);
    expect(whole, "the control still starts four voices").toHaveLength(4);
    for (const source of whole) {
      const start = source.started[0]!;
      const gain = (source.outgoing[0]?.node as FakeGainNode).gain;
      expect(start.duration, "a note the recording does not reach keeps its scheduled length").toBeCloseTo(5, 6);
      expect(
        gain.events.filter((event) => event.type === "linearRampToValueAtTime"),
        "nothing is faded that nobody truncated"
      ).toEqual([]);
    }
  });
});
