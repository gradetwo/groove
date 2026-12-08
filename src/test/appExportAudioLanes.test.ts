import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readWav } from "../../scripts/lib/wav.mjs";
import { FakeAudioBuffer, FakeGainNode, FakeOfflineAudioContext } from "./helpers/fakeAudio";
import { compileArrangementToPattern } from "../data/arrangementCompile";
import { exportMasterWav } from "../audio/WavExporter";
import type { SampleAsset } from "../data/sampleCatalogue";
import type { ArrangementV2 } from "../types/arrangementV2";
import type { SequencerPattern } from "../types/genre";
import { audioLaneExportFacts, hasAudioLane, mergeAudioLaneReports, prepareAudioLaneExport } from "../features/sequencer/hooks/audioLaneExport";
const SAMPLE_RATE = 44100;
function cosineBuffer(frames = 441, amplitude = 1): FakeAudioBuffer {
  const buffer = new FakeAudioBuffer(1, frames, SAMPLE_RATE);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frames; i += 1) data[i] = amplitude * Math.cos((2 * Math.PI * i) / 64);
  return buffer;
}
class MixingOfflineAudioContext extends FakeOfflineAudioContext {
  decodeAudioData(): Promise<AudioBuffer> {
    return Promise.resolve(cosineBuffer() as unknown as AudioBuffer);
  }
  startRendering(): Promise<FakeAudioBuffer> {
    const out = new FakeAudioBuffer(this.numberOfChannels, this.length, this.sampleRate);
    const left = out.getChannelData(0);
    for (const source of this.createdBufferSources) {
      const buffer = source.buffer as FakeAudioBuffer | null;
      if (!buffer) continue;
      const data = buffer.getChannelData(0);
      const gain = (source.outgoing[0]?.node as FakeGainNode | undefined)?.gain.value ?? 1;
      const rate = source.playbackRate.value > 0 ? source.playbackRate.value : 1;
      const at = Math.round((source.started[0]?.when ?? 0) * this.sampleRate);
      for (let i = 0; i < data.length; i += 1) {
        const frame = at + Math.floor(i / rate);
        if (frame >= left.length) break;
        left[frame] += data[i]! * gain;
      }
    }
    return Promise.resolve(out);
  }
}
function installMixingOfflineAudioContext(): () => void {
  const g = globalThis as unknown as { OfflineAudioContext: unknown; window?: { OfflineAudioContext: unknown } };
  const originalGlobal = g.OfflineAudioContext;
  const originalWindow = g.window?.OfflineAudioContext;
  g.OfflineAudioContext = MixingOfflineAudioContext;
  if (g.window) g.window.OfflineAudioContext = MixingOfflineAudioContext;
  return () => {
    g.OfflineAudioContext = originalGlobal;
    if (g.window) g.window.OfflineAudioContext = originalWindow;
  };
}
function readExportedWav(bytes: ArrayBuffer) {
  const path = join(mkdtempSync(join(tmpdir(), "groove-app-lane-")), "master.wav");
  writeFileSync(path, Buffer.from(bytes));
  return readWav(path) as { frames: number; peak: number; rms: number; data: Float32Array[] };
}
const probeAsset: SampleAsset = {
  assetId: "probe-impulse",
  name: "Probe impulse",
  kind: "one-shot",
  seconds: 0.01,
  url: "https://example.test/probe.wav",
};
function samplerArrangement(assetId: string): ArrangementV2 {
  return { songId: "song", sourceSlots: [], bars: 1, tracks: [{ id: "t1", kind: "sampler", name: "Drums", sample: { assetId } }] };
}
const compiled = (assetId: string): SequencerPattern => compileArrangementToPattern(samplerArrangement(assetId), { t1: [] });
const withoutAudioLane = (pattern: SequencerPattern): SequencerPattern => ({
  ...pattern,
  tracks: pattern.tracks.filter((track) => track.track_id !== "audio"),
});
describe("the app's export path and its audio lanes", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
    vi.unstubAllGlobals();
  });
  it("mixes the lane's own samples into the exported WAV, measurably, when the catalogue holds them", async () => {
    restore = installMixingOfflineAudioContext();
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0) }));
    const pattern = compiled("probe-impulse");
    expect(hasAudioLane(pattern)).toBe(true);
    const prepared = await prepareAudioLaneExport(pattern, async () => ({ assets: [probeAsset], problems: [] }));
    expect(prepared.options.audioLaneCatalogue).toEqual([probeAsset]);
    expect(prepared.catalogueProblems).toEqual([]);
    const withLane = await exportMasterWav(pattern, "custom", { bpm: 120, ...prepared.options });
    const laneWav = readExportedWav(await withLane.blob.arrayBuffer());
    expect(laneWav.frames).toBeGreaterThan(0);
    expect(laneWav.peak).toBeGreaterThan(0);
    expect(laneWav.rms).toBeGreaterThan(0);
    const facts = audioLaneExportFacts(prepared.report(), prepared.catalogueProblems);
    expect(facts.rendered).toEqual(["Drums"]);
    expect(facts.problems).toEqual([]);
    const control = await exportMasterWav(withoutAudioLane(pattern), "custom", { bpm: 120 });
    const controlWav = readExportedWav(await control.blob.arrayBuffer());
    expect(controlWav.rms).toBe(0);
    expect(laneWav.rms).toBeGreaterThan(controlWav.rms);
  });
  it("names a lane whose asset the catalogue does not hold, and exports no lane audio for it", async () => {
    restore = installMixingOfflineAudioContext();
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0) }));
    const pattern = compiled("not-in-the-catalogue");
    const prepared = await prepareAudioLaneExport(pattern, async () => ({ assets: [probeAsset], problems: [] }));
    const result = await exportMasterWav(pattern, "custom", { bpm: 120, ...prepared.options });
    const wav = readExportedWav(await result.blob.arrayBuffer());
    expect(wav.rms).toBe(0);
    const facts = audioLaneExportFacts(prepared.report(), prepared.catalogueProblems);
    expect(facts.rendered).toEqual([]);
    expect(facts.problems).toHaveLength(1);
    expect(facts.problems[0]).toContain("Drums");
    expect(facts.problems[0]).toContain("not-in-the-catalogue");
  });
  it("reports a catalogue that failed to load as its own fact, beside the lane it left unresolved", async () => {
    restore = installMixingOfflineAudioContext();
    const pattern = compiled("probe-impulse");
    const prepared = await prepareAudioLaneExport(pattern, async () => ({ assets: [], problems: ["manifest: 404 from /samples/manifest.json"] }));
    const result = await exportMasterWav(pattern, "custom", { bpm: 120, ...prepared.options });
    expect(readExportedWav(await result.blob.arrayBuffer()).rms).toBe(0);
    const facts = audioLaneExportFacts(prepared.report(), prepared.catalogueProblems);
    expect(facts.problems[0]).toBe("sample catalogue: manifest: 404 from /samples/manifest.json");
    expect(facts.problems).toHaveLength(2);
    expect(facts.problems[1]).toContain("probe-impulse");
  });
  it("does not touch the catalogue for a pattern with no audio lane, which is the additive case", async () => {
    let loads = 0;
    const pattern = withoutAudioLane(compiled("probe-impulse"));
    expect(hasAudioLane(pattern)).toBe(false);
    const prepared = await prepareAudioLaneExport(pattern, async () => {
      loads += 1;
      return { assets: [probeAsset], problems: [] };
    });
    expect(loads).toBe(0);
    expect(prepared.options).toEqual({});
    expect(audioLaneExportFacts(prepared.report(), prepared.catalogueProblems)).toEqual({ rendered: [], problems: [] });
  });
  it("accumulates the per-stem reports, so a problem found in an earlier stem is not dropped by the last one", () => {
    const first = {
      lanes: [{ trackIndex: 0, track_id: "audio" as const, laneId: "riser", name: "Riser" }],
      events: 1,
      problems: [{ trackIndex: 1, track_id: "audio" as const, name: "Vox", assetId: "vox", reason: 'no sample "vox"' }],
    };
    const second = { lanes: [{ trackIndex: 2, track_id: "audio" as const, name: "Drums" }], events: 2, problems: [] };
    const merged = mergeAudioLaneReports(first, second);
    const facts = audioLaneExportFacts(merged);
    expect(facts.rendered).toEqual(["Riser", "Drums"]);
    expect(facts.problems).toEqual(['Vox: no sample "vox"']);
    expect(merged.events).toBe(3);
  });
});
