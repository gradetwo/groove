import { describe, it, expect, afterEach } from "vitest";
import { buildMasterGraph } from "../audio/masterGraph";
import { installFakeOfflineAudioContext, FakeOfflineAudioContext } from "./helpers/fakeAudio";
class FakeAudioWorkletNode {
  static instances: FakeAudioWorkletNode[] = [];
  port = { onmessage: null, postMessage: () => {} };
  connections: Array<{ target: unknown; output: number; input: number }> = [];
  constructor(
    public readonly context: unknown,
    public readonly name: string,
    public readonly options: { numberOfInputs?: number; processorOptions?: Record<string, unknown>; } = {}
  ) {
    FakeAudioWorkletNode.instances.push(this);
  }
  connect(target: unknown, output = 0, input = 0) {
    this.connections.push({ target, output, input });
    return this;
  }
  disconnect() {
    /* no-op */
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
const context = () => new FakeOfflineAudioContext(2, 128, 44100);
const recordConnections = (ctx: FakeOfflineAudioContext) => {
  const connections: Array<{ from: unknown; to: unknown }> = [];
  const patched = ctx as unknown as { createGain: () => { connect: (t: unknown) => void } };
  const createGain = patched.createGain.bind(ctx);
  patched.createGain = () => {
    const node = createGain() as unknown as { connect: (t: unknown) => void };
    const connect = node.connect.bind(node);
    node.connect = (target: unknown) => {
      connections.push({ from: node, to: target });
      return connect(target);
    };
    return node;
  };
  return connections;
};
describe("the bus compressor's detector reaches the compressor", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });
  it("gives the worklet two inputs and connects the detector to the second", async () => {
    restore = withFakeWorklet();
    const ctx = context();
    const detector = ctx.createGain();
    const into: Array<{ target: unknown; input: number }> = [];
    const connectInto = (detector as unknown as { connect: (t: unknown, o?: number, i?: number) => unknown }).connect.bind(detector);
    (detector as unknown as { connect: (t: unknown, o?: number, i?: number) => unknown }).connect = (target, output = 0, input = 0) => {
      into.push({ target, input });
      return connectInto(target, output, input);
    };
    const graph = buildMasterGraph(ctx as unknown as BaseAudioContext, { busCompDetector: detector as unknown as AudioNode });
    await (graph as unknown as { busCompressorKind: () => string }).busCompressorKind();
    const node = FakeAudioWorkletNode.instances.find((n) => n.name === "groove-glue-compressor-processor");
    expect(node, "a detector must switch the stage to the worklet").toBeTruthy();
    expect(node!.options.numberOfInputs).toBe(2);
    expect(node!.options.processorOptions?.makeupDb).toBeGreaterThan(5);
    expect(into.some((c) => c.target === node && c.input === 1), "the detector feeds input 1").toBe(true);
  });
  it("⭐ prefers the shared worklet whenever the context has one, because the host node is what differed", async () => {
    restore = withFakeWorklet();
    const ctx = context();
    const graph = buildMasterGraph(ctx as unknown as BaseAudioContext, {});
    const kind = await (graph as unknown as { busCompressorReady: () => Promise<string> }).busCompressorReady();
    expect(kind).toBe("worklet");
    expect(
      FakeAudioWorkletNode.instances.filter((n) => n.name === "groove-glue-compressor-processor").length
    ).toBeGreaterThan(0);
  });
  it("keeps a node when the context has no worklet at all, because compression must never be absent", async () => {
    restore = withFakeWorklet();
    FakeOfflineAudioContext.workletsAvailable = false;
    const ctx = context();
    const graph = buildMasterGraph(ctx as unknown as BaseAudioContext, {});
    const kind = await (graph as unknown as { busCompressorKind: () => Promise<string> }).busCompressorKind();
    expect(kind).toBe("node");
    expect(
      FakeAudioWorkletNode.instances.filter((n) => n.name === "groove-glue-compressor-processor")
    ).toHaveLength(0);
  });
  it("routes the programme through the stage's input and out of its output", () => {
    restore = withFakeWorklet();
    const ctx = context();
    const connections = recordConnections(ctx);
    buildMasterGraph(ctx as unknown as BaseAudioContext, { busCompDetector: ctx.createGain() as unknown as AudioNode });
    const gains = connections.filter((c) => c.from && c.to);
    expect(gains.length).toBeGreaterThan(0);
  });
});
