import { GLUE_COMPRESSOR_PROCESSOR_NAME, GLUE_COMPRESSOR_WORKLET_URL, audioWorkletAvailable } from "./GlueCompressorFactory";
import type { TrackInsertParams } from "../data/trackInsert";
export const INSERT_COMP_KNEE_DB = 6;
export interface InsertCompressorSettings {
  thresholdDb: number;
  kneeDb: number;
  ratio: number;
  attackSec: number;
  releaseSec: number;
  makeupDb: number;
  holdMs: number;
  sampleRate: number;
  reportReduction: boolean;
}
export function insertCompressorSettings(
  params: TrackInsertParams,
  sampleRate: number,
  reportReduction: boolean
): InsertCompressorSettings {
  return {
    thresholdDb: params.compThresholdDb,
    kneeDb: INSERT_COMP_KNEE_DB,
    ratio: params.compRatio,
    attackSec: params.compAttackSec,
    releaseSec: params.compReleaseSec,
    makeupDb: 0,
    holdMs: 0,
    sampleRate,
    reportReduction,
  };
}
interface InsertCompressorLoad { promise: Promise<boolean>; loaded: boolean; }
const reportedFallbacks = new Set<string>();
function firstTimeSaying(reason: string): boolean {
  if (reportedFallbacks.has(reason)) return false;
  reportedFallbacks.add(reason);
  return true;
}
const loads = new WeakMap<BaseAudioContext, InsertCompressorLoad>();
export function ensureInsertCompressorWorklet(ctx: BaseAudioContext): Promise<boolean> {
  if (!audioWorkletAvailable(ctx)) return Promise.resolve(false);
  const existing = loads.get(ctx);
  if (existing) return existing.promise;
  const record: InsertCompressorLoad = { promise: Promise.resolve(false), loaded: false };
  record.promise = ctx.audioWorklet.addModule(GLUE_COMPRESSOR_WORKLET_URL).then(
    () => {
      record.loaded = true;
      return true;
    },
    (error: unknown) => {
      const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      if (firstTimeSaying(`worklet did not load: ${reason}`)) {
        console.warn(
          "[InsertCompressor] the channel strip keeps the host compressor: the worklet module did not load:",
          reason,
          "— said once per distinct reason; every later context with the same failure stays quiet"
        );
      }
      return false;
    }
  );
  loads.set(ctx, record);
  return record.promise;
}
export function insertCompressorWorkletReady(ctx: BaseAudioContext): boolean {
  return loads.get(ctx)?.loaded === true;
}
export function createInsertCompressorNode(
  ctx: BaseAudioContext,
  params: TrackInsertParams
): AudioWorkletNode | null {
  if (!insertCompressorWorkletReady(ctx)) return null;
  try {
    return new AudioWorkletNode(ctx, GLUE_COMPRESSOR_PROCESSOR_NAME, { numberOfInputs: 1, numberOfOutputs: 1, processorOptions: insertCompressorSettings(params, ctx.sampleRate, true) });
  } catch (error) {
    console.warn(
      "[InsertCompressor] the channel strip keeps the host compressor: the worklet node could not be built:",
      error instanceof Error ? `${error.name}: ${error.message}` : String(error)
    );
    return null;
  }
}
export function sendInsertCompressorSettings(node: AudioWorkletNode, params: TrackInsertParams): void {
  const settings = insertCompressorSettings(params, node.context.sampleRate, true);
  try {
    node.port.postMessage(settings);
  } catch (error) {
    console.warn(
      "[InsertCompressor] a strip's compressor parameters could not be sent; the processor keeps its previous settings:",
      error instanceof Error ? `${error.name}: ${error.message}` : String(error)
    );
  }
}
export interface InsertCompressorReductionMessage { type: "reduction"; reductionDb: number; }
export function asInsertCompressorReduction(data: unknown): InsertCompressorReductionMessage | null {
  if (!data || typeof data !== "object") return null;
  const message = data as Partial<InsertCompressorReductionMessage>;
  if (message.type !== "reduction") return null;
  if (typeof message.reductionDb !== "number" || !Number.isFinite(message.reductionDb)) return null;
  return { type: "reduction", reductionDb: message.reductionDb };
}
