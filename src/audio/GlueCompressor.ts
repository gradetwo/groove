export interface GlueCompressorOptions {
  thresholdDb?: number;
  kneeDb?: number;
  ratio?: number;
  attackSec?: number;
  holdMs?: number;
  releaseSec?: number;
  makeupDb?: number;
  sampleRate?: number;
}
export interface ResolvedGlueCompressorOptions {
  thresholdDb: number;
  kneeDb: number;
  ratio: number;
  attackSec: number;
  holdMs: number;
  releaseSec: number;
  makeupDb: number;
  sampleRate: number;
}
export const GLUE_COMP_MAKEUP_DB = 5.5;
export const GLUE_COMP_THRESHOLD_DB = -16;
export const GLUE_COMP_KNEE_DB = 8;
export const GLUE_COMP_RATIO = 2;
export const GLUE_COMP_ATTACK_SEC = 0.03;
export const GLUE_COMP_RELEASE_SEC = 0.22;
export const GLUE_COMP_HOLD_MS = 200;
export function resolveGlueCompressorOptions(
  options: GlueCompressorOptions = {}
): ResolvedGlueCompressorOptions {
  const finite = (value: number | undefined, fallback: number) =>
    Number.isFinite(value) ? (value as number) : fallback;
  const ratio = Math.max(1, finite(options.ratio, GLUE_COMP_RATIO));
  return {
    thresholdDb: finite(options.thresholdDb, GLUE_COMP_THRESHOLD_DB),
    kneeDb: Math.max(0, finite(options.kneeDb, GLUE_COMP_KNEE_DB)),
    ratio,
    attackSec: Math.max(0, finite(options.attackSec, GLUE_COMP_ATTACK_SEC)),
    holdMs: Math.max(0, finite(options.holdMs, GLUE_COMP_HOLD_MS)),
    releaseSec: Math.max(0, finite(options.releaseSec, GLUE_COMP_RELEASE_SEC)),
    makeupDb: finite(options.makeupDb, 0),
    sampleRate: Math.max(1, finite(options.sampleRate, 44100)),
  };
}
export function glueCompressorReductionDb(levelDb: number, options: ResolvedGlueCompressorOptions): number {
  const { thresholdDb, kneeDb, ratio } = options;
  const over = levelDb - thresholdDb;
  if (over <= -kneeDb / 2) return 0;
  const slope = 1 - 1 / ratio;
  if (over >= kneeDb / 2 || kneeDb === 0) return over * slope;
  const x = over + kneeDb / 2;
  return (slope * x * x) / (2 * kneeDb);
}
export class GlueCompressorKernel {
  readonly options: ResolvedGlueCompressorOptions;
  private readonly attackCoefficient: number;
  private readonly releaseCoefficient: number;
  private readonly holdSamples: number;
  private samplesProcessed = 0;
  private holdUntil = 0;
  private readonly makeupGain: number;
  private reductionDb = 0;
  constructor(options: GlueCompressorOptions = {}) {
    this.options = resolveGlueCompressorOptions(options);
    this.attackCoefficient =
      this.options.attackSec <= 0 ? 1 : 1 - Math.exp(-1 / (this.options.attackSec * this.options.sampleRate));
    this.releaseCoefficient =
      this.options.releaseSec <= 0 ? 1 : 1 - Math.exp(-1 / (this.options.releaseSec * this.options.sampleRate));
    this.holdSamples = Math.round((this.options.holdMs / 1000) * this.options.sampleRate);
    this.makeupGain = Math.pow(10, this.options.makeupDb / 20);
  }
  get gainReductionDb(): number {
    return this.reductionDb;
  }
  reset(): void {
    this.reductionDb = 0;
  }
  processSample(programme: number, detector: number | null): number {
    const observed = detector === null ? Math.abs(programme) : Math.abs(detector);
    const levelDb = 20 * Math.log10(observed > 1e-9 ? observed : 1e-9);
    const target = glueCompressorReductionDb(levelDb, this.options);
    if (target >= this.reductionDb) {
      this.reductionDb += (target - this.reductionDb) * this.attackCoefficient;
      this.holdUntil = this.samplesProcessed + this.holdSamples;
    } else if (this.samplesProcessed >= this.holdUntil) {
      this.reductionDb += (target - this.reductionDb) * this.releaseCoefficient;
    }
    this.samplesProcessed += 1;
    const gain = this.makeupGain * Math.pow(10, -this.reductionDb / 20);
    return programme * gain;
  }
  process(programme: Float32Array[], detector: Float32Array[] | null): Float32Array[] {
    const frames = programme[0]?.length ?? 0;
    for (let i = 0; i < frames; i += 1) {
      let observed = 0;
      for (const channel of detector ?? programme) {
        const value = Math.abs(channel[i] ?? 0);
        if (value > observed) observed = value;
      }
      const levelDb = 20 * Math.log10(observed > 1e-9 ? observed : 1e-9);
      const target = glueCompressorReductionDb(levelDb, this.options);
      if (target >= this.reductionDb) {
        this.reductionDb += (target - this.reductionDb) * this.attackCoefficient;
        this.holdUntil = this.samplesProcessed + this.holdSamples;
      } else if (this.samplesProcessed >= this.holdUntil) {
        this.reductionDb += (target - this.reductionDb) * this.releaseCoefficient;
      }
      this.samplesProcessed += 1;
      const gain = this.makeupGain * Math.pow(10, -this.reductionDb / 20);
      for (const channel of programme) channel[i] = (channel[i] ?? 0) * gain;
    }
    return programme;
  }
}
