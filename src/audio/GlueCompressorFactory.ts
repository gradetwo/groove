import { GLUE_COMP_ATTACK_SEC, GLUE_COMP_KNEE_DB, GLUE_COMP_MAKEUP_DB, GLUE_COMP_RATIO, GLUE_COMP_RELEASE_SEC, GLUE_COMP_THRESHOLD_DB } from "./GlueCompressor";
export type BusCompressorKind = "node" | "worklet";
export const GLUE_COMPRESSOR_WORKLET_URL = "/glueCompressorWorklet.js";
export const GLUE_COMPRESSOR_PROCESSOR_NAME = "groove-glue-compressor-processor";
export interface BusCompressorOptions {
  thresholdDb?: number;
  kneeDb?: number;
  ratio?: number;
  releaseSec?: number;
  detector?: AudioNode | null;
  makeupDb?: number;
}
export interface BusCompressorHandle {
  input: AudioNode;
  output: AudioNode;
  kind: () => BusCompressorKind;
  ready: Promise<BusCompressorKind>;
  dispose: () => void;
}
export const audioWorkletAvailable = (ctx: BaseAudioContext): boolean =>
  typeof (ctx as BaseAudioContext & { audioWorklet?: AudioWorklet }).audioWorklet?.addModule === "function" &&
  typeof (globalThis as { AudioWorkletNode?: unknown }).AudioWorkletNode === "function";
export function createBusCompressor(
  ctx: BaseAudioContext,
  options: BusCompressorOptions = {}
): BusCompressorHandle {
  const finite = (value: number | undefined, fallback: number) =>
    Number.isFinite(value) ? (value as number) : fallback;
  const settings = {
    thresholdDb: finite(options.thresholdDb, GLUE_COMP_THRESHOLD_DB),
    kneeDb: Math.max(0, finite(options.kneeDb, GLUE_COMP_KNEE_DB)),
    ratio: Math.max(1, finite(options.ratio, GLUE_COMP_RATIO)),
    releaseSec: Math.max(0.01, finite(options.releaseSec, GLUE_COMP_RELEASE_SEC)),
    makeupDb: finite(options.makeupDb, GLUE_COMP_MAKEUP_DB),
  };
  const wrappersNeeded = audioWorkletAvailable(ctx);
  const input = wrappersNeeded ? ctx.createGain() : null;
  const output = wrappersNeeded ? ctx.createGain() : null;
  if (input) input.gain.value = 1;
  if (output) output.gain.value = 1;
  const node = ctx.createDynamicsCompressor();
  node.threshold.value = settings.thresholdDb;
  node.knee.value = settings.kneeDb;
  node.ratio.value = settings.ratio;
  node.attack.value = GLUE_COMP_ATTACK_SEC;
  node.release.value = settings.releaseSec;
  if (input && output) {
    input.connect(node);
    node.connect(output);
  }
  const detector = options.detector ?? null;
  let kind: BusCompressorKind = "node";
  let disposed = false;
  let workletNode: AudioWorkletNode | null = null;
  const ready: Promise<BusCompressorKind> =
    wrappersNeeded
      ? (async () => {
          try {
            const worklet = (ctx as BaseAudioContext & { audioWorklet: AudioWorklet }).audioWorklet;
            await worklet.addModule(GLUE_COMPRESSOR_WORKLET_URL);
            if (disposed) {
              console.warn("[GlueCompressor] the handle was disposed before the worklet module loaded, so the bus keeps the node compressor");
              return kind;
            }
            const created = new AudioWorkletNode(ctx, GLUE_COMPRESSOR_PROCESSOR_NAME, {
              numberOfInputs: 2,
              numberOfOutputs: 1,
              outputChannelCount: [2],
              channelCount: 2,
              channelCountMode: "explicit",
              channelInterpretation: "speakers",
              processorOptions: {
                thresholdDb: settings.thresholdDb,
                kneeDb: settings.kneeDb,
                ratio: settings.ratio,
                attackSec: GLUE_COMP_ATTACK_SEC,
                releaseSec: settings.releaseSec,
                makeupDb: settings.makeupDb,
                sampleRate: ctx.sampleRate,
              },
            });
            if (detector) detector.connect(created, 0, 1);
            input!.disconnect(node);
            node.disconnect(output!);
            input!.connect(created);
            created.connect(output!);
            workletNode = created;
            kind = "worklet";
          } catch (error) {
            console.warn(
              "[GlueCompressor] the worklet could not be installed, so the bus keeps the node compressor:",
              error instanceof Error ? `${error.name}: ${error.message}` : String(error)
            );
            kind = "node";
          }
          return kind;
        })()
      : Promise.resolve<BusCompressorKind>("node");
  return {
    input: input ?? node,
    output: output ?? node,
    kind: () => kind,
    ready,
    dispose: () => {
      disposed = true;
      try {
        input?.disconnect();
        node.disconnect();
        workletNode?.disconnect();
        output?.disconnect();
      } catch {
        /* already detached */
      }
    },
  };
}
