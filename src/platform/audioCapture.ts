import { getActiveAudioEngine } from "../audio/activeEngine";
export interface CaptureResult { blob: Blob; filename: string; seconds: number; }
const PREFERRED_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/ogg;codecs=opus"];
export function pickRecorderMimeType(isSupported: (type: string) => boolean): string {
  for (const type of PREFERRED_TYPES) {
    try {
      if (isSupported(type)) return type;
    } catch {
      /* A browser that throws on an unknown type simply cannot take it. */
    }
  }
  return "";
}
export function extensionForMimeType(mimeType: string): string {
  if (mimeType.includes("mp4")) return "m4a";
  if (mimeType.includes("ogg")) return "ogg";
  return "webm";
}
export async function captureMasterAudio(seconds = 10): Promise<CaptureResult> {
  const engine = getActiveAudioEngine();
  const tap = engine?.getCaptureTap();
  if (!engine || !tap) throw new Error("no running audio engine to record from");
  const ctx = tap.context;
  if (typeof MediaRecorder === "undefined") throw new Error("this browser cannot record audio");
  const destination = (ctx as AudioContext).createMediaStreamDestination();
  const mimeType = pickRecorderMimeType((type) => MediaRecorder.isTypeSupported(type));
  const recorder = new MediaRecorder(destination.stream, mimeType ? { mimeType } : undefined);
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) chunks.push(event.data);
  };
  const finished = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = () => reject(new Error("the recorder failed"));
  });
  tap.connect(destination);
  const started = Date.now();
  try {
    recorder.start();
    await new Promise((resolve) => setTimeout(resolve, Math.max(1, seconds) * 1000));
    if (recorder.state !== "inactive") recorder.stop();
    await finished;
  } finally {
    try {
      tap.disconnect(destination);
    } catch {
      /* already gone */
    }
  }
  const type = recorder.mimeType || mimeType || "audio/webm";
  const blob = new Blob(chunks, { type });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return {
    blob,
    filename: `groove-capture-${stamp}.${extensionForMimeType(type)}`,
    seconds: (Date.now() - started) / 1000,
  };
}
