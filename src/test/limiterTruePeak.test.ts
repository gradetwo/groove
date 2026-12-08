import { describe, it, expect, afterEach } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { TruePeakLimiterKernel, createMasterLimiter, limitBuffers, MASTER_LIMITER_CEILING_DB, MASTER_LIMITER_LOOKAHEAD_MS, MASTER_LIMITER_PROCESSOR_NAME, MASTER_LIMITER_WORKLET_URL } from "../audio/MasterLimiter";
import { truePeakDbChannels } from "./helpers/loudness";
import { FakeAudioContext, FakeCompressorNode, FakeNode, installFakeAudioContext } from "./helpers/fakeAudio";
const SAMPLE_RATE = 44100;
const CEILING_TOLERANCE_DB = 0.01;
function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}
function sine(freq: number, amplitude: number, frames: number, phase = 0): Float32Array {
  const out = new Float32Array(frames);
  for (let i = 0; i < out.length; i++) {
    out[i] = amplitude * Math.sin((2 * Math.PI * freq * i) / SAMPLE_RATE + phase);
  }
  return out;
}
function quarterRateSine(amplitude: number, frames: number): Float32Array {
  const out = new Float32Array(frames);
  for (let i = 0; i < out.length; i++) {
    out[i] = amplitude * Math.sin((Math.PI / 2) * i + Math.PI / 4);
  }
  return out;
}
function squareBurst(
  frames: number,
  startFrame: number,
  lengthFrames: number,
  amplitude = 1,
  halfPeriod = 22
): Float32Array {
  const out = new Float32Array(frames);
  for (let i = 0; i < lengthFrames; i++) {
    out[startFrame + i] = Math.floor(i / halfPeriod) % 2 === 0 ? amplitude : -amplitude;
  }
  return out;
}
function noise(seed: number, frames: number, amplitude = 1): Float32Array {
  const out = new Float32Array(frames);
  let state = seed >>> 0;
  for (let i = 0; i < frames; i++) {
    state = (state * 1664525 + 1013904223) >>> 0;
    out[i] = ((state / 4294967296) * 2 - 1) * amplitude;
  }
  return out;
}
function runKernel(
  kernel: TruePeakLimiterKernel,
  channels: Float32Array[],
  blockSize = 128
): Float32Array[] {
  const frames = channels.length > 0 ? channels[0].length : 0;
  const outputs = channels.map(() => new Float32Array(frames));
  for (let start = 0; start < frames; start += blockSize) {
    const count = Math.min(blockSize, frames - start);
    kernel.processBlock(
      channels.map((channel) => channel.subarray(start, start + count)),
      outputs.map((output) => output.subarray(start, start + count)),
      count
    );
  }
  return outputs;
}
function maxAbsDifference(a: Float32Array, b: Float32Array): number {
  let max = 0;
  for (let i = 0; i < a.length; i++) {
    const diff = Math.abs(a[i] - b[i]);
    if (diff > max) max = diff;
  }
  return max;
}
class FakeAudioWorkletProcessor {
  port = { postMessage: (_message: unknown) => {}, onmessage: null as unknown };
  constructor(_options?: unknown) {}
}
interface WorkletKernelLike { processBlock(inputs: Float32Array[], outputs: Float32Array[], frames: number): void; gain: number; }
interface WorkletProcessorLike { process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean; }
interface LoadedWorklet {
  kernelFactory: (sampleRate: number, options?: Record<string, unknown>) => WorkletKernelLike;
  processorFactory: (options?: { processorOptions?: Record<string, unknown> }) => WorkletProcessorLike;
  registered: Array<{ name: string; processor: unknown }>;
}
function loadWorkletModule(sampleRate = SAMPLE_RATE): LoadedWorklet {
  const workletPath = path.resolve(process.cwd(), "public/limiterWorklet.js");
  const source = fs.readFileSync(workletPath, "utf8");
  const registered: Array<{ name: string; processor: unknown }> = [];
  const factory = new Function(
    "AudioWorkletProcessor",
    "registerProcessor",
    "sampleRate",
    "currentTime",
    `${source}\nreturn { TruePeakLimiterKernel, GrooveLimiterProcessor };`
  );
  const module = factory(
    FakeAudioWorkletProcessor,
    (name: string, processor: unknown) => registered.push({ name, processor }),
    sampleRate,
    0
  );
  return {
    kernelFactory: (rate, options) => new module.TruePeakLimiterKernel(rate, options),
    processorFactory: (options) => new module.GrooveLimiterProcessor(options),
    registered,
  };
}
function runProcessor(
  processor: WorkletProcessorLike,
  channels: Float32Array[],
  blockSize = 128
): Float32Array[] {
  const frames = channels.length > 0 ? channels[0].length : 0;
  const outputs = channels.map(() => new Float32Array(frames));
  for (let start = 0; start < frames; start += blockSize) {
    const count = Math.min(blockSize, frames - start);
    const inputBlock = channels.map((channel) => channel.subarray(start, start + count));
    const outputBlock = outputs.map((output) => output.subarray(start, start + count));
    processor.process([inputBlock], [outputBlock]);
  }
  return outputs;
}
describe("E-12 · limiter true-peak ceiling", () => {
  it("pins a 0 dBFS square burst at or below the −1 dBTP ceiling", () => {
    const frames = SAMPLE_RATE / 2;
    const input = squareBurst(frames, 2000, 2000, 1.0);
    const outputs = runKernel(new TruePeakLimiterKernel(SAMPLE_RATE), [input, input]);
    const outTruePeak = truePeakDbChannels(outputs);
    expect(outTruePeak).toBeLessThanOrEqual(MASTER_LIMITER_CEILING_DB + CEILING_TOLERANCE_DB);
    expect(outTruePeak).toBeGreaterThan(MASTER_LIMITER_CEILING_DB - 1.5);
  });
  it("catches an inter-sample overshoot whose sample peak is only −3 dBFS", () => {
    const frames = SAMPLE_RATE / 2;
    const input = quarterRateSine(1.0, frames);
    let samplePeak = 0;
    for (const value of input) samplePeak = Math.max(samplePeak, Math.abs(value));
    expect(20 * Math.log10(samplePeak)).toBeCloseTo(-3.0103, 2);
    const outputs = runKernel(new TruePeakLimiterKernel(SAMPLE_RATE), [input, input]);
    const outTruePeak = truePeakDbChannels(outputs);
    expect(outTruePeak).toBeLessThanOrEqual(MASTER_LIMITER_CEILING_DB + CEILING_TOLERANCE_DB);
    expect(outTruePeak).toBeGreaterThan(MASTER_LIMITER_CEILING_DB - 1.5);
  });
  it("holds the ceiling on the worklet processor path too (shipped source, same input)", () => {
    const loaded = loadWorkletModule();
    const frames = SAMPLE_RATE / 4;
    const input = squareBurst(frames, 1000, 1000, 1.0);
    const processor = loaded.processorFactory({ processorOptions: { ceilingDb: MASTER_LIMITER_CEILING_DB, lookaheadMs: MASTER_LIMITER_LOOKAHEAD_MS } });
    const outputs = runProcessor(processor, [input, input]);
    expect(truePeakDbChannels(outputs)).toBeLessThanOrEqual(MASTER_LIMITER_CEILING_DB + CEILING_TOLERANCE_DB);
    const overshoot = runProcessor(loaded.processorFactory({ processorOptions: {} }), [quarterRateSine(1.0, frames), quarterRateSine(1.0, frames)]);
    expect(truePeakDbChannels(overshoot)).toBeLessThanOrEqual(MASTER_LIMITER_CEILING_DB + CEILING_TOLERANCE_DB);
  });
  it("honours a non-default ceiling", () => {
    const frames = SAMPLE_RATE / 4;
    const input = quarterRateSine(1.0, frames);
    const outputs = runKernel(new TruePeakLimiterKernel(SAMPLE_RATE, { ceilingDb: -6 }), [input, input]);
    const measured = truePeakDbChannels(outputs);
    expect(measured).toBeLessThanOrEqual(-6 + CEILING_TOLERANCE_DB);
    expect(measured).toBeGreaterThan(-7.5);
  });
  it("leaves material that is already below the ceiling untouched (apart from latency)", () => {
    const frames = SAMPLE_RATE / 4;
    const input = sine(220, 0.2, frames);
    const kernel = new TruePeakLimiterKernel(SAMPLE_RATE);
    const outputs = runKernel(kernel, [input, input]);
    expect(kernel.gainReductionDb).toBe(0);
    const latency = kernel.latencySamples;
    let maxDiff = 0;
    for (let i = latency; i < frames; i++) {
      maxDiff = Math.max(maxDiff, Math.abs(outputs[0][i] - input[i - latency]));
    }
    expect(maxDiff).toBeLessThan(1e-6);
    for (let i = 0; i < latency; i++) expect(outputs[0][i]).toBe(0);
  });
});
describe("E-12 · limiter ballistics", () => {
  it("releases the gain after a transient instead of staying ducked", () => {
    const frames = SAMPLE_RATE;
    const burstStart = Math.round(0.02 * SAMPLE_RATE);
    const burstLength = Math.round(0.02 * SAMPLE_RATE);
    const probeStart = Math.round(0.5 * SAMPLE_RATE);
    const input = new Float32Array(frames);
    input.set(squareBurst(burstLength, 0, burstLength, 2.0), burstStart);
    input.set(sine(220, 0.1, frames - probeStart), probeStart);
    const kernel = new TruePeakLimiterKernel(SAMPLE_RATE);
    const outputs = runKernel(kernel, [input, input]);
    const envelope = new TruePeakLimiterKernel(SAMPLE_RATE);
    const chunk = 128;
    let maxReduction = 0;
    for (let start = 0; start < frames; start += chunk) {
      const count = Math.min(chunk, frames - start);
      envelope.processBlock([input.subarray(start, start + count), input.subarray(start, start + count)], [new Float32Array(count), new Float32Array(count)], count);
      maxReduction = Math.max(maxReduction, envelope.gainReductionDb);
    }
    expect(maxReduction).toBeGreaterThan(3);
    expect(kernel.gainReductionDb).toBeLessThan(0.05);
    const latency = kernel.latencySamples;
    let maxProbeDiff = 0;
    for (let i = Math.round(0.9 * SAMPLE_RATE); i < frames; i++) {
      maxProbeDiff = Math.max(maxProbeDiff, Math.abs(outputs[0][i] - input[i - latency]));
    }
    expect(maxProbeDiff).toBeLessThan(0.01);
  });
  it("is stereo-linked: a transient on one channel attenuates the other by the same gain", () => {
    const frames = SAMPLE_RATE / 4;
    const left = sine(110, 0.05, frames);
    const right = squareBurst(frames, 2000, 2000, 1.0);
    const kernel = new TruePeakLimiterKernel(SAMPLE_RATE);
    const outputs = runKernel(kernel, [left, right]);
    const latency = kernel.latencySamples;
    const probe = 2000 + latency + 200;
    const gainFromLeft = outputs[0][probe] / left[probe - latency];
    const gainFromRight = outputs[1][probe] / right[probe - latency];
    expect(gainFromRight).toBeLessThan(0.95);
    expect(gainFromLeft).toBeCloseTo(gainFromRight, 3);
  });
  it("is deterministic and block-size independent (realtime == offline)", () => {
    const frames = 4096;
    const left = noise(7, frames, 0.9);
    const right = sine(1000, 1.2, frames);
    const first = runKernel(new TruePeakLimiterKernel(SAMPLE_RATE), [left, right], 128);
    const second = runKernel(new TruePeakLimiterKernel(SAMPLE_RATE), [left, right], 128);
    expect(second[0]).toEqual(first[0]);
    expect(second[1]).toEqual(first[1]);
    const whole = new TruePeakLimiterKernel(SAMPLE_RATE);
    const wholeOut = runKernel(whole, [left, right], frames);
    const odd = runKernel(new TruePeakLimiterKernel(SAMPLE_RATE), [left, right], 37);
    expect(odd[0]).toEqual(wholeOut[0]);
    expect(odd[1]).toEqual(wholeOut[1]);
  });
  it("reports the lookahead as latency and delays the stream by exactly that much", () => {
    const kernel = new TruePeakLimiterKernel(SAMPLE_RATE);
    const expected = Math.round((MASTER_LIMITER_LOOKAHEAD_MS / 1000) * SAMPLE_RATE);
    expect(kernel.latencySamples).toBe(expected);
    expect(kernel.latencySeconds).toBeCloseTo(expected / SAMPLE_RATE, 12);
    const input = new Float32Array(1024);
    input[0] = 0.25;
    const outputs = runKernel(kernel, [input]);
    expect(outputs[0][expected]).toBeCloseTo(0.25, 6);
    for (let i = 0; i < expected; i++) expect(outputs[0][i]).toBe(0);
  });
  it("limits a full stereo mix through the convenience wrapper", () => {
    const frames = SAMPLE_RATE / 4;
    const mix = noise(99, frames, 1.4);
    const { channels, latencySamples } = limitBuffers([mix, mix], SAMPLE_RATE);
    expect(latencySamples).toBeGreaterThan(0);
    expect(truePeakDbChannels(channels)).toBeLessThanOrEqual(MASTER_LIMITER_CEILING_DB + CEILING_TOLERANCE_DB);
  });
});
describe("E-12 · worklet parity", () => {
  it("registers the processor under the name the loader instantiates", () => {
    const loaded = loadWorkletModule();
    expect(loaded.registered.map((entry) => entry.name)).toEqual([MASTER_LIMITER_PROCESSOR_NAME]);
  });
  it("produces sample-identical output to the TypeScript kernel", () => {
    const loaded = loadWorkletModule();
    const frames = 4096;
    const left = noise(3, frames, 0.8);
    const right = sine(1500, 1.1, frames);
    const tsKernel = new TruePeakLimiterKernel(SAMPLE_RATE);
    const tsOut = runKernel(tsKernel, [left, right], 128);
    const jsKernel = loaded.kernelFactory(SAMPLE_RATE, {});
    const jsOutputs = [new Float32Array(frames), new Float32Array(frames)];
    for (let start = 0; start < frames; start += 128) {
      const count = Math.min(128, frames - start);
      jsKernel.processBlock(
        [left.subarray(start, start + count), right.subarray(start, start + count)],
        [jsOutputs[0].subarray(start, start + count), jsOutputs[1].subarray(start, start + count)],
        count
      );
    }
    expect(maxAbsDifference(tsOut[0], jsOutputs[0])).toBeLessThan(1e-6);
    expect(maxAbsDifference(tsOut[1], jsOutputs[1])).toBeLessThan(1e-6);
    const processorOut = runProcessor(loaded.processorFactory({ processorOptions: {} }), [left, right], 128);
    expect(maxAbsDifference(tsOut[0], processorOut[0])).toBeLessThan(1e-6);
    expect(maxAbsDifference(tsOut[1], processorOut[1])).toBeLessThan(1e-6);
  });
  it("passes silence through when nothing is connected", () => {
    const loaded = loadWorkletModule();
    const processor = loaded.processorFactory({ processorOptions: {} });
    const output = new Float32Array(128).fill(0.5);
    expect(processor.process([], [[output]])).toBe(true);
    expect(Array.from(output)).toEqual(new Array(128).fill(0));
  });
});
describe("E-12 · master limiter graph wiring", () => {
  let restore: (() => void) | null = null;
  const originalWorkletNode = (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode;
  afterEach(() => {
    (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode = originalWorkletNode;
    restore?.();
    restore = null;
  });
  it("falls back to the configured compressor when AudioWorklet is unavailable", async () => {
    restore = installFakeAudioContext();
    const ctx = new FakeAudioContext();
    expect((ctx as unknown as { audioWorklet?: unknown }).audioWorklet).toBeUndefined();
    const handle = createMasterLimiter(ctx as unknown as BaseAudioContext);
    expect(handle.kind).toBe("fallback");
    expect(await handle.ready).toBe("fallback");
    expect(handle.input).toBe(handle.output);
    expect(handle.input).toBeInstanceOf(FakeCompressorNode);
    expect(handle.latencySamples).toBe(0);
    expect(handle.latencySeconds).toBe(0);
    const compressor = handle.input as unknown as FakeCompressorNode;
    expect(compressor.threshold.value).toBe(-1);
    expect(compressor.ratio.value).toBe(20);
  });
  it("upgrades to the worklet asynchronously without changing input/output identity", async () => {
    class FakeAudioWorkletNode extends FakeNode {
      port = { postMessage: (_message: unknown) => {}, onmessage: null as unknown };
      constructor(
        public context: unknown,
        public name: string,
        public options?: { processorOptions?: Record<string, number> }
      ) {
        super();
      }
    }
    (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode = FakeAudioWorkletNode;
    restore = installFakeAudioContext();
    const ctx = new FakeAudioContext();
    const loadedModules: string[] = [];
    (ctx as unknown as { audioWorklet: unknown }).audioWorklet = {
      addModule: async (url: string) => {
        loadedModules.push(url);
      },
    };
    const handle = createMasterLimiter(ctx as unknown as BaseAudioContext);
    const inputNode = handle.input;
    const outputNode = handle.output;
    expect(handle.kind).toBe("fallback");
    expect(handle.input).not.toBe(handle.output);
    expect(await handle.ready).toBe("worklet");
    expect(handle.kind).toBe("worklet");
    expect(loadedModules).toEqual([MASTER_LIMITER_WORKLET_URL]);
    expect(handle.input).toBe(inputNode);
    expect(handle.output).toBe(outputNode);
    expect(handle.input).not.toBe(handle.output);
    const workletNode = (outputNode as unknown as FakeNode).incoming.find(
      (node) => node instanceof FakeAudioWorkletNode
    ) as FakeAudioWorkletNode | undefined;
    expect(workletNode).toBeDefined();
    expect(workletNode!.name).toBe(MASTER_LIMITER_PROCESSOR_NAME);
    expect(workletNode!.options?.processorOptions?.ceilingDb).toBe(MASTER_LIMITER_CEILING_DB);
    expect(workletNode!.incoming).toContain(inputNode);
    expect(handle.latencySamples).toBe(Math.round((MASTER_LIMITER_LOOKAHEAD_MS / 1000) * ctx.sampleRate));
    expect(handle.latencySeconds).toBeCloseTo(handle.latencySamples / ctx.sampleRate, 12);
    expect(Math.abs(handle.latencySeconds - MASTER_LIMITER_LOOKAHEAD_MS / 1000)).toBeLessThan(1 / ctx.sampleRate);
    handle.dispose();
  });
  it("keeps dbToLinear consistent with the documented −1 dBTP ceiling", () => {
    expect(dbToLinear(MASTER_LIMITER_CEILING_DB)).toBeCloseTo(0.891251, 6);
  });
});
function hashOutput(channels: Float32Array[], gain: number): string {
  let h = 0x811c9dc5;
  for (const channel of channels) {
    const bits = new Uint32Array(channel.buffer, channel.byteOffset, channel.length);
    for (let i = 0; i < bits.length; i++) {
      h ^= bits[i];
      h = Math.imul(h, 0x01000193) >>> 0;
    }
  }
  const gainBits = new Uint32Array(Float32Array.of(gain).buffer);
  h ^= gainBits[0];
  h = Math.imul(h, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}
describe("M14 · the deque window reproduces the scan it replaced", () => {
  const GOLDEN: Array<{ name: string; channels: () => Float32Array[]; blockSize: number; hash: string; }> = [
    {
      name: "a sine well above the ceiling",
      channels: () => [sine(220, 1.6, 1500)],
      blockSize: 128,
      hash: "ece14914",
    },
    {
      name: "the inter-sample overshoot case",
      channels: () => [quarterRateSine(0.707, 1500)],
      blockSize: 128,
      hash: "f65fefcf",
    },
    {
      name: "broadband noise above the ceiling",
      channels: () => [noise(7, 1500, 1.3)],
      blockSize: 128,
      hash: "47efd079",
    },
    {
      name: "a transient burst, so the attack and the release both run",
      channels: () => [squareBurst(2048, 300, 700)],
      blockSize: 128,
      hash: "153beab7",
    },
    {
      name: "two channels sharing one gain (stereo link)",
      channels: () => [noise(1, 1200, 1.4), sine(110, 1.1, 1200)],
      blockSize: 128,
      hash: "3fde5ef9",
    },
    {
      name: "the same material in 37-frame blocks",
      channels: () => [noise(9, 1500, 1.2)],
      blockSize: 37,
      hash: "34817002",
    },
    {
      name: "material below the ceiling, where the window stays at unity",
      channels: () => [sine(440, 0.3, 900)],
      blockSize: 128,
      hash: "594e1308",
    },
  ];
  it("produces the same samples and the same gain trajectory as the per-sample scan", () => {
    for (const golden of GOLDEN) {
      const kernel = new TruePeakLimiterKernel(SAMPLE_RATE);
      const out = runKernel(kernel, golden.channels(), golden.blockSize);
      expect(hashOutput(out, kernel.gainLinear), golden.name).toBe(golden.hash);
    }
  });
  it("no longer scans the window per sample", () => {
    const files = [path.resolve(process.cwd(), "src/audio/MasterLimiter.ts"), path.resolve(process.cwd(), "public/limiterWorklet.js")];
    for (const file of files) {
      const source = fs.readFileSync(file, "utf8");
      expect(source, `${path.basename(file)} should use the deque`).toMatch(/dequeHead/);
      expect(source, `${path.basename(file)} must not scan the window per sample`).not.toMatch(
        /for \(\s*(?:let|var)\s+\w+\s*=\s*0;\s*\w+\s*<\s*windowSize/
      );
    }
  });
});
describe("E-12 · the ceiling follows a detector stream when it has one", () => {
  const programmeWithDip = () => {
    const frames = SAMPLE_RATE;
    const signal = new Float32Array(frames);
    for (let i = 0; i < frames; i += 1) {
      const inDip = i > frames * 0.4 && i < frames * 0.6;
      signal[i] = (inDip ? 0.05 : 1.4) * Math.sin((2 * Math.PI * 220 * i) / SAMPLE_RATE);
    }
    return signal;
  };
  const dipDepthDb = (buffer: Float32Array) => {
    const window = Math.round(SAMPLE_RATE * 0.02);
    const at = (fraction: number) => {
      const from = Math.round(buffer.length * fraction);
      let sum = 0;
      for (let i = from; i < from + window && i < buffer.length; i += 1) sum += buffer[i] * buffer[i];
      return Math.sqrt(sum / window);
    };
    const body = Math.max(at(0.2), at(0.6));
    const dip = at(0.44);
    return 20 * Math.log10(Math.max(dip, 1e-9) / Math.max(body, 1e-9));
  };
  const run = (detector: Float32Array | null) => {
    const signal = programmeWithDip();
    const kernel = new TruePeakLimiterKernel(SAMPLE_RATE);
    const frames = signal.length;
    const out = new Float32Array(frames);
    for (let start = 0; start < frames; start += 128) {
      const count = Math.min(128, frames - start);
      kernel.processBlock([signal.subarray(start, start + count)], [out.subarray(start, start + count)], count, detector ? [detector.subarray(start, start + count)] : null);
    }
    return out;
  };
  it("keeps a 200 ms dip — with a detector, and now without one too", () => {
    const steady = new Float32Array(SAMPLE_RATE).fill(1.4);
    const withDetector = dipDepthDb(run(steady));
    const selfDetected = dipDepthDb(run(null));
    const inputDipDb = 20 * Math.log10(0.05 / 1.4);
    expect(Math.abs(withDetector - inputDipDb), `detector path (${withDetector.toFixed(1)} dB)`).toBeLessThan(1);
    expect(Math.abs(selfDetected - inputDipDb), `self-detecting path (${selfDetected.toFixed(1)} dB)`).toBeLessThan(1);
  });
  it("still enforces the ceiling, because the detector can only be louder than the programme", () => {
    const louderDetector = new Float32Array(SAMPLE_RATE).fill(2.0);
    const out = run(louderDetector);
    expect(truePeakDbChannels([out])).toBeLessThanOrEqual(MASTER_LIMITER_CEILING_DB + CEILING_TOLERANCE_DB);
  });
});
describe("E-12 · a detector that carries no signal cannot disable the ceiling", () => {
  const loud = () => {
    const frames = SAMPLE_RATE;
    const signal = new Float32Array(frames);
    for (let i = 0; i < frames; i += 1) signal[i] = 1.4 * Math.sin((2 * Math.PI * 220 * i) / SAMPLE_RATE);
    return signal;
  };
  const peakDb = (detector: Float32Array | null) => {
    const signal = loud();
    const kernel = new TruePeakLimiterKernel(SAMPLE_RATE);
    const out = new Float32Array(signal.length);
    for (let start = 0; start < signal.length; start += 128) {
      const count = Math.min(128, signal.length - start);
      kernel.processBlock([signal.subarray(start, start + count)], [out.subarray(start, start + count)], count, detector ? [detector.subarray(start, start + count)] : null);
    }
    let peak = 0;
    for (let i = 0; i < out.length; i += 1) peak = Math.max(peak, Math.abs(out[i]));
    return 20 * Math.log10(Math.max(peak, 1e-9));
  };
  it("ignores a denormal detector and limits anyway", () => {
    const denormal = new Float32Array(SAMPLE_RATE).fill(1e-9);
    expect(peakDb(denormal)).toBeLessThanOrEqual(MASTER_LIMITER_CEILING_DB + CEILING_TOLERANCE_DB);
    expect(peakDb(new Float32Array(SAMPLE_RATE))).toBeLessThanOrEqual(MASTER_LIMITER_CEILING_DB + CEILING_TOLERANCE_DB);
  });
});
