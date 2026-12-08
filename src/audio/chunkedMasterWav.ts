import { WORKLETS_UNAVAILABLE_PROBLEM, encodeAudioBufferToWav, renderPatternChunkOffline, type ExportedWav, type RenderWavOptions } from "./WavExporter";
import { mergeRenderedChunks, planRenderSpans, renderChunksConcurrently, type MergeReport } from "./parallelRender";
import { beatsPerBar, STEPS_PER_BAR } from "../data/noteEvents";
import type { DrumPattern } from "../types/genre";
import type { MasterLimiterKind } from "./MasterLimiter";
export const DEFAULT_EXPORT_CHUNKS = 4;
export const DEFAULT_SEAM_CROSSFADE_SEC = 0.05;
export interface ChunkedWavOptions extends RenderWavOptions {
  chunks?: number;
  chunkBars?: number;
  crossfadeSec?: number;
  onSpanDone?: (done: number, total: number) => void;
}
export interface ChunkedWavResult extends ExportedWav { chunkReport: MergeReport; spanMs: number[]; }
export function framesPerBarFor(pattern: DrumPattern, sampleRate: number, bpm: number): number {
  const beats = beatsPerBar((pattern as { timeSignature?: string }).timeSignature);
  const resolvedBpm = Number.isFinite(bpm) && bpm > 0 ? bpm : 120;
  return Math.max(1, Math.round((60 / resolvedBpm) * beats * sampleRate));
}
export function barsOf(pattern: DrumPattern): number {
  const steps = Number((pattern as { totalSteps?: number }).totalSteps ?? 0);
  return Math.max(1, Math.round(steps / STEPS_PER_BAR));
}
export async function exportMasterWavChunked(
  pattern: DrumPattern,
  genreId = "groove",
  options: ChunkedWavOptions = {}
): Promise<ChunkedWavResult> {
  const sampleRate = options.sampleRate ?? 44100;
  const bpm = options.bpm ?? pattern.bpm ?? 120;
  const totalBars = barsOf(pattern);
  const chunks = options.chunkBars
    ? Math.max(1, Math.ceil(totalBars / Math.max(1, Math.floor(options.chunkBars))))
    : Math.max(1, Math.floor(options.chunks ?? DEFAULT_EXPORT_CHUNKS));
  const crossfadeFrames = Math.max(0, Math.round((options.crossfadeSec ?? DEFAULT_SEAM_CROSSFADE_SEC) * sampleRate));
  let limiterKind: MasterLimiterKind = "fallback";
  let gs1HostFailures = 0;
  let gs1PatchProblems: string[] = [];
  let workletsUnavailable = false;
  let spanIndex = 0;
  const spans = planRenderSpans({ totalBars, chunks, framesPerBar: framesPerBarFor(pattern, sampleRate, bpm) });
  const merged = await renderChunksConcurrently(
    spans,
    async (span) => {
      spanIndex += 1;
      const chunk = await renderPatternChunkOffline(pattern, {
        ...options,
        fromBar: span.fromBar,
        bars: span.toBar - span.fromBar,
        onLimiterKind: (kind) => {
          limiterKind = kind as MasterLimiterKind;
          options.onLimiterKind?.(kind);
        },
        onGs1HostFailures: (count) => {
          gs1HostFailures += count;
          options.onGs1HostFailures?.(count);
        },
        onGs1PatchProblems: (problems) => {
          gs1PatchProblems = [...new Set([...gs1PatchProblems, ...problems])];
          options.onGs1PatchProblems?.(problems);
        },
        onProblems: (problems) => {
          if (problems.includes(WORKLETS_UNAVAILABLE_PROBLEM)) workletsUnavailable = true;
          options.onProblems?.(problems);
        },
      });
      return { buffer: chunk.buffer, preRollFrames: chunk.preRollFrames, chunkEndFrame: chunk.chunkEndFrame };
    },
    {
      concurrency: chunks,
      crossfadeFrames,
      onSpanDone: (done, total) => options.onSpanDone?.(done, total),
    }
  );
  const mergedBuffer = merged.buffer as unknown as AudioBuffer;
  const wavArrayBuffer = encodeAudioBufferToWav(mergedBuffer);
  const blob = new Blob([wavArrayBuffer], { type: "audio/wav" });
  const sanitizedGenre = (genreId || "groove").replace(/[^a-z0-9_-]/gi, "_").toLowerCase();
  return {
    blob,
    filename: `${sanitizedGenre}_master_${bpm}bpm.wav`,
    durationSec: mergedBuffer.length / sampleRate,
    limiterKind,
    gs1HostFailures,
    gs1PatchProblems,
    workletsUnavailable,
    chunkReport: merged.report,
    spanMs: merged.spanMs,
  };
}
