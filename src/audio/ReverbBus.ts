const IR_CACHE = new Map<string, { left: Float32Array; right: Float32Array }>();
import { DEFAULT_NOISE_SEED, fillWhiteNoise, hashSeed } from "./noise";
export interface ReverbParams {
  enabled: boolean;
  decaySec: number;
  damping: number;
  preDelayMs: number;
  width: number;
  returnLevel: number;
  sendHighpassHz: number;
}
export const REVERB_DECAY_MIN_SEC = 0.2;
export const REVERB_DECAY_MAX_SEC = 10;
export const REVERB_PREDELAY_MAX_MS = 250;
export const DEFAULT_REVERB_PARAMS: ReverbParams = { enabled: true, decaySec: 1.8, damping: 0.4, preDelayMs: 20, width: 1, returnLevel: 0.35, sendHighpassHz: 160 };
const RETURN_RAMP_SEC = 0.02;
const TAIL_PAD_SEC = 0.05;
const TAIL_ATTACK_SEC = 0.02;
const EARLY_REFLECTION_SPAN_MS = 30;
const EARLY_TAP_MS = [4.2, 9.8, 15.6, 22.1, 28.7];
const EARLY_TAP_GAIN = [0.62, 0.47, -0.34, 0.26, -0.19];
const DAMPING_SPLIT_HZ = 800;
const DAMPING_HIGH_MIN_RATIO = 0.25;
const R60_LN = Math.log(1000);
const IMPULSE_SEED_LEFT = DEFAULT_NOISE_SEED;
const IMPULSE_SEED_RIGHT = hashSeed(DEFAULT_NOISE_SEED);
const NORMALIZE_GAIN_CALIBRATION = 0.00125;
const NORMALIZE_CALIBRATION_SAMPLE_RATE = 44100;
const NORMALIZE_MIN_POWER = 0.000125;
function clampParam(
  value: number | undefined,
  min: number,
  max: number,
  fallback: number
): number {
  if (value === undefined || Number.isNaN(value)) return fallback;
  if (value === Infinity) return max;
  if (value === -Infinity) return min;
  if (!Number.isFinite(value)) return fallback;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
function resolveParams(base: ReverbParams, patch: Partial<ReverbParams>): ReverbParams {
  return {
    enabled: typeof patch.enabled === "boolean" ? patch.enabled : base.enabled,
    decaySec: clampParam(patch.decaySec, REVERB_DECAY_MIN_SEC, REVERB_DECAY_MAX_SEC, base.decaySec),
    damping: clampParam(patch.damping, 0, 1, base.damping),
    preDelayMs: clampParam(patch.preDelayMs, 0, REVERB_PREDELAY_MAX_MS, base.preDelayMs),
    width: clampParam(patch.width, 0, 1, base.width),
    returnLevel: clampParam(patch.returnLevel, 0, 1, base.returnLevel),
    sendHighpassHz: clampParam(patch.sendHighpassHz, 0, 20000, base.sendHighpassHz),
  };
}
function applySpecNormalization(buffer: AudioBuffer): void {
  const channels = buffer.numberOfChannels;
  const length = buffer.length;
  let power = 0;
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    let channelPower = 0;
    for (let i = 0; i < length; i++) {
      const sample = data[i];
      channelPower += sample * sample;
    }
    power += channelPower;
  }
  power = Math.sqrt(power / (channels * length));
  if (!Number.isFinite(power) || power < NORMALIZE_MIN_POWER) {
    power = NORMALIZE_MIN_POWER;
  }
  let scale = (1 / power) * NORMALIZE_GAIN_CALIBRATION;
  if (buffer.sampleRate) {
    scale *= NORMALIZE_CALIBRATION_SAMPLE_RATE / buffer.sampleRate;
  }
  if (channels === 4) scale *= 0.5;
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] *= scale;
  }
}
function biquadStep(state: Float64Array, coeffs: Float64Array, x: number): number {
  const y =
    coeffs[0] * x +
    coeffs[1] * state[0] +
    coeffs[2] * state[1] -
    coeffs[3] * state[2] -
    coeffs[4] * state[3];
  state[1] = state[0];
  state[0] = x;
  state[3] = state[2];
  state[2] = y;
  return y;
}
export class ReverbBus {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly ctx: BaseAudioContext;
  private readonly convolver: ConvolverNode;
  private readonly sendHighpass: BiquadFilterNode;
  private params: ReverbParams;
  private impulse: AudioBuffer | null = null;
  private buildCount = 0;
  private currentReturnTarget: number;
  private disposed = false;
  constructor(ctx: BaseAudioContext, params: Partial<ReverbParams> = {}) {
    this.ctx = ctx;
    this.params = resolveParams(DEFAULT_REVERB_PARAMS, params);
    this.input = ctx.createGain();
    this.input.gain.value = 1;
    this.convolver = ctx.createConvolver();
    this.convolver.normalize = false;
    this.output = ctx.createGain();
    const initialReturn = this.params.enabled ? this.params.returnLevel : 0;
    this.currentReturnTarget = initialReturn;
    this.output.gain.setValueAtTime(initialReturn, ctx.currentTime);
    this.sendHighpass = ctx.createBiquadFilter();
    this.sendHighpass.type = "highpass";
    this.sendHighpass.Q.value = 0.707;
    this.applySendHighpass();
    this.input.connect(this.sendHighpass);
    this.sendHighpass.connect(this.convolver);
    this.convolver.connect(this.output);
    this.rebuildImpulse();
  }
  private applySendHighpass(): void {
    const hz = this.params.sendHighpassHz;
    const value = Number.isFinite(hz) && hz > 0 ? Math.min(hz, 20000) : 10;
    this.sendHighpass.frequency.setValueAtTime(value, this.ctx.currentTime);
  }
  public setParams(patch: Partial<ReverbParams>): void {
    if (this.disposed) return;
    const next = resolveParams(this.params, patch);
    const sendShapingChanged = next.sendHighpassHz !== this.params.sendHighpassHz;
    const previous = this.params;
    this.params = next;
    const synthesisChanged =
      next.decaySec !== previous.decaySec ||
      next.damping !== previous.damping ||
      next.preDelayMs !== previous.preDelayMs ||
      next.width !== previous.width;
    if (synthesisChanged) this.rebuildImpulse();
    if (sendShapingChanged) this.applySendHighpass();
    this.applyReturnLevel();
  }
  public getParams(): ReverbParams {
    return { ...this.params };
  }
  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      this.input.disconnect();
      this.sendHighpass.disconnect();
    } catch {
      /* already torn down */
    }
    try {
      this.convolver.disconnect();
    } catch {
      /* already torn down */
    }
    try {
      this.output.disconnect();
    } catch {
      /* already torn down */
    }
    try {
      this.output.gain.value = 0;
    } catch {
      /* exotic contexts without a writable param */
    }
    this.convolver.buffer = null;
    this.impulse = null;
  }
  public getImpulse(): AudioBuffer | null {
    return this.impulse;
  }
  public getImpulseBuildCount(): number {
    return this.buildCount;
  }
  public replaceImpulseWithSilence(): void {
    this.impulse = this.ctx.createBuffer(2, 1, this.ctx.sampleRate);
    this.convolver.buffer = this.impulse;
  }
  private applyReturnLevel(): void {
    const target = this.params.enabled ? this.params.returnLevel : 0;
    if (target === this.currentReturnTarget) return;
    this.currentReturnTarget = target;
    const gain = this.output.gain;
    const now = this.ctx.currentTime;
    try {
      if (typeof gain.cancelAndHoldAtTime === "function") {
        gain.cancelAndHoldAtTime(now);
      } else if (typeof gain.cancelScheduledValues === "function") {
        gain.cancelScheduledValues(now);
      }
      gain.linearRampToValueAtTime(target, now + RETURN_RAMP_SEC);
    } catch {
      gain.value = target;
    }
  }
  private rebuildImpulse(): void {
    this.impulse = this.buildImpulse();
    this.convolver.buffer = this.impulse;
    this.buildCount++;
  }
  private buildImpulse(): AudioBuffer {
    const ctx = this.ctx;
    const sampleRate = ctx.sampleRate;
    const { decaySec, damping, preDelayMs, width } = this.params;
    const cacheKey = `${sampleRate}|${decaySec}|${damping}|${preDelayMs}|${width}`;
    const cachedIr = IR_CACHE.get(cacheKey);
    if (cachedIr) {
      const impulse = ctx.createBuffer(2, cachedIr.left.length, sampleRate);
      impulse.getChannelData(0).set(cachedIr.left);
      impulse.getChannelData(1).set(cachedIr.right);
      return impulse;
    }
    const preSamples = Math.round((preDelayMs / 1000) * sampleRate);
    const earlySpanSamples = Math.round((EARLY_REFLECTION_SPAN_MS / 1000) * sampleRate);
    const tailSamples = Math.max(1, Math.ceil(decaySec * sampleRate));
    const padSamples = Math.ceil(TAIL_PAD_SEC * sampleRate);
    const tailStart = preSamples + earlySpanSamples;
    const length = tailStart + tailSamples + padSamples;
    const impulse = ctx.createBuffer(2, length, sampleRate);
    const left = impulse.getChannelData(0);
    const right = impulse.getChannelData(1);
    for (let t = 0; t < EARLY_TAP_MS.length; t++) {
      const index = preSamples + Math.round((EARLY_TAP_MS[t] / 1000) * sampleRate);
      if (index >= length) break;
      const gain = EARLY_TAP_GAIN[t];
      left[index] += gain;
      right[index] += gain;
      if (index + 1 < length) {
        left[index + 1] += gain * 0.45;
        right[index + 1] += gain * 0.45;
      }
      if (index + 2 < length) {
        left[index + 2] += gain * 0.2;
        right[index + 2] += gain * 0.2;
      }
    }
    fillWhiteNoise(left.subarray(tailStart), IMPULSE_SEED_LEFT);
    fillWhiteNoise(right.subarray(tailStart), IMPULSE_SEED_RIGHT);
    const totalTail = tailSamples + padSamples;
    const attackSamples = Math.max(1, Math.round(TAIL_ATTACK_SEC * sampleRate));
    const highRatio = 1 - (1 - DAMPING_HIGH_MIN_RATIO) * damping;
    const lowEnvelopeDecay = Math.exp(-R60_LN / (decaySec * sampleRate));
    const highEnvelopeDecay = Math.exp(-R60_LN / (decaySec * highRatio * sampleRate));
    let envelope = 0;
    let lowEnvelope = 0;
    let highEnvelope = 0;
    const splitFc = Math.min(DAMPING_SPLIT_HZ, 0.45 * sampleRate);
    const w0 = (2 * Math.PI * splitFc) / sampleRate;
    const cosW0 = Math.cos(w0);
    const sinW0 = Math.sin(w0);
    const alpha = sinW0 / (2 * Math.SQRT1_2);
    const a0 = 1 + alpha;
    const lpCoeffs = new Float64Array([((1 - cosW0) / 2) / a0, (1 - cosW0) / a0, ((1 - cosW0) / 2) / a0, (-2 * cosW0) / a0, (1 - alpha) / a0]);
    const hpCoeffs = new Float64Array([((1 + cosW0) / 2) / a0, (-(1 + cosW0)) / a0, ((1 + cosW0) / 2) / a0, (-2 * cosW0) / a0, (1 - alpha) / a0]);
    const lpStateLeft = new Float64Array(4);
    const hpStateLeft = new Float64Array(4);
    const lpStateRight = new Float64Array(4);
    const hpStateRight = new Float64Array(4);
    for (let i = 0; i < totalTail; i++) {
      const index = tailStart + i;
      const noiseLeft = left[index];
      const noiseRight = right[index];
      const mid = (noiseLeft + noiseRight) * 0.5;
      const side = (noiseLeft - noiseRight) * 0.5;
      const sampleLeft = mid + width * side;
      const sampleRight = mid - width * side;
      if (damping <= 0) {
        if (i < attackSamples) envelope = (i + 1) / attackSamples;
        else envelope *= lowEnvelopeDecay;
        left[index] = sampleLeft * envelope;
        right[index] = sampleRight * envelope;
      } else {
        if (i < attackSamples) {
          lowEnvelope = (i + 1) / attackSamples;
          highEnvelope = lowEnvelope;
        } else {
          lowEnvelope *= lowEnvelopeDecay;
          highEnvelope *= highEnvelopeDecay;
        }
        const lowLeft = biquadStep(lpStateLeft, lpCoeffs, sampleLeft);
        const highLeft = biquadStep(hpStateLeft, hpCoeffs, sampleLeft);
        const lowRight = biquadStep(lpStateRight, lpCoeffs, sampleRight);
        const highRight = biquadStep(hpStateRight, hpCoeffs, sampleRight);
        left[index] = lowLeft * lowEnvelope + highLeft * highEnvelope;
        right[index] = lowRight * lowEnvelope + highRight * highEnvelope;
      }
    }
    applySpecNormalization(impulse);
    if (IR_CACHE.size >= 32) {
      const oldest = IR_CACHE.keys().next().value;
      if (oldest !== undefined) IR_CACHE.delete(oldest);
    }
    IR_CACHE.set(cacheKey, { left: new Float32Array(left), right: new Float32Array(right) });
    return impulse;
  }
}
