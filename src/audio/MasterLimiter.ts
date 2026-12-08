import { applyMasterLimiter } from "./voiceRegistry";
export type MasterLimiterKind = "worklet" | "fallback";
export const MASTER_LIMITER_CEILING_DB = -1.0;
export const MASTER_LIMITER_DETECTOR_MARGIN_DB = 0.3;
export const MASTER_LIMITER_INTERNAL_CEILING_DB =
  MASTER_LIMITER_CEILING_DB - MASTER_LIMITER_DETECTOR_MARGIN_DB;
export const MASTER_LIMITER_LOOKAHEAD_MS = 3.0;
export const MASTER_LIMITER_RELEASE_FAST_MS = 80;
export const MASTER_LIMITER_RELEASE_SLOW_MS = 400;
export const MASTER_LIMITER_RELEASE_KNEE_DB = 6;
export const MASTER_LIMITER_RELEASE_HOLD_MS = 180;
export const MASTER_LIMITER_WORKLET_URL = "/limiterWorklet.js";
export const MASTER_LIMITER_PROCESSOR_NAME = "groove-limiter-processor";
export const LIMITER_TRUE_PEAK_OVERSAMPLE = 4;
export const LIMITER_TRUE_PEAK_TAPS_PER_PHASE = 12;
export const LIMITER_TRUE_PEAK_KAISER_BETA = 8.0;
export interface MasterLimiterOptions {
  ceilingDb?: number;
  lookaheadMs?: number;
  releaseFastMs?: number;
  releaseHoldMs?: number;
  releaseSlowMs?: number;
  detector?: AudioNode | null;
}
function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}
function besselI0(x: number): number {
  let sum = 1;
  let term = 1;
  const half = x / 2;
  for (let k = 1; k < 64; k++) {
    term *= (half / k) * (half / k);
    sum += term;
    if (term < 1e-16 * sum) break;
  }
  return sum;
}
let cachedLimiterTaps: Float32Array[] | null = null;
export function limiterTruePeakTaps(): Float32Array[] {
  if (cachedLimiterTaps) return cachedLimiterTaps;
  const L = LIMITER_TRUE_PEAK_OVERSAMPLE;
  const P = LIMITER_TRUE_PEAK_TAPS_PER_PHASE;
  const N = L * P;
  const centre = N / 2;
  const windowCentre = (N - 1) / 2;
  const i0 = besselI0(LIMITER_TRUE_PEAK_KAISER_BETA);
  const prototype = new Float64Array(N);
  for (let n = 0; n < N; n++) {
    const t = (n - centre) / L;
    const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
    const r = (n - windowCentre) / windowCentre;
    const window = besselI0(LIMITER_TRUE_PEAK_KAISER_BETA * Math.sqrt(Math.max(0, 1 - r * r))) / i0;
    prototype[n] = sinc * window;
  }
  const branches: Float32Array[] = [];
  for (let p = 0; p < L; p++) {
    const taps = new Float32Array(P);
    let sum = 0;
    for (let k = 0; k < P; k++) {
      taps[k] = prototype[k * L + p];
      sum += taps[k];
    }
    if (sum !== 0) {
      for (let k = 0; k < P; k++) taps[k] /= sum;
    }
    branches.push(taps);
  }
  cachedLimiterTaps = branches;
  return branches;
}
export class TruePeakLimiterKernel {
  readonly sampleRate: number;
  readonly ceilingDb: number;
  readonly ceilingLinear: number;
  readonly lookaheadMs: number;
  readonly lookaheadSamples: number;
  readonly releaseFastMs: number;
  readonly releaseHoldMs: number;
  readonly releaseSlowMs: number;
  private readonly taps: Float32Array[];
  private readonly historyLength: number;
  private readonly delayLines: Float32Array[] = [];
  private readonly histories: Float32Array[] = [];
  private readonly fastCoefficient: number;
  private readonly slowCoefficient: number;
  private readonly dequeIndex: Int32Array;
  private readonly dequeValue: Float32Array;
  private readonly dequeCapacity: number;
  private dequeHead = 0;
  private dequeTail = 0;
  private samplesProcessed = 0;
  private holdUntil = 0;
  private holdSamples = 0;
  private delayIndex = 0;
  private gain = 1;
  private scratch: Float32Array;
  private framePeak: Float32Array;
  constructor(sampleRate: number, options: MasterLimiterOptions = {}) {
    this.sampleRate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 44100;
    this.ceilingDb = Number.isFinite(options.ceilingDb) ? (options.ceilingDb as number) : MASTER_LIMITER_CEILING_DB;
    this.ceilingLinear = dbToLinear(this.ceilingDb);
    this.lookaheadMs = Number.isFinite(options.lookaheadMs)
      ? Math.max(0, options.lookaheadMs as number)
      : MASTER_LIMITER_LOOKAHEAD_MS;
    this.lookaheadSamples = Math.max(1, Math.round((this.lookaheadMs / 1000) * this.sampleRate));
    this.releaseHoldMs = Number.isFinite(options.releaseHoldMs)
      ? Math.max(0, options.releaseHoldMs as number)
      : MASTER_LIMITER_RELEASE_HOLD_MS;
    this.releaseFastMs = Number.isFinite(options.releaseFastMs)
      ? Math.max(0.1, options.releaseFastMs as number)
      : MASTER_LIMITER_RELEASE_FAST_MS;
    this.releaseSlowMs = Number.isFinite(options.releaseSlowMs)
      ? Math.max(this.releaseFastMs, options.releaseSlowMs as number)
      : Math.max(this.releaseFastMs, MASTER_LIMITER_RELEASE_SLOW_MS);
    this.taps = limiterTruePeakTaps();
    this.historyLength = LIMITER_TRUE_PEAK_TAPS_PER_PHASE - 1;
    this.dequeCapacity = this.lookaheadSamples + 2;
    this.dequeIndex = new Int32Array(this.dequeCapacity);
    this.dequeValue = new Float32Array(this.dequeCapacity);
    this.scratch = new Float32Array(this.historyLength + 128);
    this.framePeak = new Float32Array(128);
    this.holdSamples = Math.round((this.releaseHoldMs / 1000) * this.sampleRate);
    this.fastCoefficient = 1 - Math.exp(-1 / ((this.releaseFastMs / 1000) * this.sampleRate));
    this.slowCoefficient = 1 - Math.exp(-1 / ((this.releaseSlowMs / 1000) * this.sampleRate));
  }
  get latencySamples(): number {
    return this.lookaheadSamples;
  }
  get latencySeconds(): number {
    return this.lookaheadSamples / this.sampleRate;
  }
  get gainReductionDb(): number {
    return this.gain >= 1 ? 0 : -20 * Math.log10(this.gain);
  }
  get gainLinear(): number {
    return this.gain;
  }
  reset(): void {
    for (const line of this.delayLines) line.fill(0);
    for (const history of this.histories) history.fill(0);
    this.dequeHead = 0;
    this.dequeTail = 0;
    this.samplesProcessed = 0;
    this.delayIndex = 0;
    this.gain = 1;
  }
  private ensureChannels(count: number): void {
    while (this.delayLines.length < count) {
      this.delayLines.push(new Float32Array(this.lookaheadSamples));
      this.histories.push(new Float32Array(this.historyLength));
    }
  }
  private ensureCapacity(frames: number): void {
    if (this.scratch.length < this.historyLength + frames) {
      this.scratch = new Float32Array(this.historyLength + frames);
    }
    if (this.framePeak.length < frames) {
      this.framePeak = new Float32Array(frames);
    }
  }
  processBlock(
    inputs: Float32Array[],
    outputs: Float32Array[],
    frames: number,
    detector: Float32Array[] | null = null
  ): void {
    const channels = Math.min(inputs.length, outputs.length);
    if (channels <= 0 || frames <= 0) return;
    this.ensureChannels(channels);
    this.ensureCapacity(frames);
    const P = LIMITER_TRUE_PEAK_TAPS_PER_PHASE;
    const histLen = this.historyLength;
    const peak = this.framePeak;
    peak.fill(0, 0, frames);
    const detectorChannels = detector && detector.length ? detector.length : 0;
    let detectorCarriesSignal = false;
    if (detectorChannels) {
      for (let c = 0; c < detectorChannels && !detectorCarriesSignal; c += 1) {
        const channel = detector![c];
        for (let i = 0; i < frames; i += 1) {
          if (Math.abs(channel[i]) > 1e-6) {
            detectorCarriesSignal = true;
            break;
          }
        }
      }
    }
    for (let c = 0; c < channels; c++) {
      const source = (detectorCarriesSignal ? detector![c % detectorChannels] : inputs[c]) as Float32Array;
      const scratch = this.scratch;
      scratch.set(this.histories[c], 0);
      scratch.set(source.subarray(0, frames), histLen);
      const t0 = this.taps[0];
      const t1 = this.taps[1];
      const t2 = this.taps[2];
      const t3 = this.taps[3];
      for (let i = 0; i < frames; i++) {
        const base = histLen + i;
        let a0 = 0;
        let a1 = 0;
        let a2 = 0;
        let a3 = 0;
        for (let k = 0; k < P; k++) {
          const x = scratch[base - k];
          a0 += t0[k] * x;
          a1 += t1[k] * x;
          a2 += t2[k] * x;
          a3 += t3[k] * x;
        }
        let m = Math.abs(scratch[base]);
        const v0 = Math.abs(a0);
        if (v0 > m) m = v0;
        const v1 = Math.abs(a1);
        if (v1 > m) m = v1;
        const v2 = Math.abs(a2);
        if (v2 > m) m = v2;
        const v3 = Math.abs(a3);
        if (v3 > m) m = v3;
        if (m > peak[i]) peak[i] = m;
      }
      this.histories[c].set(scratch.subarray(frames, frames + histLen));
    }
    const D = this.lookaheadSamples;
    const windowSize = D + 1;
    const ceiling = this.ceilingLinear;
    const capacity = this.dequeCapacity;
    for (let i = 0; i < frames; i++) {
      const truePeak = peak[i];
      const required = truePeak > 0 ? Math.min(1, ceiling / truePeak) : 1;
      const stored = Math.fround(required);
      const oldest = this.samplesProcessed - windowSize;
      while (this.dequeHead !== this.dequeTail && this.dequeIndex[this.dequeHead] <= oldest) {
        this.dequeHead = this.dequeHead + 1 === capacity ? 0 : this.dequeHead + 1;
      }
      while (this.dequeHead !== this.dequeTail) {
        const back = this.dequeTail === 0 ? capacity - 1 : this.dequeTail - 1;
        if (this.dequeValue[back] < stored) break;
        this.dequeTail = back;
      }
      this.dequeIndex[this.dequeTail] = this.samplesProcessed;
      this.dequeValue[this.dequeTail] = stored;
      this.dequeTail = this.dequeTail + 1 === capacity ? 0 : this.dequeTail + 1;
      this.samplesProcessed += 1;
      const target = this.dequeValue[this.dequeHead];
      if (target <= this.gain) {
        this.gain = target;
        this.holdUntil = this.samplesProcessed + this.holdSamples;
      } else if (this.samplesProcessed < this.holdUntil) {
        // Held: a dip shorter than the hold cannot be refilled by the ceiling's own recovery (A2).
      } else {
        const reductionDb = this.gain <= 1e-6 ? 120 : -20 * Math.log10(this.gain);
        const coefficient =
          reductionDb > MASTER_LIMITER_RELEASE_KNEE_DB ? this.slowCoefficient : this.fastCoefficient;
        this.gain += (target - this.gain) * coefficient;
        if (this.gain > target) this.gain = target;
      }
      const gain = this.gain;
      for (let c = 0; c < channels; c++) {
        const line = this.delayLines[c];
        const delayed = line[this.delayIndex];
        line[this.delayIndex] = inputs[c][i];
        outputs[c][i] = delayed * gain;
      }
      this.delayIndex = this.delayIndex + 1 === D ? 0 : this.delayIndex + 1;
    }
  }
}
export function limitBuffers(
  channels: Float32Array[],
  sampleRate: number,
  options: MasterLimiterOptions = {}
): { channels: Float32Array[]; latencySamples: number; gainReductionDb: number } {
  const kernel = new TruePeakLimiterKernel(sampleRate, options);
  const frames = channels.length > 0 ? channels[0].length : 0;
  const outputs = channels.map(() => new Float32Array(frames));
  kernel.processBlock(channels, outputs, frames);
  return { channels: outputs, latencySamples: kernel.latencySamples, gainReductionDb: kernel.gainReductionDb };
}
export interface MasterLimiterHandle {
  readonly input: AudioNode;
  readonly output: AudioNode;
  readonly kind: MasterLimiterKind;
  readonly latencySamples: number;
  readonly latencySeconds: number;
  readonly ready: Promise<MasterLimiterKind>;
  dispose(): void;
}
let warnedAboutFallback = false;
function createFallbackLimiter(ctx: BaseAudioContext): DynamicsCompressorNode {
  const limiter = ctx.createDynamicsCompressor();
  applyMasterLimiter(limiter, ctx);
  return limiter;
}
function warnWorkletUnavailable(): void {
  if (warnedAboutFallback) return;
  warnedAboutFallback = true;
  console.warn("[MasterLimiter] AudioWorklet unavailable — using the DynamicsCompressor fallback " + "(no true-peak ceiling, no lookahead). Peak limiting is degraded.");
}
function audioWorkletAvailable(ctx: BaseAudioContext): boolean {
  if (typeof AudioWorkletNode === "undefined") return false;
  const worklet = (ctx as BaseAudioContext & { audioWorklet?: AudioWorklet }).audioWorklet;
  return !!worklet && typeof worklet.addModule === "function";
}
export function createMasterLimiter(
  ctx: BaseAudioContext,
  options: MasterLimiterOptions = {}
): MasterLimiterHandle {
  const ceilingDb = Number.isFinite(options.ceilingDb) ? (options.ceilingDb as number) : MASTER_LIMITER_CEILING_DB;
  const requestedLookaheadMs = Number.isFinite(options.lookaheadMs)
    ? Math.max(0, options.lookaheadMs as number)
    : MASTER_LIMITER_LOOKAHEAD_MS;
  if (!audioWorkletAvailable(ctx)) {
    warnWorkletUnavailable();
    const compressor = createFallbackLimiter(ctx);
    return {
      input: compressor,
      output: compressor,
      kind: "fallback",
      latencySamples: 0,
      latencySeconds: 0,
      ready: Promise.resolve<MasterLimiterKind>("fallback"),
      dispose: () => {
        try {
          compressor.disconnect();
        } catch {
          /* already detached */
        }
      },
    };
  }
  const input = ctx.createGain();
  input.gain.value = 1;
  const output = ctx.createGain();
  output.gain.value = 1;
  let active: AudioNode = createFallbackLimiter(ctx);
  input.connect(active);
  active.connect(output);
  let disposed = false;
  let currentKind: MasterLimiterKind = "fallback";
  const latencySamples = Math.max(1, Math.round((requestedLookaheadMs / 1000) * ctx.sampleRate));
  const ready = (async (): Promise<MasterLimiterKind> => {
    try {
      const worklet = (ctx as BaseAudioContext & { audioWorklet: AudioWorklet }).audioWorklet;
      await worklet.addModule(MASTER_LIMITER_WORKLET_URL);
      if (disposed) return "fallback";
      const node = new AudioWorkletNode(ctx, MASTER_LIMITER_PROCESSOR_NAME, {
        numberOfInputs: options.detector ? 2 : 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: "explicit",
        channelInterpretation: "speakers",
        processorOptions: { ceilingDb, lookaheadMs: requestedLookaheadMs, sampleRate: ctx.sampleRate, releaseFastMs: options.releaseFastMs, releaseSlowMs: options.releaseSlowMs },
      });
      try {
        input.disconnect(active);
      } catch {
        /* not connected */
      }
      try {
        active.disconnect(output);
      } catch {
        /* not connected */
      }
      if (options.detector) options.detector.connect(node, 0, 1);
      input.connect(node);
      node.connect(output);
      active = node;
      currentKind = "worklet";
      return "worklet";
    } catch (error) {
      console.warn("[MasterLimiter] Could not install the limiter AudioWorklet:", error);
      return "fallback";
    }
  })();
  return {
    input,
    output,
    get kind() {
      return currentKind;
    },
    latencySamples,
    latencySeconds: latencySamples / ctx.sampleRate,
    ready,
    dispose: () => {
      disposed = true;
      try {
        input.disconnect();
      } catch {
        /* already detached */
      }
      try {
        output.disconnect();
      } catch {
        /* already detached */
      }
      try {
        active.disconnect();
      } catch {
        /* already detached */
      }
    },
  };
}
