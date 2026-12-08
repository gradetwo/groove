import { afterEach, describe, expect, it, vi } from "vitest";
import { browserSampleDecoder, browserSampleSink } from "../audio/browserSampleGraph";
import { createSampleLoader } from "../audio/sampleLoader";
import { FakeAudioBuffer, FakeBufferSourceNode, FakeOfflineAudioContext } from "./helpers/fakeAudio";
import { dataBody, fmtBody, smplBody, wave } from "./helpers/waveSmplFixture";
import type { AudioLaneEvent } from "../audio/audioLanePlan";
import type { SampleAsset } from "../data/sampleCatalogue";
const RATE = 44100;
const FRAMES = 44100;
const LOOPING_WAV = wave([["fmt ", fmtBody()], ["data", dataBody(FRAMES)], ["smpl", smplBody([{ start: 11025, end: 33075 }])]]);
const ONE_SHOT_WAV = wave([["fmt ", fmtBody()], ["data", dataBody(FRAMES)]]);
function context() {
  const decoded: number[] = [];
  return {
    decodeAudioData: async (bytes: ArrayBuffer) => {
      decoded.push(bytes.byteLength);
      const buffer = new FakeAudioBuffer(1, FRAMES, RATE);
      return buffer as unknown as AudioBuffer;
    },
    decoded,
  };
}
class LiveContext extends FakeOfflineAudioContext {
  decodeAudioData = async (): Promise<AudioBuffer> => new FakeAudioBuffer(1, FRAMES, RATE) as unknown as AudioBuffer;
}
function stubFetch(bytes: Uint8Array, status = 200): { asked: string[] } {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    asked.push(url);
    return {
      ok: status === 200,
      status,
      arrayBuffer: async () => bytes.slice().buffer,
    } as unknown as Response;
  });
  return { asked };
}
afterEach(() => {
  vi.unstubAllGlobals();
});
function noteEvent(): AudioLaneEvent {
  return { trackIndex: 0, name: "bowed", assetId: "test:bowed", atBar: 0, atStep: 0, pitch: 60, seconds: 10 } as AudioLaneEvent;
}
describe("the live decoder reads the loop out of the bytes it already has", () => {
  it("⭐ reports the recording's loop, and asks for the bytes exactly once", async () => {
    const fetched = stubFetch(LOOPING_WAV);
    const ctx = context();
    const decoded = await browserSampleDecoder(ctx as unknown as BaseAudioContext)({ assetId: "x", url: "https://source.test/x.wav" } as SampleAsset);
    expect(decoded.waveLoop).toEqual({ startFrame: 11025, endFrame: 33075 });
    expect(fetched.asked).toEqual(["https://source.test/x.wav"]);
    expect(ctx.decoded).toEqual([LOOPING_WAV.byteLength]);
  });
  it("reports no loop for a recording that has none, and still answers with a buffer", async () => {
    stubFetch(ONE_SHOT_WAV);
    const decoded = await browserSampleDecoder(context() as unknown as BaseAudioContext)({ assetId: "x", url: "https://source.test/x.wav" } as SampleAsset);
    expect(decoded.waveLoop).toBeUndefined();
    expect(decoded.buffer).toBeDefined();
  });
  it("reads the loop from the mirror's bytes when the source address does not answer", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url);
      if (url.startsWith("https://source.")) return { ok: false, status: 404 } as unknown as Response;
      return { ok: true, status: 200, arrayBuffer: async () => LOOPING_WAV.slice().buffer } as unknown as Response;
    });
    const decoded = await browserSampleDecoder(context() as unknown as BaseAudioContext)({
      assetId: "x",
      url: "https://source.test/x.wav",
      fallbackUrl: "https://mirror.test/x.wav",
    } as SampleAsset);
    expect(asked).toEqual(["https://source.test/x.wav", "https://mirror.test/x.wav"]);
    expect(decoded.waveLoop).toEqual({ startFrame: 11025, endFrame: 33075 });
  });
  it("⚠️ loops the shape the six VSCO upright-piano takes have, so the side effect is pinned", async () => {
    const upright = wave([["fmt ", fmtBody(2)], ["data", dataBody(2000, 2)], ["smpl", smplBody([{ start: 0, end: 1999 }], 0)]]);
    stubFetch(upright);
    const decoded = await browserSampleDecoder(context() as unknown as BaseAudioContext)({ assetId: "ur1", url: "https://source.test/ur1.wav" } as SampleAsset);
    expect(decoded.waveLoop).toEqual({ startFrame: 0, endFrame: 1999 });
  });
});
describe("a live voice loops by it — through the sink the player uses", () => {
    const sfz = (regionLines: readonly string[]) =>
    ["<control>", "default_path=Samples/", "<global>", "pitch_keycenter=60", "<region>", "sample=tone.wav", "lokey=60", "hikey=60", "sample=tone.wav", ...regionLines].join("\n");
  const ASSET: SampleAsset = {
    assetId: "test:bowed",
    name: "bowed",
    kind: "loop",
    seconds: 1,
    sfz: { url: "https://source.test/prog.sfz", path: "prog.sfz" },
  };
  it("⭐ loops when the region declares nothing and the recording carries a loop", async () => {
    stubFetch(LOOPING_WAV);
    const ctx = new LiveContext(1, 16 * RATE, RATE);
    const loader = createSampleLoader(browserSampleDecoder(ctx as unknown as BaseAudioContext), [ASSET], async () => sfz(["pitch_keycenter=60"]));
    const note = await loader.loadNote("test:bowed", 60);
    expect(note.loopMode).toBe("loop_continuous");
    expect(note.loopSource).toBe("recording");
    const sink = browserSampleSink(ctx as unknown as BaseAudioContext, ctx.createGain() as unknown as AudioNode);
    sink.start(note.buffer, 0, 0, noteEvent(), note);
    const source = ctx.createdBufferSources[0] as unknown as FakeBufferSourceNode;
    expect(source.loop).toBe(true);
    expect(source.loopStart).toBeCloseTo(11025 / RATE, 9);
    expect(source.loopEnd).toBeCloseTo(33075 / RATE, 9);
    expect(source.stopCalls).toContain(10);
  });
  it("⭐ still lets an explicit SFZ loop win over the recording, on the live path", async () => {
    stubFetch(LOOPING_WAV);
    const ctx = new LiveContext(1, 16 * RATE, RATE);
    const program = sfz(["loop_mode=loop_sustain", "loop_start=22050", "loop_end=44100"]);
    const loader = createSampleLoader(browserSampleDecoder(ctx as unknown as BaseAudioContext), [ASSET], async () => program);
    const note = await loader.loadNote("test:bowed", 60);
    expect(note.loopMode).toBe("loop_sustain");
    expect(note.loopStartFrames).toBe(22050);
    expect(note.loopEndFrames).toBe(44100);
    expect(note.loopSource).toBe("sfz");
    const sink = browserSampleSink(ctx as unknown as BaseAudioContext, ctx.createGain() as unknown as AudioNode);
    sink.start(note.buffer, 0, 0, noteEvent(), note);
    const source = ctx.createdBufferSources[0] as unknown as FakeBufferSourceNode;
    expect(source.loop).toBe(true);
    expect(source.loopStart).toBeCloseTo(0.5, 9);
    expect(source.loopEnd).toBeCloseTo(1, 9);
  });
  it("does not loop when the recording carries no loop and the region asks for none", async () => {
    stubFetch(ONE_SHOT_WAV);
    const ctx = new LiveContext(1, 16 * RATE, RATE);
    const loader = createSampleLoader(browserSampleDecoder(ctx as unknown as BaseAudioContext), [ASSET], async () => sfz(["pitch_keycenter=60"]));
    const note = await loader.loadNote("test:bowed", 60);
    expect(note.loopMode).toBeUndefined();
    expect(note.loopSource).toBeUndefined();
    const sink = browserSampleSink(ctx as unknown as BaseAudioContext, ctx.createGain() as unknown as AudioNode);
    sink.start(note.buffer, 0, 0, noteEvent(), note);
    const source = ctx.createdBufferSources[0] as unknown as FakeBufferSourceNode;
    expect(source.loop).toBe(false);
    expect(source.started[0]!.duration).toBe(10);
  });
});
