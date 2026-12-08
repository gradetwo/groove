import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { SequencerPattern } from "../../src/types/genre";
import type { AudioLaneCatalogueRead, RenderOptions } from "./worker";
import type { HeadlessRenderContext } from "./headless";
import { mergeRenderedChunks, planRenderSpans, type MergeableChunk, type MergeReport } from "../../src/audio/parallelRender";
import { beatsPerBar, STEPS_PER_BAR } from "../../src/data/noteEvents";
import type { OfflineAudioLaneReport } from "../../src/audio/offlineAudioLanes";
import type { SpanJob, SpanSidecar } from "./spanRunner";
export const SPAN_PRE_ROLL_SEC = 2;
export interface SpanRenderOutcome {
  buffer: AudioBuffer;
  spanPlan: Array<{ fromBar: number; toBar: number; atFrame: number; last: boolean; preRollFrames: number; chunkEndFrame: number }>;
  spanScratchDir: string;
  report: MergeReport;
  spanMs: number[];
  audioLanes: OfflineAudioLaneReport;
  limiterKind: string;
  gs1PatchProblems: string[];
  problems: string[];
}
export const DEFAULT_CHUNKS_MIN_BARS = 16;
export const DEFAULT_CHUNKS_MAX_BARS = 64;
export const DEFAULT_CHUNKS_MAX = 8;
export function defaultChunksFor(bars: number, cores: number): number {
  const usable = Math.max(1, Math.floor(cores));
  if (usable <= 2 || bars < DEFAULT_CHUNKS_MIN_BARS) return 1;
  const wanted = bars >= DEFAULT_CHUNKS_MAX_BARS ? DEFAULT_CHUNKS_MAX : 4;
  return Math.max(1, Math.min(wanted, usable));
}
const barsOf = (pattern: SequencerPattern, options: RenderOptions): number => {
  const steps = Number((pattern as { totalSteps?: number }).totalSteps ?? 0);
  const stated = Number(options.bars ?? 0);
  if (stated > 1) return stated;
  return Math.max(1, Math.round(steps / STEPS_PER_BAR));
};
export async function renderPatternInSpans(
  pattern: SequencerPattern,
  options: RenderOptions & { chunks?: number; preRollSec?: number; onSpanDone?: (done: number, total: number) => void; },
  catalogueRead: AudioLaneCatalogueRead,
  context: HeadlessRenderContext
): Promise<SpanRenderOutcome> {
  const bundle = process.env.GROOVE_SPAN_BUNDLE ?? process.argv[1];
  if (!bundle) throw new Error("the renderer cannot find its own bundle path, so it cannot start a span process");
  const sampleRate = options.sampleRate ?? 44100;
  const bpm = pattern.bpm ?? 120;
  const beats = beatsPerBar((pattern as { timeSignature?: string }).timeSignature);
  const framesPerBar = Math.max(1, Math.round((60 / bpm) * beats * sampleRate));
  const totalBars = barsOf(pattern, options);
  const cores = os.cpus().length;
  const wanted = Math.max(1, Math.floor(options.chunks ?? defaultChunksFor(totalBars, cores)));
  const preRollSec = options.preRollSec ?? SPAN_PRE_ROLL_SEC;
  const preRollFrames = Math.max(0, Math.round(preRollSec * sampleRate));
  const spans = planRenderSpans({ totalBars, chunks: wanted, framesPerBar });
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), "groove-spans-"));
  const { chunks: _parentChunks, progress: _parentProgress, ...parentOptions } = options;
  const run = async (index: number, span: { fromBar: number; toBar: number }): Promise<{ result: MergeableChunk; sidecar: SpanSidecar; ms: number }> => {
    const outStem = path.join(scratch, `span-${index}`);
    const job: SpanJob = {
      pattern,
      options: { ...parentOptions, headless: true, windowBars: span.toBar - span.fromBar },
      catalogueRead,
      context,
      fromBar: span.fromBar,
      bars: span.toBar - span.fromBar,
      preRollSec,
      outStem,
    };
    const jobPath = `${outStem}.job.json`;
    await fs.writeFile(jobPath, JSON.stringify(job));
    const started = Date.now();
    await new Promise<void>((resolve, reject) => {
      const child = spawn(process.execPath, [bundle], { env: { ...process.env, GROOVE_SPAN_JOB: jobPath }, stdio: ["ignore", "pipe", "pipe"] });
      child.stdout.resume();
      let stderr = "";
      child.stderr.on("data", (chunk) => {
        if (stderr.length < 16_000) stderr += chunk.toString();
      });
      child.on("error", reject);
      child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`span ${index} (bars ${span.fromBar}-${span.toBar}) exited ${code}: ${stderr.trim().slice(0, 400)}`))));
    });
    const ms = Date.now() - started;
    const sidecar = JSON.parse(await fs.readFile(`${outStem}.json`, "utf8")) as SpanSidecar;
    const raw = await fs.readFile(`${outStem}.f32`);
    const perChannel = new Float32Array(sidecar.frames);
    const channels: Float32Array[] = [];
    for (let channel = 0; channel < sidecar.channels; channel += 1) {
      const view = new Float32Array(raw.buffer, raw.byteOffset + channel * perChannel.byteLength, sidecar.frames);
      channels.push(view);
    }
    return {
      ms,
      sidecar,
      result: {
        buffer: {
          numberOfChannels: sidecar.channels,
          length: sidecar.frames,
          sampleRate: sidecar.sampleRate,
          duration: sidecar.frames / sidecar.sampleRate,
          getChannelData: (c: number) => channels[c]!,
        },
        atFrame: span.fromBar * framesPerBar,
        preRollFrames: sidecar.preRollFrames,
        chunkEndFrame: sidecar.chunkEndFrame,
        ...(span.toBar === totalBars ? { last: true } : {}),
      },
    };
  };
  const outcomes: Array<Awaited<ReturnType<typeof run>>> = new Array(spans.length);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const index = next;
      next += 1;
      const span = spans[index];
      if (!span) return;
      outcomes[index] = await run(index, span);
    }
  };
  await Promise.all(Array.from({ length: Math.min(wanted, spans.length) }, worker));
  const merged = mergeRenderedChunks(
    outcomes.map((outcome) => outcome.result),
    { crossfadeFrames: Math.max(0, Math.round(0.05 * sampleRate)) }
  );
  if (process.env.GROOVE_KEEP_SPANS) {
    const marker = process.env.GROOVE_KEEP_SPANS === "1" ? path.join(os.tmpdir(), "groove-spans-latest") : process.env.GROOVE_KEEP_SPANS;
    await fs.writeFile(marker, scratch);
    await fs.writeFile(
      path.join(scratch, "plan.json"),
      JSON.stringify({ framesPerBar, preRollFrames, spans: spans.map((span, index) => ({ ...span, preRollFrames: outcomes[index]?.result.preRollFrames, chunkEndFrame: outcomes[index]?.result.chunkEndFrame })) }, null, 1)
    );
  } else {
    await fs.rm(scratch, { recursive: true, force: true });
  }
  return {
    spanScratchDir: scratch,
    buffer: merged.buffer as unknown as AudioBuffer,
    report: merged.report,
    spanPlan: spans.map((span, index) => ({ ...span, preRollFrames: outcomes[index]?.result.preRollFrames ?? 0, chunkEndFrame: outcomes[index]?.result.chunkEndFrame ?? 0 })),
    spanMs: outcomes.map((outcome) => outcome.ms),
    audioLanes: {
      lanes: [
        ...new Map(outcomes.flatMap((outcome) => outcome.sidecar.audioLanes.lanes).map((lane) => [(lane as { trackIndex?: number }).trackIndex, lane])).values(),
      ] as OfflineAudioLaneReport["lanes"],
      events: outcomes.reduce((sum, outcome) => sum + outcome.sidecar.audioLanes.events, 0),
      problems: [
        ...new Map(
          outcomes
            .flatMap((outcome) => outcome.sidecar.audioLanes.problems)
            .map((problem) => [
              `${(problem as { trackIndex?: number }).trackIndex}:${(problem as { reason?: string }).reason ?? ""}`,
              problem,
            ])
        ).values(),
      ] as OfflineAudioLaneReport["problems"],
    },
    limiterKind: outcomes[0]?.sidecar.limiterKind ?? "fallback",
    gs1PatchProblems: [...new Set(outcomes.flatMap((outcome) => outcome.sidecar.gs1PatchProblems))],
    problems: [...new Set(outcomes.flatMap((outcome) => outcome.sidecar.problems))],
  };
}
export function spanSafety(pattern: SequencerPattern): { ok: boolean; reason?: string } {
  const serialised = JSON.stringify(pattern) ?? "";
  const sampleLane = /"(assetId|asset_id|sampleId|sfz|samplePath|kit)"|"(sampler|audio)"\s*:\s*(true|"?(sampler|audio)"?)/.exec(serialised);
  if (sampleLane) {
    return {
      ok: false,
      reason: `this arrangement carries a sample/audio lane (${sampleLane[1] ?? sampleLane[2]}), whose one-shot plays at the start of whatever is rendered — a span would not be the same music as the whole (measured −1.3 dBFS); rendering in one pass`,
    };
  }
  return { ok: true };
}
