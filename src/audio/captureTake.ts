import type { RecordingStore } from "./recordingStore";
import { classifyCaptureRefusal, planTakeFromCapture, type CaptureRefusal, type CaptureResult, type PlannedTake } from "../data/takePlanning";
export interface RecorderLike {
  start(): void;
  stop(): void;
  ondataavailable: ((event: { data: { arrayBuffer(): Promise<ArrayBuffer> } }) => void) | null;
  onstop: (() => void) | null;
  onerror: ((event: { error?: unknown }) => void) | null;
}
export interface CaptureDependencies {
  requestStream: (constraints: { audio: true }) => Promise<unknown>;
  createRecorder: (stream: unknown) => RecorderLike;
  stopStream: (stream: unknown) => void;
  store: RecordingStore;
}
export interface CaptureOptions { source: CaptureResult["source"]; recordedAt?: number; startBar?: number; endBar?: number; label?: string; }
export type CaptureOutcome = | { ok: true; reference: string; planned: PlannedTake } | { ok: false; refusal: CaptureRefusal; summary: string };
export async function captureTake(deps: CaptureDependencies, options: CaptureOptions): Promise<CaptureOutcome> {
  let stream: unknown;
  try {
    stream = await deps.requestStream({ audio: true });
  } catch (error) {
    const { refusal, summary } = classifyCaptureRefusal(error);
    return { ok: false, refusal, summary };
  }
  try {
    const chunks: Array<Promise<ArrayBuffer>> = [];
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const recorder = deps.createRecorder(stream);
      recorder.ondataavailable = (event) => chunks.push(event.data.arrayBuffer());
      recorder.onstop = () => {
        void Promise.all(chunks).then((parts) => resolve(joinChunks(parts)), reject);
      };
      recorder.onerror = (event) => reject(event.error ?? new Error("recorder error"));
      recorder.start();
      pendingStops.set(stream, () => recorder.stop());
    });
    const reference = await deps.store.put(bytes);
    const planned = planTakeFromCapture({
      bytes,
      source: options.source,
      recordedAt: options.recordedAt ?? Date.now(),
      ...(options.startBar !== undefined ? { startBar: options.startBar } : {}),
      ...(options.endBar !== undefined ? { endBar: options.endBar } : {}),
      ...(options.label ? { label: options.label } : {}),
    });
    return { ok: true, reference, planned };
  } catch (error) {
    const { refusal, summary } = classifyCaptureRefusal(error);
    return { ok: false, refusal, summary };
  } finally {
    pendingStops.delete(stream);
    deps.stopStream(stream);
  }
}
const pendingStops = new Map<unknown, () => void>();
export function stopCapture(stream: unknown): void {
  pendingStops.get(stream)?.();
}
function joinChunks(chunks: readonly ArrayBuffer[]): ArrayBuffer {
  const total = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(new Uint8Array(chunk), offset);
    offset += chunk.byteLength;
  }
  return joined.buffer;
}
