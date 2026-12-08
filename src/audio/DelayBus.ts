export interface DelayParams { enabled: boolean; timeSeconds: number; feedback: number; dampHz: number; pingPong: boolean; returnLevel: number; }
export const DELAY_TIME_MIN_SEC: number = 0.02;
export const DELAY_TIME_MAX_SEC: number = 4;
export const DELAY_FEEDBACK_MAX: number = 0.9;
const DAMP_MIN_HZ = 40;
const DAMP_MAX_HZ = 18000;
const DAMP_Q = Math.SQRT1_2;
const RETURN_RAMP_SEC = 0.02;
const DELAY_TIME_RAMP_SEC = 0.02;
const DELAY_PARAM_SMOOTH_SEC = 0.012;
const FALLBACK_BPM = 120;
const BPM_MIN = 1;
const BPM_MAX = 1000;
const CROSSFADE_MIN_SEC = 0.25;
const CROSSFADE_MAX_SEC = 0.5;
export function delayCrossfadeSeconds(timeSeconds: number): number {
  return Math.min(CROSSFADE_MAX_SEC, Math.max(CROSSFADE_MIN_SEC, clampDelayTime(timeSeconds)));
}
export const DEFAULT_DELAY_PARAMS: DelayParams = { enabled: true, timeSeconds: 0.25, feedback: 0.32, dampHz: 3200, pingPong: false, returnLevel: 0.25 };
export type DelayDivision = "1/4" | "1/8d" | "1/8t" | "1/8" | "1/16" | "1/16d";
const DIVISION_BEATS: Record<DelayDivision, number> = { "1/4": 1, "1/8d": 0.75, "1/8t": 1 / 3, "1/8": 0.5, "1/16": 0.25, "1/16d": 0.375 };
export function delayDivisionSeconds(division: DelayDivision, bpm: number): number {
  const beats = DIVISION_BEATS[division] ?? DIVISION_BEATS["1/4"];
  const safeBpm = Number.isFinite(bpm) ? Math.min(BPM_MAX, Math.max(BPM_MIN, bpm)) : FALLBACK_BPM;
  return (60 / safeBpm) * beats;
}
function clampDelayTime(value: number): number {
  if (!Number.isFinite(value)) {
    return value === Infinity ? DELAY_TIME_MAX_SEC : DELAY_TIME_MIN_SEC;
  }
  return Math.min(DELAY_TIME_MAX_SEC, Math.max(DELAY_TIME_MIN_SEC, value));
}
function clampFeedback(value: number): number {
  if (!Number.isFinite(value)) return value === Infinity ? DELAY_FEEDBACK_MAX : 0;
  return Math.min(DELAY_FEEDBACK_MAX, Math.max(0, value));
}
function clampDampHz(value: number, sampleRate: number): number {
  const nyquist = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate * 0.49 : DAMP_MAX_HZ;
  const max = Math.min(DAMP_MAX_HZ, nyquist);
  const min = Math.min(DAMP_MIN_HZ, max);
  const finite = Number.isFinite(value) ? value : DEFAULT_DELAY_PARAMS.dampHz;
  return Math.min(max, Math.max(min, finite));
}
function clampReturnLevel(value: number): number {
  if (!Number.isFinite(value)) return value === Infinity ? 1 : 0;
  return Math.min(1, Math.max(0, value));
}
function normalizeParams(
  patch: Partial<DelayParams>,
  base: DelayParams,
  sampleRate: number
): DelayParams {
  const pick = <K extends keyof DelayParams>(key: K): DelayParams[K] =>
    patch[key] !== undefined ? (patch[key] as DelayParams[K]) : base[key];
  return {
    enabled: Boolean(pick("enabled")),
    timeSeconds: clampDelayTime(pick("timeSeconds")),
    feedback: clampFeedback(pick("feedback")),
    dampHz: clampDampHz(pick("dampHz"), sampleRate),
    pingPong: Boolean(pick("pingPong")),
    returnLevel: clampReturnLevel(pick("returnLevel")),
  };
}
export class DelayBus {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly _ctx: BaseAudioContext;
  private readonly _pre: GainNode;
  private readonly _wetSum: GainNode;
  private _nodes: AudioNode[] = [];
  private _genGain: GainNode | null = null;
  private _retiring: Array<{ gain: GainNode; nodes: AudioNode[]; until: number }> = [];
  private _delays: DelayNode[] = [];
  private _damps: BiquadFilterNode[] = [];
  private _fbs: GainNode[] = [];
  private _params: DelayParams;
  private readonly _supportsChannelRouting: boolean;
  private _timeApplied = false;
  private _returnApplied = false;
  private _disposed = false;
  constructor(ctx: BaseAudioContext, params?: Partial<DelayParams>) {
    if (!ctx || typeof ctx.createGain !== "function") {
      throw new TypeError("DelayBus requires a BaseAudioContext");
    }
    this._ctx = ctx;
    this._params = normalizeParams(params ?? {}, DEFAULT_DELAY_PARAMS, ctx.sampleRate);
    this._supportsChannelRouting =
      typeof ctx.createChannelSplitter === "function" &&
      typeof ctx.createChannelMerger === "function";
    this.input = ctx.createGain();
    this.input.gain.setValueAtTime(1, ctx.currentTime);
    this._pre = ctx.createGain();
    this._pre.gain.setValueAtTime(1, ctx.currentTime);
    this._wetSum = ctx.createGain();
    this._wetSum.gain.setValueAtTime(1, ctx.currentTime);
    this.output = ctx.createGain();
    this.output.gain.setValueAtTime(0, ctx.currentTime);
    this.input.connect(this._pre);
    this._wetSum.connect(this.output);
    this._build();
    this._applyAll(ctx.currentTime);
  }
  setParams(patch: Partial<DelayParams>): void {
    if (this._disposed) return;
    const next = normalizeParams(patch ?? {}, this._params, this._ctx.sampleRate);
    const pingChanged = next.pingPong !== this._params.pingPong;
    this._params = next;
    if (pingChanged) this._build();
    this._applyAll(this._ctx.currentTime);
  }
  getParams(): DelayParams {
    return { ...this._params };
  }
  dispose(): void {
    if (this._disposed) return;
    this._disposed = true;
    this._disconnect(this._pre);
    for (const node of this._nodes) this._disconnect(node);
    if (this._genGain) this._disconnect(this._genGain);
    for (const gen of this._retiring) {
      this._disconnect(gen.gain);
      for (const node of gen.nodes) this._disconnect(node);
    }
    this._nodes = [];
    this._retiring = [];
    this._delays = [];
    this._damps = [];
    this._fbs = [];
    for (const node of [this._wetSum, this.input, this.output]) this._disconnect(node);
  }
  private _disconnect(node: AudioNode): void {
    try {
      node.disconnect();
    } catch {
      /* already torn down */
    }
  }
  private _sweepRetired(now: number): void {
    if (this._retiring.length === 0) return;
    const stillFading: Array<{ gain: GainNode; nodes: AudioNode[]; until: number }> = [];
    for (const gen of this._retiring) {
      if (now < gen.until) {
        stillFading.push(gen);
        continue;
      }
      this._disconnect(gen.gain);
      for (const node of gen.nodes) this._disconnect(node);
    }
    this._retiring = stillFading;
  }
  private _createDamp(): BiquadFilterNode {
    const damp = this._ctx.createBiquadFilter();
    damp.type = "lowpass";
    damp.frequency.setValueAtTime(this._params.dampHz, this._ctx.currentTime);
    damp.Q.setValueAtTime(DAMP_Q, this._ctx.currentTime);
    return damp;
  }
  private _build(): void {
    const ctx = this._ctx;
    const now = ctx.currentTime;
    this._sweepRetired(now);
    const previous = this._genGain;
    const fadeSec = delayCrossfadeSeconds(this._params.timeSeconds);
    if (previous) {
      const gain = previous.gain;
      try {
        gain.cancelScheduledValues(now);
      } catch {
        /* minimal param double */
      }
      gain.setValueAtTime(Math.max(0, gain.value), now);
      gain.linearRampToValueAtTime(0, now + fadeSec);
      this._retiring.push({ gain: previous, nodes: this._nodes, until: now + fadeSec });
    }
    this._disconnect(this._pre);
    this._nodes = [];
    this._delays = [];
    this._damps = [];
    this._fbs = [];
    this._timeApplied = false;
    const genGain = ctx.createGain();
    genGain.gain.setValueAtTime(previous ? 0 : 1, now);
    if (previous) genGain.gain.linearRampToValueAtTime(1, now + fadeSec);
    genGain.connect(this._wetSum);
    if (this._params.pingPong && this._supportsChannelRouting) {
      const splitter = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      const sumL = ctx.createGain();
      const sumR = ctx.createGain();
      sumL.gain.setValueAtTime(1, ctx.currentTime);
      sumR.gain.setValueAtTime(1, ctx.currentTime);
      const delayL = ctx.createDelay(DELAY_TIME_MAX_SEC);
      const delayR = ctx.createDelay(DELAY_TIME_MAX_SEC);
      const dampL = this._createDamp();
      const dampR = this._createDamp();
      const fbL = ctx.createGain();
      const fbR = ctx.createGain();
      this._pre.connect(splitter);
      splitter.connect(sumL, 0);
      splitter.connect(sumR, 1);
      sumL.connect(delayL);
      sumR.connect(delayR);
      delayL.connect(dampL);
      dampL.connect(fbL);
      fbL.connect(sumR);
      delayR.connect(dampR);
      dampR.connect(fbR);
      fbR.connect(sumL);
      delayL.connect(merger, 0, 0);
      delayR.connect(merger, 0, 1);
      merger.connect(genGain);
      this._nodes.push(splitter, merger, sumL, sumR, delayL, delayR, dampL, dampR, fbL, fbR);
      this._delays = [delayL, delayR];
      this._damps = [dampL, dampR];
      this._fbs = [fbL, fbR];
      this._genGain = genGain;
      return;
    }
    const delay = ctx.createDelay(DELAY_TIME_MAX_SEC);
    const damp = this._createDamp();
    const fb = ctx.createGain();
    this._pre.connect(delay);
    delay.connect(damp);
    damp.connect(fb);
    fb.connect(delay);
    delay.connect(genGain);
    this._nodes.push(delay, damp, fb);
    this._delays = [delay];
    this._damps = [damp];
    this._fbs = [fb];
    this._genGain = genGain;
  }
  private _applyAll(now: number): void {
    const params = this._params;
    this._sweepRetired(now);
    for (const delay of this._delays) {
      if (!this._timeApplied) {
        delay.delayTime.setValueAtTime(params.timeSeconds, now);
      } else if (Math.abs(delay.delayTime.value - params.timeSeconds) > 1e-9) {
        delay.delayTime.setValueAtTime(delay.delayTime.value, now);
        delay.delayTime.linearRampToValueAtTime(params.timeSeconds, now + DELAY_TIME_RAMP_SEC);
      }
    }
    this._timeApplied = true;
    for (const damp of this._damps) {
      const param = damp.frequency;
      try {
        param.cancelScheduledValues(now);
      } catch {
        /* minimal param double */
      }
      param.setValueAtTime(Math.max(1, param.value), now);
      param.setTargetAtTime(params.dampHz, now, DELAY_PARAM_SMOOTH_SEC);
    }
    for (const fb of this._fbs) {
      const param = fb.gain;
      try {
        param.cancelScheduledValues(now);
      } catch {
        /* minimal param double */
      }
      param.setValueAtTime(Math.max(0, param.value), now);
      param.setTargetAtTime(params.feedback, now, DELAY_PARAM_SMOOTH_SEC);
    }
    this._applyReturn(now);
  }
  private _applyReturn(now: number): void {
    const target = this._params.enabled ? this._params.returnLevel : 0;
    const gain = this.output.gain;
    const current = gain.value;
    if (!this._returnApplied) {
      gain.setValueAtTime(target, now);
      this._returnApplied = true;
      return;
    }
    if (Math.abs(current - target) < 1e-6) return;
    try {
      gain.cancelScheduledValues(now);
    } catch {
      /* not supported on a minimal param double */
    }
    gain.setValueAtTime(current, now);
    gain.linearRampToValueAtTime(target, now + RETURN_RAMP_SEC);
  }
}
