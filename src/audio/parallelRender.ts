export interface MergeableChunk {
  buffer: { numberOfChannels: number; length: number; sampleRate: number; duration?: number; getChannelData: (channel: number) => Float32Array; };
  atFrame: number;
  preRollFrames: number;
  chunkEndFrame: number;
  last?: boolean;
}
export interface MergeChunkOptions { totalFrames?: number; crossfadeFrames?: number; }
export interface MergeReport { frames: number; channels: number; crossfaded: Array<{ atFrame: number; frames: number }>; clipped: boolean; padded: boolean; }
export class ChunkMergeError extends Error {}
export function mergeRenderedChunks(
  chunks: readonly MergeableChunk[],
  options: MergeChunkOptions = {}
): { buffer: { numberOfChannels: number; length: number; sampleRate: number; getChannelData: (c: number) => Float32Array }; report: MergeReport } {
  if (chunks.length === 0) throw new ChunkMergeError("no chunks to merge");
  const sampleRate = chunks[0]!.buffer.sampleRate;
  const channels = chunks[0]!.buffer.numberOfChannels;
  for (const [index, chunk] of chunks.entries()) {
    if (chunk.buffer.sampleRate !== sampleRate) {
      throw new ChunkMergeError(`chunk ${index} is ${chunk.buffer.sampleRate} Hz against the first chunk's ${sampleRate} Hz`);
    }
    if (chunk.buffer.numberOfChannels !== channels) {
      throw new ChunkMergeError(`chunk ${index} has ${chunk.buffer.numberOfChannels} channel(s) against the first chunk's ${channels}`);
    }
    if (chunk.atFrame < 0 || chunk.preRollFrames < 0 || chunk.chunkEndFrame < chunk.preRollFrames) {
      throw new ChunkMergeError(`chunk ${index} has an impossible window (at ${chunk.atFrame}, pre-roll ${chunk.preRollFrames}, end ${chunk.chunkEndFrame})`);
    }
  }
  const sorted = [...chunks].sort((a, b) => a.atFrame - b.atFrame);
  const last = sorted[sorted.length - 1]!;
  const derived = last.atFrame + Math.max(0, (last.last === true ? last.buffer.length : last.chunkEndFrame) - last.preRollFrames);
  const totalFrames = options.totalFrames === undefined ? derived : Math.max(0, Math.floor(options.totalFrames));
  const padded = totalFrames > derived;
  const crossfade = Math.max(0, Math.floor(options.crossfadeFrames ?? 0));
  const data: Float32Array[] = Array.from({ length: channels }, () => new Float32Array(totalFrames));
  const crossfaded: Array<{ atFrame: number; frames: number }> = [];
  let clipped = false;
  sorted.forEach((chunk, index) => {
    const source = chunk.buffer;
    const start = chunk.atFrame;
    const first = Math.max(0, chunk.preRollFrames);
    const lastFrame = chunk.last === true ? source.length : Math.min(source.length, chunk.chunkEndFrame);
    const available = Math.max(0, lastFrame - first);
    const wanted = Math.max(0, totalFrames - start);
    const frames = Math.min(available, wanted);
    if (available > wanted) clipped = true;
    if (frames === 0) return;
    const fade = index === 0 ? 0 : Math.min(crossfade, frames);
    if (fade > 0) crossfaded.push({ atFrame: start, frames: fade });
    for (let channel = 0; channel < channels; channel += 1) {
      const from = source.getChannelData(channel);
      const to = data[channel]!;
      for (let i = 0; i < fade; i += 1) {
        const w = (i + 1) / (fade + 1);
        to[start + i] = to[start + i]! * (1 - w) + (from[first + i] ?? 0) * w;
      }
      for (let i = fade; i < frames; i += 1) to[start + i] = from[first + i] ?? 0;
    }
  });
  return { buffer: { numberOfChannels: channels, length: totalFrames, sampleRate, getChannelData: (c: number) => data[c]! }, report: { frames: totalFrames, channels, crossfaded, clipped, padded } };
}
export interface RenderSpan { fromBar: number; toBar: number; atFrame: number; last: boolean; }
export interface ConcurrentRenderOptions {
  concurrency?: number;
  crossfadeFrames?: number;
  totalFrames?: number;
  onSpanDone?: (done: number, total: number, span: RenderSpan) => void;
}
export async function renderChunksConcurrently(
  spans: readonly RenderSpan[],
  renderOne: (span: RenderSpan) => Promise<Omit<MergeableChunk, "atFrame" | "preRollFrames" | "chunkEndFrame" | "last"> & { preRollFrames: number; chunkEndFrame: number }>,
  options: ConcurrentRenderOptions = {}
): Promise<{ buffer: ReturnType<typeof mergeRenderedChunks>["buffer"]; report: MergeReport; spanMs: number[] }> {
  if (spans.length === 0) throw new ChunkMergeError("nothing to render");
  const limit = Math.max(1, Math.floor(options.concurrency ?? 4));
  const chunks: MergeableChunk[] = new Array(spans.length) as MergeableChunk[];
  const spanMs: number[] = new Array(spans.length).fill(0) as number[];
  let next = 0;
  let done = 0;
  const worker = async () => {
    for (;;) {
      const index = next;
      next += 1;
      const span = spans[index];
      if (span === undefined) return;
      const started = Date.now();
      const rendered = await renderOne(span);
      spanMs[index] = Date.now() - started;
      chunks[index] = { buffer: rendered.buffer, atFrame: span.atFrame, preRollFrames: rendered.preRollFrames, chunkEndFrame: rendered.chunkEndFrame, ...(span.last ? { last: true } : {}) };
      done += 1;
      options.onSpanDone?.(done, spans.length, span);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, spans.length) }, worker));
  const merged = mergeRenderedChunks(chunks, {
    ...(options.crossfadeFrames === undefined ? {} : { crossfadeFrames: options.crossfadeFrames }),
    ...(options.totalFrames === undefined ? {} : { totalFrames: options.totalFrames }),
  });
  return { ...merged, spanMs };
}
export function planRenderSpans(input: { totalBars: number; chunks: number; framesPerBar: number; }): RenderSpan[] {
  const totalBars = Math.max(0, Math.floor(input.totalBars));
  const perBar = Math.max(1, Math.floor(input.framesPerBar));
  if (totalBars === 0) return [];
  const wanted = Math.max(1, Math.min(Math.floor(input.chunks), totalBars));
  const size = Math.ceil(totalBars / wanted);
  const spans: RenderSpan[] = [];
  for (let from = 0; from < totalBars; from += size) {
    const to = Math.min(totalBars, from + size);
    spans.push({ fromBar: from, toBar: to, atFrame: from * perBar, last: to === totalBars });
  }
  return spans;
}
