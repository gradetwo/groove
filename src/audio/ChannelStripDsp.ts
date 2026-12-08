import {
  INSERT_COMP_MAX_ATTACK_SEC,
  INSERT_COMP_MAX_MAKEUP_DB,
  INSERT_COMP_MAX_RATIO,
  INSERT_COMP_MAX_RELEASE_SEC,
  INSERT_COMP_MAX_THRESHOLD_DB,
  INSERT_COMP_MIN_ATTACK_SEC,
  INSERT_COMP_MIN_MAKEUP_DB,
  INSERT_COMP_MIN_RATIO,
  INSERT_COMP_MIN_RELEASE_SEC,
  INSERT_COMP_MIN_THRESHOLD_DB,
  INSERT_DRIVE_MAX,
  INSERT_DRIVE_MIN,
  INSERT_DRIVE_MIX_MAX,
  INSERT_EQ_MAX_GAIN_DB,
  INSERT_EQ_MAX_HZ,
  INSERT_EQ_MAX_Q,
  INSERT_EQ_MIN_GAIN_DB,
  INSERT_EQ_MIN_HZ,
  INSERT_EQ_MIN_Q,
  INSERT_HPF_MAX_HZ,
  INSERT_HPF_MIN_HZ,
  bypassTrackInsert,
  isTrackInsertBypassed,
  type TrackEqBand,
  STEREO_WIDTH_MAX_DELAY_SEC,
  type TrackInsertParams,
} from "../data/trackInsert";
import { makeSaturationCurve } from "./EffectsRack";
import { StereoWidth } from "./StereoWidth";
import { asInsertCompressorReduction, createInsertCompressorNode, INSERT_COMP_KNEE_DB, sendInsertCompressorSettings } from "./InsertCompressor";
export { INSERT_COMP_KNEE_DB };
export const INSERT_HPF_Q = Math.SQRT1_2;
export const STEREO_WIDTH_MAX = 1;
export { STEREO_WIDTH_MAX_DELAY_SEC };
export const INSERT_DRIVE_CURVE_SAMPLES = 2048;
function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}
function finiteOr(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}
function boolOr(value: unknown, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  return Boolean(value);
}
function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = finiteOr(value, fallback);
  return Math.min(max, Math.max(min, n));
}
export class ChannelStrip {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly ctx: BaseAudioContext;
  private readonly hpf: BiquadFilterNode;
  private readonly lowShelf: BiquadFilterNode;
  private readonly peaking: BiquadFilterNode;
  private readonly highShelf: BiquadFilterNode;
  private readonly compressor: DynamicsCompressorNode | AudioWorkletNode;
  private readonly compressorIsWorklet: boolean;
  private workletReductionDb = 0;
  private readonly makeup: GainNode;
  private readonly driveIn: GainNode;
  private readonly shaper: WaveShaperNode;
  private readonly driveDry: GainNode;
  private readonly driveWet: GainNode;
  private widthStage: StereoWidth | null = null;
  private readonly internalNodes: readonly AudioNode[];
  private params: TrackInsertParams;
  private routingSignature = "";
  private disposed = false;
  constructor(ctx: BaseAudioContext, params?: Partial<TrackInsertParams>) {
    this.ctx = ctx;
    this.params = sanitizeParams(mergeParams(bypassTrackInsert(), params ?? {}), ctx.sampleRate);
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.input.gain.value = 1;
    this.output.gain.value = 1;
    this.hpf = ctx.createBiquadFilter();
    this.lowShelf = ctx.createBiquadFilter();
    this.peaking = ctx.createBiquadFilter();
    this.highShelf = ctx.createBiquadFilter();
    const workletCompressor = createInsertCompressorNode(ctx, this.params);
    this.compressorIsWorklet = workletCompressor !== null;
    this.compressor = workletCompressor ?? ctx.createDynamicsCompressor();
    if (workletCompressor) {
      workletCompressor.port.onmessage = (event: MessageEvent) => {
        const report = asInsertCompressorReduction(event?.data);
        if (report) this.workletReductionDb = Math.min(0, report.reductionDb);
      };
    }
    this.makeup = ctx.createGain();
    this.driveIn = ctx.createGain();
    this.shaper = ctx.createWaveShaper();
    this.driveDry = ctx.createGain();
    this.driveWet = ctx.createGain();
    this.driveIn.gain.value = 1;
    this.hpf.type = "highpass";
    this.lowShelf.type = "lowshelf";
    this.peaking.type = "peaking";
    this.highShelf.type = "highshelf";
    this.shaper.oversample = "2x";
    this.internalNodes = [this.hpf, this.lowShelf, this.peaking, this.highShelf, this.compressor, this.makeup, this.driveIn, this.shaper, this.driveDry, this.driveWet];
    this.applyParams();
  }
  compressorKind(): "node" | "worklet" {
    return this.compressorIsWorklet ? "worklet" : "node";
  }
  setParams(patch: Partial<TrackInsertParams>): void {
    if (this.disposed) return;
    this.params = sanitizeParams(mergeParams(this.params, patch), this.ctx.sampleRate);
    this.applyParams();
  }
  getCompressorReductionDb(): number {
    if (this.compressorIsWorklet) return this.params.compEnabled ? this.workletReductionDb : 0;
    const reduction = (this.compressor as DynamicsCompressorNode & { reduction?: number }).reduction;
    return typeof reduction === "number" && Number.isFinite(reduction) ? reduction : 0;
  }
  getParams(): TrackInsertParams {
    return { ...this.params, low: { ...this.params.low }, mid: { ...this.params.mid }, high: { ...this.params.high } };
  }
  isBypassed(): boolean {
    return isTrackInsertBypassed(this.params);
  }
  getGainReductionDb(): number {
    if (!this.params.compEnabled) return 0;
    return Math.max(0, -this.getCompressorReductionDb());
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.widthStage?.dispose();
    for (const node of [this.input, ...this.internalNodes, this.output]) {
      try {
        node.disconnect();
      } catch {
        /* already disconnected, or a double that does not implement disconnect */
      }
    }
  }
  private applyParams(): void {
    const p = this.params;
    const now = this.ctx.currentTime;
    this.writeParam(this.hpf.frequency, p.hpfHz, now);
    this.writeParam(this.hpf.Q, INSERT_HPF_Q, now);
    this.writeParam(this.lowShelf.frequency, p.low.hz, now);
    this.writeParam(this.lowShelf.gain, p.low.gainDb, now);
    this.writeParam(this.lowShelf.Q, p.low.q, now);
    this.writeParam(this.peaking.frequency, p.mid.hz, now);
    this.writeParam(this.peaking.gain, p.mid.gainDb, now);
    this.writeParam(this.peaking.Q, p.mid.q, now);
    this.writeParam(this.highShelf.frequency, p.high.hz, now);
    this.writeParam(this.highShelf.gain, p.high.gainDb, now);
    this.writeParam(this.highShelf.Q, p.high.q, now);
    this.writeCompressorParams(p, now);
    this.writeParam(this.makeup.gain, p.compEnabled ? dbToGain(p.compMakeupDb) : 1, now);
    this.writeParam(this.driveDry.gain, 1 - p.driveMix, now);
    this.writeParam(this.driveWet.gain, p.driveMix, now);
    if (p.driveEnabled) {
      const curve = makeSaturationCurve(p.driveAmount, INSERT_DRIVE_CURVE_SAMPLES);
      this.shaper.curve = curve as Float32Array<ArrayBuffer>;
    } else {
      this.shaper.curve = null;
    }
    const signature = routingSignature(p);
    if (signature !== this.routingSignature) {
      this.routingSignature = signature;
      this.rewire();
    }
  }
  private rewire(): void {
    if (this.disposed) return;
    this.input.disconnect();
    for (const node of this.internalNodes) {
      node.disconnect();
    }
    const p = this.params;
    let prev: AudioNode = this.input;
    const insert = (node: AudioNode): void => {
      prev.connect(node);
      prev = node;
    };
    if (p.hpfEnabled) insert(this.hpf);
    if (p.low.enabled) insert(this.lowShelf);
    if (p.mid.enabled) insert(this.peaking);
    if (p.high.enabled) insert(this.highShelf);
    if (p.compEnabled) {
      insert(this.compressor);
      insert(this.makeup);
    }
    const tail: AudioNode = this.output;
    if (p.driveEnabled) {
      prev.connect(this.driveIn);
      this.driveIn.connect(this.shaper);
      this.shaper.connect(this.driveWet);
      this.driveWet.connect(tail);
      this.driveIn.connect(this.driveDry);
      this.driveDry.connect(tail);
    } else {
      prev.connect(tail);
    }
    if ((p.width ?? 0) > 0) {
      const stage = (this.widthStage ??= new StereoWidth(this.ctx, p.width ?? 0));
      stage.setAmount(p.width ?? 0);
      tail.connect(stage.input);
      stage.output.connect(this.output);
      if (tail !== this.output) tail.disconnect(this.output);
    }
  }
  private writeCompressorParams(p: TrackInsertParams, now: number): void {
    if (this.compressorIsWorklet) {
      sendInsertCompressorSettings(this.compressor as AudioWorkletNode, p);
      return;
    }
    const node = this.compressor as DynamicsCompressorNode;
    this.writeParam(node.threshold, p.compThresholdDb, now);
    this.writeParam(node.ratio, p.compRatio, now);
    this.writeParam(node.attack, p.compAttackSec, now);
    this.writeParam(node.release, p.compReleaseSec, now);
    this.writeParam(node.knee, INSERT_COMP_KNEE_DB, now);
  }
  public scheduleInsertParam(name: string, value: number, time: number): void {
    if (this.disposed || !Number.isFinite(value)) return;
    const p = this.params;
    const stage =
      name.startsWith("low") ? "low" : name.startsWith("mid") ? "mid" : name.startsWith("high") ? "high" : null;
    if (stage !== null && !p[stage].enabled) {
      this.setParams({ [stage]: { ...p[stage], enabled: true } } as Partial<TrackInsertParams>);
      return;
    }
    const bound = (param: AudioParam | null, min: number, max: number): void => {
      if (param) this.writeParam(param, Math.max(min, Math.min(max, value)), time);
    };
    switch (name) {
      case "low.hz": return bound(this.lowShelf.frequency, INSERT_EQ_MIN_HZ, INSERT_EQ_MAX_HZ);
      case "low.gainDb": return bound(this.lowShelf.gain, INSERT_EQ_MIN_GAIN_DB, INSERT_EQ_MAX_GAIN_DB);
      case "low.q": return bound(this.lowShelf.Q, INSERT_EQ_MIN_Q, INSERT_EQ_MAX_Q);
      case "mid.hz": return bound(this.peaking.frequency, INSERT_EQ_MIN_HZ, INSERT_EQ_MAX_HZ);
      case "mid.gainDb": return bound(this.peaking.gain, INSERT_EQ_MIN_GAIN_DB, INSERT_EQ_MAX_GAIN_DB);
      case "mid.q": return bound(this.peaking.Q, INSERT_EQ_MIN_Q, INSERT_EQ_MAX_Q);
      case "high.hz": return bound(this.highShelf.frequency, INSERT_EQ_MIN_HZ, INSERT_EQ_MAX_HZ);
      case "high.gainDb": return bound(this.highShelf.gain, INSERT_EQ_MIN_GAIN_DB, INSERT_EQ_MAX_GAIN_DB);
      case "high.q": return bound(this.highShelf.Q, INSERT_EQ_MIN_Q, INSERT_EQ_MAX_Q);
      default:
        return;
    }
  }
  private writeParam(param: AudioParam, value: number, now: number): void {
    if (!Number.isFinite(value)) return;
    try {
      param.setValueAtTime(value, now);
    } catch {
      param.value = value;
    }
  }
}
function routingSignature(p: TrackInsertParams): string {
  return [(p.width ?? 0) > 0 ? 1 : 0, p.hpfEnabled ? 1 : 0, p.low.enabled ? 1 : 0, p.mid.enabled ? 1 : 0, p.high.enabled ? 1 : 0, p.compEnabled ? 1 : 0, p.driveEnabled ? 1 : 0].join("");
}
function mergeBand(current: TrackEqBand, patch: TrackEqBand | undefined): TrackEqBand {
  if (!patch) return { ...current };
  const p = patch as Partial<TrackEqBand>;
  return { enabled: boolOr(p.enabled, current.enabled), hz: finiteOr(p.hz, current.hz), gainDb: finiteOr(p.gainDb, current.gainDb), q: finiteOr(p.q, current.q) };
}
function mergeParams(current: TrackInsertParams, patch: Partial<TrackInsertParams>): TrackInsertParams {
  const p = patch as Partial<Record<keyof TrackInsertParams, unknown>>;
  const cur = current as unknown as Record<string, unknown>;
  const pick = (key: string, fallback: unknown): unknown =>
    p[key as keyof TrackInsertParams] === undefined ? fallback : p[key as keyof TrackInsertParams];
  return {
    hpfEnabled: boolOr(pick("hpfEnabled", cur.hpfEnabled), current.hpfEnabled),
    hpfHz: finiteOr(pick("hpfHz", cur.hpfHz), current.hpfHz),
    low: mergeBand(current.low, patch.low),
    mid: mergeBand(current.mid, patch.mid),
    high: mergeBand(current.high, patch.high),
    compEnabled: boolOr(pick("compEnabled", cur.compEnabled), current.compEnabled),
    compThresholdDb: finiteOr(pick("compThresholdDb", cur.compThresholdDb), current.compThresholdDb),
    compRatio: finiteOr(pick("compRatio", cur.compRatio), current.compRatio),
    compAttackSec: finiteOr(pick("compAttackSec", cur.compAttackSec), current.compAttackSec),
    compReleaseSec: finiteOr(pick("compReleaseSec", cur.compReleaseSec), current.compReleaseSec),
    compMakeupDb: finiteOr(pick("compMakeupDb", cur.compMakeupDb), current.compMakeupDb),
    driveEnabled: boolOr(pick("driveEnabled", cur.driveEnabled), current.driveEnabled),
    driveAmount: finiteOr(pick("driveAmount", cur.driveAmount), current.driveAmount),
    driveMix: finiteOr(pick("driveMix", cur.driveMix), current.driveMix),
    width: p.width === undefined ? (cur.width as number | undefined) : finiteOr(p.width, 0),
  };
}
function sanitizeParams(raw: TrackInsertParams, sampleRate: number): TrackInsertParams {
  const neutral = bypassTrackInsert();
  const eqMaxHz = Math.min(INSERT_EQ_MAX_HZ, Math.max(INSERT_EQ_MIN_HZ, sampleRate * 0.49));
  const hpfMaxHz = Math.min(INSERT_HPF_MAX_HZ, Math.max(INSERT_HPF_MIN_HZ, sampleRate * 0.49));
  const clampBand = (band: TrackEqBand | undefined, fallback: TrackEqBand): TrackEqBand => ({
    enabled: boolOr(band?.enabled, fallback.enabled),
    hz: clamp(band?.hz, INSERT_EQ_MIN_HZ, eqMaxHz, fallback.hz),
    gainDb: clamp(band?.gainDb, INSERT_EQ_MIN_GAIN_DB, INSERT_EQ_MAX_GAIN_DB, fallback.gainDb),
    q: clamp(band?.q, INSERT_EQ_MIN_Q, INSERT_EQ_MAX_Q, fallback.q),
  });
  return {
    hpfEnabled: boolOr(raw?.hpfEnabled, neutral.hpfEnabled),
    hpfHz: clamp(raw?.hpfHz, INSERT_HPF_MIN_HZ, hpfMaxHz, neutral.hpfHz),
    low: clampBand(raw?.low, neutral.low),
    mid: clampBand(raw?.mid, neutral.mid),
    high: clampBand(raw?.high, neutral.high),
    compEnabled: boolOr(raw?.compEnabled, neutral.compEnabled),
    compThresholdDb: clamp(raw?.compThresholdDb, INSERT_COMP_MIN_THRESHOLD_DB, INSERT_COMP_MAX_THRESHOLD_DB, neutral.compThresholdDb),
    compRatio: clamp(raw?.compRatio, INSERT_COMP_MIN_RATIO, INSERT_COMP_MAX_RATIO, neutral.compRatio),
    compAttackSec: clamp(raw?.compAttackSec, INSERT_COMP_MIN_ATTACK_SEC, INSERT_COMP_MAX_ATTACK_SEC, neutral.compAttackSec),
    compReleaseSec: clamp(raw?.compReleaseSec, INSERT_COMP_MIN_RELEASE_SEC, INSERT_COMP_MAX_RELEASE_SEC, neutral.compReleaseSec),
    compMakeupDb: clamp(raw?.compMakeupDb, INSERT_COMP_MIN_MAKEUP_DB, INSERT_COMP_MAX_MAKEUP_DB, neutral.compMakeupDb),
    driveEnabled: boolOr(raw?.driveEnabled, neutral.driveEnabled),
    driveAmount: clamp(raw?.driveAmount, INSERT_DRIVE_MIN, INSERT_DRIVE_MAX, neutral.driveAmount),
    driveMix: clamp(raw?.driveMix, 0, INSERT_DRIVE_MIX_MAX, neutral.driveMix),
    width: clamp(raw?.width ?? 0, 0, STEREO_WIDTH_MAX, 0),
  };
}
