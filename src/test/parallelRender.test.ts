import { describe, expect, it } from "vitest";
import { ChunkMergeError, mergeRenderedChunks, planRenderSpans, renderChunksConcurrently, type MergeableChunk } from "../audio/parallelRender";
class FakeBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  private readonly data: Float32Array[];
  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  getChannelData(channel: number): Float32Array {
    return this.data[channel]!;
  }
  copyToChannel(source: Float32Array, channel: number): void {
    this.data[channel]!.set(source.subarray(0, this.length));
  }
}
const reference = (frames: number, channels = 2) => {
  const buffer = new FakeBuffer(channels, frames, 48000);
  for (let channel = 0; channel < channels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < frames; i += 1) data[i] = Math.sin((i / 97) * (1 + channel)) * 0.6 + Math.sin(i / 13) * 0.2;
  }
  return buffer;
};
const chunkOf = (
  ref: FakeBuffer,
  atFrame: number,
  lengthFrames: number,
  preRoll: number,
  last = false
): MergeableChunk => {
  const from = atFrame - preRoll;
  const buffer = new FakeBuffer(ref.numberOfChannels, preRoll + lengthFrames, ref.sampleRate);
  for (let channel = 0; channel < ref.numberOfChannels; channel += 1) {
    const src = ref.getChannelData(channel);
    const dst = buffer.getChannelData(channel);
    for (let i = 0; i < buffer.length; i += 1) dst[i] = from + i >= 0 ? (src[from + i] ?? 0) : 0;
  }
  return { buffer, atFrame, preRollFrames: preRoll, chunkEndFrame: preRoll + lengthFrames, ...(last ? { last: true } : {}) };
};
const maxDiff = (a: { getChannelData: (c: number) => Float32Array; numberOfChannels: number }, b: { getChannelData: (c: number) => Float32Array }, from: number, to: number) => {
  let worst = 0;
  for (let channel = 0; channel < a.numberOfChannels; channel += 1) {
    const x = a.getChannelData(channel);
    const y = b.getChannelData(channel);
    for (let i = from; i < to; i += 1) worst = Math.max(worst, Math.abs((x[i] ?? 0) - (y[i] ?? 0)));
  }
  return worst;
};
describe("merging rendered chunks", () => {
  const FRAMES = 4000;
  const CHUNK = 1000;
  const PRE_ROLL = 240;
  it("⭐ rebuilds the reference exactly outside the crossfade, and blends only at the seams", () => {
    const ref = reference(FRAMES);
    const chunks = [0, 1, 2, 3].map((k) => chunkOf(ref, k * CHUNK, CHUNK, PRE_ROLL, k === 3));
    const { buffer, report } = mergeRenderedChunks(chunks, { crossfadeFrames: 32 });
    expect(report.frames).toBe(FRAMES);
    expect(report.clipped).toBe(false);
    expect(report.crossfaded.map((s) => s.atFrame)).toEqual([1000, 2000, 3000]);
    expect(report.crossfaded.every((s) => s.frames === 32)).toBe(true);
    const windows = report.crossfaded.map((s) => [s.atFrame, s.atFrame + s.frames] as const);
    let outside = 0;
    let cursor = 0;
    for (const [from, to] of windows) {
      outside = Math.max(outside, maxDiff(buffer, ref, cursor, from));
      cursor = to;
    }
    outside = Math.max(outside, maxDiff(buffer, ref, cursor, FRAMES));
    expect(outside).toBe(0);
  });
  it("⭐ without the pre-roll the same cut cannot be the reference — which is what makes the pre-roll a requirement", () => {
    const ref = reference(FRAMES);
    const chunks = [0, 1, 2, 3].map((k) => chunkOf(ref, k * CHUNK, CHUNK, 0, k === 3));
    const { buffer } = mergeRenderedChunks(chunks, { crossfadeFrames: 32 });
    expect(maxDiff(buffer, ref, 0, FRAMES)).toBeGreaterThan(0);
  });
  it("refuses chunks that do not agree on rate or channels, and places them by `atFrame`, not by order", () => {
    const ref = reference(FRAMES);
    const a = chunkOf(ref, 0, CHUNK, PRE_ROLL);
    const mismatched = { ...chunkOf(ref, CHUNK, CHUNK, PRE_ROLL), buffer: new FakeBuffer(2, PRE_ROLL + CHUNK, 44100) };
    expect(() => mergeRenderedChunks([a, mismatched])).toThrow(ChunkMergeError);
    const mono = { ...chunkOf(ref, CHUNK, CHUNK, PRE_ROLL), buffer: new FakeBuffer(1, PRE_ROLL + CHUNK, 48000) };
    expect(() => mergeRenderedChunks([a, mono])).toThrow(/channel/);
    const outOfOrder = [chunkOf(ref, CHUNK, CHUNK, PRE_ROLL, true), chunkOf(ref, 0, CHUNK, PRE_ROLL)];
    const { buffer } = mergeRenderedChunks(outOfOrder, { crossfadeFrames: 0 });
    expect(maxDiff(buffer, ref, 0, 2 * CHUNK)).toBe(0);
  });
  it("keeps the last chunk's tail, and lets the caller pin the total length", () => {
    const ref = reference(FRAMES + 500);
    const chunks = [chunkOf(ref, 0, CHUNK, 0), { ...chunkOf(ref, CHUNK, CHUNK, 0), last: true, chunkEndFrame: CHUNK, buffer: (() => {
      const b = new FakeBuffer(2, CHUNK + 500, 48000);
      for (let channel = 0; channel < 2; channel += 1) {
        const src = ref.getChannelData(channel);
        b.getChannelData(channel).set(src.subarray(CHUNK, CHUNK + CHUNK + 500));
      }
      return b;
    })() }];
    const { buffer, report } = mergeRenderedChunks(chunks);
    expect(report.frames).toBe(CHUNK + CHUNK + 500);
    expect(maxDiff(buffer, ref, 0, CHUNK + CHUNK + 500)).toBe(0);
    const pinned = mergeRenderedChunks(chunks, { totalFrames: 1500 });
    expect(pinned.report.frames).toBe(1500);
    expect(pinned.report.clipped).toBe(true);
    expect(pinned.report.padded).toBe(false);
    const padded = mergeRenderedChunks(chunks, { totalFrames: 3000 });
    expect(padded.report.frames).toBe(3000);
    expect(padded.report.padded).toBe(true);
  });
});
describe("rendering spans concurrently", () => {
  const FRAMES = 4000;
  const CHUNK = 1000;
  const PRE_ROLL = 240;
  it("⭐ never runs more than `concurrency` spans at once, reports each one, and returns the merged audio", async () => {
    const ref = reference(FRAMES);
    let inFlight = 0;
    let peak = 0;
    const order: number[] = [];
    const spans = [0, 1, 2, 3].map((k) => ({ fromBar: k, toBar: k + 1, atFrame: k * CHUNK, last: k === 3 }));
    const result = await renderChunksConcurrently(
      spans,
      async (span) => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, 10));
        const chunk = chunkOf(ref, span.atFrame, CHUNK, PRE_ROLL, span.last);
        inFlight -= 1;
        order.push(span.fromBar);
        return { buffer: chunk.buffer, preRollFrames: PRE_ROLL, chunkEndFrame: PRE_ROLL + CHUNK };
      },
      { concurrency: 2, crossfadeFrames: 0, onSpanDone: (done, total) => expect(total).toBe(4) }
    );
    expect(peak).toBeLessThanOrEqual(2);
    expect(order.sort()).toEqual([0, 1, 2, 3]);
    expect(result.report.frames).toBe(FRAMES);
    expect(maxDiff(result.buffer, ref, 0, FRAMES)).toBe(0);
    expect(result.spanMs).toHaveLength(4);
  });
  it("refuses an empty plan rather than returning silence", async () => {
    await expect(renderChunksConcurrently([], async () => ({ buffer: new FakeBuffer(2, 1, 48000), preRollFrames: 0, chunkEndFrame: 1 }))).rejects.toThrow(ChunkMergeError);
  });
});
describe("planning render spans", () => {
  it("⭐ covers every bar once, in order, with the last span carrying the end", () => {
    for (const [totalBars, chunks] of [[126, 4], [126, 3], [8, 4], [5, 8], [1, 4]] as const) {
      const spans = planRenderSpans({ totalBars, chunks, framesPerBar: 1000 });
      expect(spans[0]!.fromBar).toBe(0);
      expect(spans.at(-1)!.toBar).toBe(totalBars);
      for (let i = 1; i < spans.length; i += 1) expect(spans[i]!.fromBar).toBe(spans[i - 1]!.toBar);
      expect(spans.filter((s) => s.last)).toHaveLength(1);
      expect(spans.at(-1)!.last).toBe(true);
      for (const span of spans) expect(span.atFrame).toBe(span.fromBar * 1000);
    }
    expect(planRenderSpans({ totalBars: 126, chunks: 4, framesPerBar: 1000 }).map((s) => s.toBar - s.fromBar)).toEqual([32, 32, 32, 30]);
    expect(planRenderSpans({ totalBars: 5, chunks: 8, framesPerBar: 10 })).toHaveLength(5);
    expect(planRenderSpans({ totalBars: 0, chunks: 4, framesPerBar: 10 })).toEqual([]);
  });
});
