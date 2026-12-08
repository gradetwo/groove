import { DrumPattern } from "../types/genre";
import { renderPatternOffline, captureRenderDiagnostics, type RenderDiagnostics, type RenderWavOptions } from "./WavExporter";
import type { MasterLimiterKind } from "./MasterLimiter";
export interface ExportedMp3 {
  blob: Blob;
  filename: string;
  durationSec: number;
  limiterKind: MasterLimiterKind;
  gs1HostFailures: number;
  gs1PatchProblems: string[];
  workletsUnavailable: boolean;
  bitrateKbps: number;
  resampled: boolean;
}
export interface Mp3ExportOptions extends RenderWavOptions { bitrateKbps?: number; onProgress?: (fraction: number) => void; }
const LAME_RATES = [32000, 44100, 48000] as const;
export function nearestLameRate(sampleRate: number): number {
  return LAME_RATES.reduce((best, rate) => (Math.abs(rate - sampleRate) < Math.abs(best - sampleRate) ? rate : best));
}
export function resampleChannel(channel: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return channel;
  const length = Math.max(1, Math.round((channel.length * to) / from));
  const out = new Float32Array(length);
  const ratio = (channel.length - 1) / Math.max(1, length - 1);
  for (let i = 0; i < length; i += 1) {
    const position = i * ratio;
    const low = Math.floor(position);
    const high = Math.min(channel.length - 1, low + 1);
    const t = position - low;
    out[i] = channel[low] * (1 - t) + channel[high] * t;
  }
  return out;
}
export function toInt16(channel: Float32Array): Int16Array {
  const out = new Int16Array(channel.length);
  for (let i = 0; i < channel.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, channel[i]));
    out[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return out;
}
export function resampleToInt16(channel: Float32Array, from: number, to: number): Int16Array {
  if (from === to) return toInt16(channel);
  const length = Math.max(1, Math.round((channel.length * to) / from));
  const out = new Int16Array(length);
  const ratio = (channel.length - 1) / Math.max(1, length - 1);
  for (let i = 0; i < length; i += 1) {
    const position = i * ratio;
    const low = Math.floor(position);
    const high = Math.min(channel.length - 1, low + 1);
    const t = position - low;
    const sample = Math.max(-1, Math.min(1, channel[low] * (1 - t) + channel[high] * t));
    out[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return out;
}
class ChunkCollector {
  private pages: Uint8Array[] = [];
  private currentPage: Uint8Array;
  private currentOffset = 0;
  private pageSize = 64 * 1024;
  constructor(pageSize = 64 * 1024) {
    this.pageSize = pageSize;
    this.currentPage = new Uint8Array(this.pageSize);
  }
  append(data: ArrayLike<number>, length: number) {
    if (length <= 0) return;
    let srcOffset = 0;
    while (srcOffset < length) {
      const available = this.pageSize - this.currentOffset;
      const toCopy = Math.min(available, length - srcOffset);
      for (let i = 0; i < toCopy; i++) {
        this.currentPage[this.currentOffset + i] = data[srcOffset + i];
      }
      this.currentOffset += toCopy;
      srcOffset += toCopy;
      if (this.currentOffset >= this.pageSize) {
        this.pages.push(this.currentPage);
        this.currentPage = new Uint8Array(this.pageSize);
        this.currentOffset = 0;
      }
    }
  }
  finish(): Uint8Array[] {
    if (this.currentOffset > 0) {
      this.pages.push(this.currentPage.subarray(0, this.currentOffset));
    }
    return this.pages;
  }
}
async function encodeWithWorker(
  left: Int16Array,
  right: Int16Array,
  targetRate: number,
  bitrateKbps: number,
  onProgress?: (fraction: number) => void
): Promise<Blob | null> {
  if (typeof window === "undefined" || typeof Worker === "undefined") return null;
  return new Promise((resolve) => {
    try {
      const worker = new Worker(new URL("./mp3Worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (e: MessageEvent) => {
        if (e.data.type === "PROGRESS") {
          onProgress?.(e.data.fraction);
        } else if (e.data.type === "DONE") {
          worker.terminate();
          resolve(new Blob(e.data.chunks, { type: "audio/mpeg" }));
        }
      };
      worker.onerror = () => {
        worker.terminate();
        resolve(null);
      };
      const leftCopy = new Int16Array(left);
      const rightCopy = new Int16Array(right);
      worker.postMessage({ leftBuffer: leftCopy.buffer, rightBuffer: rightCopy.buffer, sampleRate: targetRate, bitrateKbps }, [leftCopy.buffer, rightCopy.buffer]);
    } catch {
      resolve(null);
    }
  });
}
const BLOCK_SIZE = 1152;
const BLOCKS_PER_YIELD = 64;
export async function encodeAudioBufferToMp3(
  buffer: AudioBuffer,
  options: { bitrateKbps?: number; onProgress?: (fraction: number) => void } = {}
): Promise<{ blob: Blob; resampled: boolean; bitrateKbps: number }> {
  const bitrateKbps = options.bitrateKbps ?? 192;
  const targetRate = nearestLameRate(buffer.sampleRate);
  const resampled = targetRate !== buffer.sampleRate;
  const leftSource = buffer.getChannelData(0);
  const rightSource = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : leftSource;
  const left = resampled ? resampleToInt16(leftSource, buffer.sampleRate, targetRate) : toInt16(leftSource);
  const right = resampled ? resampleToInt16(rightSource, buffer.sampleRate, targetRate) : toInt16(rightSource);
  const workerBlob = await encodeWithWorker(left, right, targetRate, bitrateKbps, options.onProgress);
  if (workerBlob) {
    options.onProgress?.(1);
    return { blob: workerBlob, resampled, bitrateKbps };
  }
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const encoder = new Mp3Encoder(2, targetRate, bitrateKbps);
  const collector = new ChunkCollector();
  for (let offset = 0; offset < left.length; offset += BLOCK_SIZE) {
    const encoded = encoder.encodeBuffer(left.subarray(offset, offset + BLOCK_SIZE), right.subarray(offset, offset + BLOCK_SIZE));
    if (encoded.length > 0) collector.append(encoded, encoded.length);
    options.onProgress?.(Math.min(1, (offset + BLOCK_SIZE) / left.length));
    if ((offset / BLOCK_SIZE) % BLOCKS_PER_YIELD === BLOCKS_PER_YIELD - 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  const tail = encoder.flush();
  if (tail.length > 0) collector.append(tail, tail.length);
  return { blob: new Blob(collector.finish() as BlobPart[], { type: "audio/mpeg" }), resampled, bitrateKbps };
}
export async function exportMasterMp3(
  pattern: DrumPattern,
  genreId = "groove",
  options: Mp3ExportOptions = {}
): Promise<ExportedMp3> {
  const diag: RenderDiagnostics = { limiterKind: "fallback", gs1HostFailures: 0, gs1PatchProblems: [], workletsUnavailable: false };
  const audioBuf = await renderPatternOffline(pattern, captureRenderDiagnostics(options, diag));
  const { blob, resampled, bitrateKbps } = await encodeAudioBufferToMp3(audioBuf, { bitrateKbps: options.bitrateKbps, onProgress: options.onProgress });
  const bpm = options.bpm || pattern.bpm || 120;
  const sanitizedGenre = (genreId || "groove").replace(/[^a-z0-9_-]/gi, "_").toLowerCase();
  return {
    blob,
    filename: `${sanitizedGenre}_master_${bpm}bpm.mp3`,
    durationSec: audioBuf.duration,
    limiterKind: diag.limiterKind,
    gs1HostFailures: diag.gs1HostFailures,
    gs1PatchProblems: diag.gs1PatchProblems,
    workletsUnavailable: diag.workletsUnavailable,
    bitrateKbps,
    resampled,
  };
}
