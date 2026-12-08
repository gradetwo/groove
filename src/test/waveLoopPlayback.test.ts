import { describe, expect, it } from "vitest";
import { createSampleLoader, type SampleWaveLoopReader } from "../audio/sampleLoader";
import { createOfflineSamplerSink } from "../audio/samplerLaneSink";
import { FakeAudioBuffer, FakeBufferSourceNode, FakeOfflineAudioContext } from "./helpers/fakeAudio";
import type { SampleAsset } from "../data/sampleCatalogue";
import type { OfflineAudioLaneEvent } from "../audio/offlineAudioLanes";
import { readWaveSustainLoop } from "../audio/wavLoop";
import { dataBody, fmtBody, smplBody, wave } from "./helpers/waveSmplFixture";
const RATE = 44100;
const FRAMES = 2 * RATE;
const PROGRAM_URL = "https://example.test/instrument.sfz";
const ASSET: SampleAsset = { assetId: "test:bowed", name: "bowed", kind: "loop", seconds: 2, sfz: { url: PROGRAM_URL, path: "instrument.sfz" } };
function buffer(frames = FRAMES, sampleRate = RATE): AudioBuffer {
  const fake = new FakeAudioBuffer(1, frames, sampleRate);
  const data = fake.getChannelData(0);
  for (let i = 0; i < frames; i += 1) data[i] = 0.5 * Math.sin((2 * Math.PI * 220 * i) / sampleRate);
  return fake as unknown as AudioBuffer;
}
const RECORDING_LOOP = { startFrame: 44100, endFrame: 88200 };
function sfz(regionLines: readonly string[]): string {
  return ["<control>", "default_path=Samples/", "<global>", "pitch_keycenter=60", "<region>", "sample=tone.wav", "lokey=60", "hikey=60", ...regionLines].join("\n");
}
interface Harness { loader: ReturnType<typeof createSampleLoader>; readerCalls: Array<{ assetId: string; url?: string }>; decodes: () => number; }
function harness(program: string, loop: { startFrame: number; endFrame: number } | null = RECORDING_LOOP, decoderLoop = false): Harness {
  const readerCalls: Array<{ assetId: string; url?: string }> = [];
  const readWaveLoop: SampleWaveLoopReader = async (asset) => {
    readerCalls.push({ assetId: asset.assetId, ...(asset.url === undefined ? {} : { url: asset.url }) });
    return loop ?? undefined;
  };
  const decode = async (): Promise<AudioBuffer | { buffer: AudioBuffer; waveLoop?: { startFrame: number; endFrame: number } }> =>
    decoderLoop ? { buffer: buffer(), ...(loop ? { waveLoop: loop } : {}) } : buffer();
  const loader = createSampleLoader(decode, [ASSET], async () => program, undefined, readWaveLoop);
  return { loader, readerCalls, decodes: () => loader.decodes() };
}
describe("the SFZ wins when it speaks", () => {
  it("⭐ takes the region's own loop_mode and frames, and never asks the recording", async () => {
    const { loader, readerCalls } = harness(sfz(["loop_mode=loop_sustain", "loop_start=100", "loop_end=200"]));
    const note = await loader.loadNote(ASSET.assetId, 60);
    expect(note.loopMode).toBe("loop_sustain");
    expect(note.loopStartFrames).toBe(100);
    expect(note.loopEndFrames).toBe(200);
    expect(note.loopSource).toBe("sfz");
    expect(readerCalls).toEqual([]);
  });
  it("takes loop_continuous and an absent loop_end as SFZ's own default — the sample's last frame", async () => {
    const { loader, readerCalls } = harness(sfz(["loop_mode=loop_continuous"]));
    const note = await loader.loadNote(ASSET.assetId, 60);
    expect(note.loopMode).toBe("loop_continuous");
    expect(note.loopStartFrames).toBeUndefined();
    expect(note.loopEndFrames).toBeUndefined();
    expect(note.loopSource).toBe("sfz");
    expect(readerCalls).toEqual([]);
  });
  it("keeps loop_start/loop_end without loop_mode meaning no loop, exactly as before this existed", async () => {
    const { loader, readerCalls } = harness(sfz(["loop_start=100", "loop_end=200"]));
    const note = await loader.loadNote(ASSET.assetId, 60);
    expect(note.loopMode).toBeUndefined();
    expect(note.loopStartFrames).toBe(100);
    expect(note.loopEndFrames).toBe(200);
    expect(note.loopSource).toBeUndefined();
    expect(readerCalls).toEqual([]);
  });
});
describe("an explicit refusal wins over the recording", () => {
  it("⭐ refuses for loop_mode=one_shot even though the recording carries a loop", async () => {
    const { loader, readerCalls } = harness(sfz(["loop_mode=one_shot"]));
    const note = await loader.loadNote(ASSET.assetId, 60);
    expect(note.oneShot).toBe(true);
    expect(note.loopMode).toBeUndefined();
    expect(note.loopSource).toBeUndefined();
    expect(readerCalls).toEqual([]);
  });
  it("⭐ refuses for loop_mode=no_loop — the value the resolver drops, read from the text instead", async () => {
    const { loader } = harness(sfz(["loop_mode=no_loop"]));
    const note = await loader.loadNote(ASSET.assetId, 60);
    expect(note.loopMode).toBeUndefined();
    expect(note.loopStartFrames).toBeUndefined();
    expect(note.loopEndFrames).toBeUndefined();
    expect(note.loopSource).toBeUndefined();
  });
  it("refuses for a loop_mode sfizz does not model rather than falling back to the recording", async () => {
    const { loader } = harness(sfz(["loop_mode=continuous"]));
    const note = await loader.loadNote(ASSET.assetId, 60);
    expect(note.loopMode).toBeUndefined();
    expect(note.loopSource).toBeUndefined();
  });
});
describe("the recording decides only when the SFZ says nothing", () => {
  it("⭐ loops a region that declares no loop opcode at all, as loop_continuous", async () => {
    const { loader, readerCalls } = harness(sfz([]));
    const note = await loader.loadNote(ASSET.assetId, 60);
    expect(note.loopMode).toBe("loop_continuous");
    expect(note.loopStartFrames).toBe(44100);
    expect(note.loopEndFrames).toBe(88200);
    expect(note.loopSource).toBe("recording");
    expect(readerCalls).toHaveLength(1);
    expect(readerCalls[0]!.url).toBe("https://example.test/Samples/tone.wav");
  });
  it("takes the loop from a decoder that could report it, without reading the asset again", async () => {
    const { loader, readerCalls } = harness(sfz([]), RECORDING_LOOP, true);
    const note = await loader.loadNote(ASSET.assetId, 60);
    expect(note.loopMode).toBe("loop_continuous");
    expect(note.loopStartFrames).toBe(44100);
    expect(note.loopSource).toBe("recording");
    expect(readerCalls).toEqual([]);
  });
  it("⭐ reads the header once per sample, not once per note", async () => {
    const { loader, readerCalls, decodes } = harness(sfz([]));
    for (const pitch of [60, 60, 60, 60]) await loader.loadNote(ASSET.assetId, pitch);
    expect(readerCalls).toHaveLength(1);
    expect(decodes()).toBe(1);
  });
  it("leaves a recording with no smpl chunk exactly as it was — the VSCO sustained strings", async () => {
    const { loader } = harness(sfz([]), null);
    const note = await loader.loadNote(ASSET.assetId, 60);
    expect(note.loopMode).toBeUndefined();
    expect(note.loopStartFrames).toBeUndefined();
    expect(note.loopEndFrames).toBeUndefined();
    expect(note.loopSource).toBeUndefined();
    expect(note.samplePath).toBe("Samples/tone.wav");
    expect(note.ratio).toBe(1);
  });
  it("treats a reader that throws as 'no loop' rather than failing the note", async () => {
    const loader = createSampleLoader(async () => buffer(), [ASSET], async () => sfz([]), undefined, async () => {
      throw new Error("no route to host");
    });
    const note = await loader.loadNote(ASSET.assetId, 60);
    expect(note.loopMode).toBeUndefined();
  });
  it("does not ask a reader that was never wired", async () => {
    const loader = createSampleLoader(async () => buffer(), [ASSET], async () => sfz([]));
    const note = await loader.loadNote(ASSET.assetId, 60);
    expect(note.loopMode).toBeUndefined();
    expect(note.loopSource).toBeUndefined();
  });
});
describe("the real reader, end to end — bytes, region, note, voice", () => {
  it("⭐ reads a constructed WAV's loop and loops the voice by it", async () => {
    const frames = 312579;
    const wav = wave([["fmt ", fmtBody()], ["data", dataBody(frames)], ["smpl", smplBody([{ start: 54405, end: 208385 }])]]);
    const loader = createSampleLoader(
      async () => buffer(frames),
      [ASSET],
      async () => sfz([]),
      undefined,
      async (asset) => {
        expect(asset.url).toBe("https://example.test/Samples/tone.wav");
        return readWaveSustainLoop(wav);
      }
    );
    const note = await loader.loadNote(ASSET.assetId, 60);
    expect(note.loopMode).toBe("loop_continuous");
    expect(note.loopStartFrames).toBe(54405);
    expect(note.loopEndFrames).toBe(208385);
    expect(note.loopSource).toBe("recording");
    const context = new FakeOfflineAudioContext(1, 16 * RATE, RATE);
    const sink = createOfflineSamplerSink({ context: context as never, destination: context.createGain() as never });
    sink.start(note.buffer, { trackIndex: 0, track_id: "audio", name: "bowed", assetId: ASSET.assetId, pitch: 60, atSeconds: 0, seconds: 10, gainDb: 0 }, note.ratio, note);
    const source = context.createdBufferSources[0] as unknown as FakeBufferSourceNode;
    expect(source.loop).toBe(true);
    expect(source.loopStart).toBeCloseTo(54405 / RATE, 9);
    expect(source.loopEnd).toBeCloseTo(208385 / RATE, 9);
    expect(source.stopCalls).toContain(10);
  });
});
describe("the loop reaches the voice", () => {
  const event: OfflineAudioLaneEvent = { trackIndex: 0, track_id: "audio", name: "bowed", assetId: ASSET.assetId, pitch: 60, atSeconds: 0, seconds: 10, gainDb: 0 };
  async function start(options: { loopMode?: "loop_continuous" | "loop_sustain"; loopStartFrames?: number; loopEndFrames?: number }) {
    const context = new FakeOfflineAudioContext(1, 16 * RATE, RATE);
    const sink = createOfflineSamplerSink({ context: context as never, destination: context.createGain() as never });
    const decoded = buffer();
    sink.start(decoded, event, 1, { buffer: decoded, ratio: 1, samplePath: "tone.wav", ...options } as never);
    return context.createdBufferSources[0] as unknown as FakeBufferSourceNode;
  }
  it("⭐ sets loopStart/loopEnd from the recording's frames, converted against the buffer's own rate", async () => {
    const source = await start({ loopMode: "loop_continuous", loopStartFrames: 44100, loopEndFrames: 88200 });
    expect(source.loop).toBe(true);
    expect(source.loopStart).toBeCloseTo(1, 9);
    expect(source.loopEnd).toBeCloseTo(2, 9);
    expect(source.stopCalls).toContain(10);
  });
  it("leaves the recording unlooped when there is no loop at all", async () => {
    const source = await start({});
    expect(source.loop).toBe(false);
    expect(source.started[0]!.duration).toBe(10);
    expect(source.stopCalls).toEqual([]);
  });
});
