import { describe, it, expect, afterEach, vi } from "vitest";
import { createMasterLimiter, MASTER_LIMITER_PROCESSOR_NAME } from "../audio/MasterLimiter";
import { buildMasterGraph } from "../audio/masterGraph";
import { renderPatternOffline } from "../audio/WavExporter";
import { installFakeOfflineAudioContext, FakeOfflineAudioContext } from "./helpers/fakeAudio";
import type { DrumPattern } from "../types/genre";
import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
class FakeAudioWorkletNode {
  static instances: FakeAudioWorkletNode[] = [];
  port = { onmessage: null, postMessage: vi.fn() };
  connected: unknown[] = [];
  disconnected = 0;
  constructor(
    public readonly context: unknown,
    public readonly name: string,
    public readonly options: { processorOptions?: Record<string, unknown> } = {}
  ) {
    FakeAudioWorkletNode.instances.push(this);
  }
  connect(target: unknown) {
    this.connected.push(target);
  }
  disconnect() {
    this.disconnected += 1;
  }
}
const withFakeWorklet = () => {
  const restore = installFakeOfflineAudioContext();
  const g = globalThis as Record<string, unknown>;
  const original = g.AudioWorkletNode;
  g.AudioWorkletNode = FakeAudioWorkletNode;
  FakeAudioWorkletNode.instances = [];
  return () => {
    g.AudioWorkletNode = original;
    restore();
  };
};
const limiterNode = () => {
  const nodes = FakeAudioWorkletNode.instances.filter((n) => n.name === MASTER_LIMITER_PROCESSOR_NAME);
  expect(nodes.length, "the render must have built a limiter worklet node").toBeGreaterThan(0);
  return nodes.at(-1)!;
};
describe("the master limiter's release options reach the worklet", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });
  it("passes an override through, and leaves the defaults alone when there is none", async () => {
    restore = withFakeWorklet();
    const ctx = new FakeOfflineAudioContext(2, 128, 44100) as unknown as BaseAudioContext;
    const handle = createMasterLimiter(ctx, { releaseFastMs: 250, releaseSlowMs: 400 });
    await handle.ready;
    const overridden = FakeAudioWorkletNode.instances.at(-1)!;
    expect(overridden.name).toBe("groove-limiter-processor");
    expect(overridden.options.processorOptions?.releaseFastMs).toBe(250);
    expect(overridden.options.processorOptions?.releaseSlowMs).toBe(400);
    const plain = createMasterLimiter(ctx);
    await plain.ready;
    const defaults = FakeAudioWorkletNode.instances.at(-1)!;
    expect(defaults.options.processorOptions?.releaseFastMs).toBeUndefined();
    expect(defaults.options.processorOptions?.releaseSlowMs).toBeUndefined();
  });
});
describe("…and a render can ask for them", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });
  const PATTERN: DrumPattern = {
    genre_id: "deep-house",
    bpm: 124,
    swing: 0,
    scale: "minorPentatonic",
    tracks: [
      { name: "Kick", track_id: "kick", instrument: "kick", steps: [1, 0, 0, 0], volume: 0.9, pan: 0 },
      { name: "Snare", track_id: "snare", instrument: "snare", steps: [0, 0, 1, 0], volume: 0.8, pan: 0 },
    ],
  };
  it("carries them from the render options to the processor", async () => {
    restore = withFakeWorklet();
    await renderPatternOffline(PATTERN, { bars: 1, limiterReleaseFastMs: 250, limiterReleaseSlowMs: 400 });
    const node = limiterNode();
    expect(node.options.processorOptions?.releaseFastMs).toBe(250);
    expect(node.options.processorOptions?.releaseSlowMs).toBe(400);
    await renderPatternOffline(PATTERN, { bars: 1 });
    const plain = limiterNode();
    expect(plain.options.processorOptions?.releaseFastMs).toBeUndefined();
  });
});
describe("the bus compressor's release is reachable too", () => {
  const compressorReleaseFor = (options: Parameters<typeof buildMasterGraph>[1]) => {
    const ctx = new FakeOfflineAudioContext(2, 128, 44100);
    const made: Array<{ release: { value: number } }> = [];
    const original = ctx.createDynamicsCompressor.bind(ctx);
    (ctx as unknown as Record<string, unknown>).createDynamicsCompressor = () => {
      const node = original() as unknown as { release: { value: number } };
      made.push(node);
      return node;
    };
    buildMasterGraph(ctx as unknown as BaseAudioContext, options);
    return made;
  };
  it("uses the caller's value, and the shipped 220 ms when there is none", () => {
    const releases = (options: Parameters<typeof buildMasterGraph>[1]) =>
      compressorReleaseFor(options).map((node) => node.release.value);
    const overridden = releases({ masterBusCompReleaseSec: 0.5 });
    expect(overridden.length, "the graph must build its compressors").toBeGreaterThan(0);
    expect(overridden).toContain(0.5);
    expect(releases({})).toContain(0.22);
    expect(releases({})).not.toContain(0.5);
  });
});
setGs1OfflineCapability("usable");
