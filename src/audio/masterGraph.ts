import { createBusCompressor, type BusCompressorHandle, type BusCompressorKind } from "./GlueCompressorFactory";
import { EffectsRack, DEFAULT_FX_STATE, type EffectsRackState } from "./EffectsRack";
import { ReverbBus, DEFAULT_REVERB_PARAMS, type ReverbParams } from "./ReverbBus";
import { DelayBus, DEFAULT_DELAY_PARAMS, type DelayParams } from "./DelayBus";
import { MASTER_LIMITER_INTERNAL_CEILING_DB, createMasterLimiter, type MasterLimiterHandle, type MasterLimiterKind } from "./MasterLimiter";
export const DRUM_PARALLEL_BLEND = 0.22;
export interface MasterGraphOptions {
  analysers?: boolean;
  loudnessTrimDb?: number;
  masterMakeupDb?: number;
  masterBusCompEnabled?: boolean;
  masterBusCompReleaseSec?: number;
  masterBusCompThresholdDb?: number;
  masterBusCompKneeDb?: number;
  masterBusCompRatio?: number;
  busCompDetector?: AudioNode | "internal";
  limiterDetector?: AudioNode | "internal";
  busCompMakeupDb?: number;
  limiterCeilingDb?: number;
  limiterReleaseFastMs?: number;
  limiterReleaseSlowMs?: number;
  reverb?: Partial<ReverbParams>;
  bypassFxRack?: boolean;
  delay?: Partial<DelayParams>;
  fx?: Partial<EffectsRackState>;
}
export interface MasterGraph {
  readonly input: GainNode;
  readonly masterGain: GainNode;
  readonly loudnessTrimGain: GainNode;
  readonly fxRack: EffectsRack;
  readonly drumBusInput: GainNode;
  readonly musicBusInput: GainNode;
  glueReductionDb(): { drum: number; music: number };
  readonly reverb: ReverbBus;
  readonly delay: DelayBus;
  readonly limiter: MasterLimiterHandle;
  readonly busComp: BusCompressorHandle;
  readonly output: AudioNode;
  readonly analyser: AnalyserNode | null;
  readonly masterAnalyser: AnalyserNode | null;
  readonly analyserL: AnalyserNode | null;
  readonly analyserR: AnalyserNode | null;
  setLoudnessTrimDb(db: number): void;
  getLoudnessTrimDb(): number;
  limiterKind(): MasterLimiterKind;
  busCompressorKind(): BusCompressorKind;
  busCompressorReady(): Promise<BusCompressorKind>;
  duckDetectorInput: AudioNode | null;
  limiterLatencySeconds(): number;
  dispose(): void;
}
export const MASTER_FADER_DEFAULT = 0.8;
export const MASTER_DC_BLOCK_HZ = 20;
export const MASTER_MAKEUP_DB = 5;
export const MASTER_BUS_COMP_THRESHOLD_DB = -16;
export const MASTER_BUS_COMP_KNEE_DB = 8;
export const MASTER_BUS_COMP_RATIO = 2;
export const MASTER_BUS_COMP_ATTACK_SEC = 0.03;
export const MASTER_BUS_COMP_RELEASE_SEC = 0.22;
export const MASTER_MAKEUP_MIN_DB = -12;
export const MASTER_MAKEUP_MAX_DB = 12;
function clampMakeup(db: number): number {
  if (!Number.isFinite(db)) return 0;
  return Math.min(MASTER_MAKEUP_MAX_DB, Math.max(MASTER_MAKEUP_MIN_DB, db));
}
export const MASTER_TRIM_MIN_DB = -12;
export const MASTER_TRIM_MAX_DB = 12;
export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}
export function buildMasterGraph(
  ctx: BaseAudioContext,
  options: MasterGraphOptions = {}
): MasterGraph {
  const masterGain = ctx.createGain();
  masterGain.gain.setValueAtTime(MASTER_FADER_DEFAULT, ctx.currentTime);
  const loudnessTrimGain = ctx.createGain();
  let appliedTrimDb = clampTrim(options.loudnessTrimDb ?? 0);
  loudnessTrimGain.gain.setValueAtTime(dbToGain(appliedTrimDb), ctx.currentTime);
  const masterMakeupGain = ctx.createGain();
  const appliedMakeupDb = clampMakeup(options.masterMakeupDb ?? MASTER_MAKEUP_DB);
  masterMakeupGain.gain.setValueAtTime(dbToGain(appliedMakeupDb), ctx.currentTime);
  const busCompEnabled = options.masterBusCompEnabled !== false;
  const wantsInternalDetector =
    options.busCompDetector === "internal" || options.limiterDetector === "internal";
  const detectorBus: AudioNode | null = wantsInternalDetector
    ? (() => {
        const bus = ctx.createGain();
        bus.gain.value = 1;
        return bus as AudioNode;
      })()
    : typeof options.busCompDetector === "object"
      ? (options.busCompDetector ?? null)
      : typeof options.limiterDetector === "object"
        ? (options.limiterDetector ?? null)
        : null;
  const busComp: BusCompressorHandle = createBusCompressor(ctx, {
    thresholdDb: options.masterBusCompThresholdDb,
    kneeDb: options.masterBusCompKneeDb,
    ratio: options.masterBusCompRatio,
    releaseSec: options.masterBusCompReleaseSec,
    detector: detectorBus,
    makeupDb: options.busCompMakeupDb,
  });
  const masterBusComp = busComp.input;
  const reverb = new ReverbBus(ctx, options.reverb ?? DEFAULT_REVERB_PARAMS);
  const delay = new DelayBus(ctx, options.delay ?? DEFAULT_DELAY_PARAMS);
  const limiter = createMasterLimiter(ctx, {
    ceilingDb: options.limiterCeilingDb ?? MASTER_LIMITER_INTERNAL_CEILING_DB,
    detector: null,
    releaseFastMs: options.limiterReleaseFastMs,
    releaseSlowMs: options.limiterReleaseSlowMs,
  });
  const drumBusInput = ctx.createGain();
  const drumGlue = ctx.createDynamicsCompressor();
  drumGlue.threshold.value = -18;
  drumGlue.knee.value = 6;
  drumGlue.ratio.value = 3;
  drumGlue.attack.value = 0.012;
  drumGlue.release.value = 0.15;
  drumBusInput.connect(drumGlue);
  const drumParallel = ctx.createDynamicsCompressor();
  drumParallel.threshold.value = -34;
  drumParallel.knee.value = 2;
  drumParallel.ratio.value = 8;
  drumParallel.attack.value = 0.004;
  drumParallel.release.value = 0.12;
  const drumParallelGain = ctx.createGain();
  drumParallelGain.gain.value = DRUM_PARALLEL_BLEND;
  drumBusInput.connect(drumParallel);
  drumParallel.connect(drumParallelGain);
  const musicBusInput = ctx.createGain();
  const musicGlue = ctx.createDynamicsCompressor();
  musicGlue.threshold.value = -20;
  musicGlue.knee.value = 8;
  musicGlue.ratio.value = 2;
  musicGlue.attack.value = 0.03;
  musicGlue.release.value = 0.25;
  musicBusInput.connect(musicGlue);
  const fxRack = new EffectsRack(ctx, { ...DEFAULT_FX_STATE, ...(options.fx ?? {}) });
  let analyser: AnalyserNode | null = null;
  let masterAnalyser: AnalyserNode | null = null;
  let analyserL: AnalyserNode | null = null;
  let analyserR: AnalyserNode | null = null;
  let channelSplitter: ChannelSplitterNode | null = null;
  if (options.analysers) {
    analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.75;
    masterAnalyser = ctx.createAnalyser();
    masterAnalyser.fftSize = 2048;
    masterAnalyser.smoothingTimeConstant = 0.8;
    if (typeof ctx.createChannelSplitter === "function") {
      try {
        channelSplitter = ctx.createChannelSplitter(2);
        analyserL = ctx.createAnalyser();
        analyserL.fftSize = 1024;
        analyserR = ctx.createAnalyser();
        analyserR.fftSize = 1024;
      } catch {
        channelSplitter = null;
        analyserL = null;
        analyserR = null;
      }
    }
  }
  const dcBlocker = ctx.createBiquadFilter();
  dcBlocker.type = "highpass";
  dcBlocker.frequency.setValueAtTime(MASTER_DC_BLOCK_HZ, ctx.currentTime);
  dcBlocker.Q.setValueAtTime(0.707, ctx.currentTime);
  drumGlue.connect(masterGain);
  drumParallelGain.connect(masterGain);
  musicGlue.connect(masterGain);
  masterGain.connect(dcBlocker);
  if (options.bypassFxRack) {
    dcBlocker.connect(loudnessTrimGain);
  } else {
    dcBlocker.connect(fxRack.inputNode);
    fxRack.outputNode.connect(loudnessTrimGain);
  }
  loudnessTrimGain.connect(masterMakeupGain);
  if (busCompEnabled) {
    masterMakeupGain.connect(masterBusComp);
    busComp.output.connect(limiter.input);
  } else {
    masterMakeupGain.connect(limiter.input);
  }
  limiter.output.connect(analyser ?? ctx.destination);
  if (analyser) {
    analyser.connect(ctx.destination);
    if (masterAnalyser) limiter.output.connect(masterAnalyser);
    if (channelSplitter && analyserL && analyserR) {
      limiter.output.connect(channelSplitter);
      channelSplitter.connect(analyserL, 0);
      channelSplitter.connect(analyserR, 1);
    }
  }
  reverb.output.connect(masterGain);
  delay.output.connect(masterGain);
  return {
    input: masterGain,
    drumBusInput,
    musicBusInput,
    glueReductionDb: () => ({ drum: drumGlue.reduction ?? 0, music: musicGlue.reduction ?? 0 }),
    masterGain,
    loudnessTrimGain,
    fxRack,
    reverb,
    delay,
    limiter,
    output: analyser ?? ctx.destination,
    analyser,
    masterAnalyser,
    analyserL,
    analyserR,
    setLoudnessTrimDb(db: number) {
      appliedTrimDb = clampTrim(db);
      const target = dbToGain(appliedTrimDb);
      const now = ctx.currentTime;
      try {
        if (typeof loudnessTrimGain.gain.cancelScheduledValues === "function") {
          loudnessTrimGain.gain.cancelScheduledValues(now);
        }
        if (typeof loudnessTrimGain.gain.setTargetAtTime === "function") {
          loudnessTrimGain.gain.setTargetAtTime(target, now, 0.005);
        } else {
          loudnessTrimGain.gain.setValueAtTime(target, now);
        }
      } catch {
        loudnessTrimGain.gain.value = target;
      }
    },
    getLoudnessTrimDb() {
      return appliedTrimDb;
    },
    busCompressorKind: () => busComp.kind(),
    busCompressorReady: () => busComp.ready,
    busComp,
    duckDetectorInput: detectorBus,
    limiterKind() {
      return limiter.kind;
    },
    limiterLatencySeconds() {
      return limiter.latencySeconds;
    },
    dispose() {
      try {
        reverb.dispose();
        delay.dispose();
        fxRack.destroy();
        limiter.dispose();
      } catch {
        /* teardown must never throw */
      }
      for (const node of [masterGain, loudnessTrimGain, analyser, masterAnalyser, analyserL, analyserR, channelSplitter, drumBusInput, drumGlue, drumParallel, drumParallelGain, musicBusInput, musicGlue]) {
        try {
          node?.disconnect();
        } catch {
          /* already disconnected */
        }
      }
    },
  };
}
function clampTrim(db: number): number {
  if (!Number.isFinite(db)) return 0;
  return Math.max(MASTER_TRIM_MIN_DB, Math.min(MASTER_TRIM_MAX_DB, db));
}
