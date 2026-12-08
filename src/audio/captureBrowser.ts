import type { RecordingStore } from "./recordingStore";
import { captureTake, type CaptureOptions, type CaptureOutcome } from "./captureTake";
export function isRecordingSupported(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function" && typeof MediaRecorder !== "undefined";
}
export async function captureWithBrowser(store: RecordingStore, options: CaptureOptions): Promise<CaptureOutcome> {
  if (!isRecordingSupported()) {
    return { ok: false, refusal: "unsupported", summary: "This browser cannot record audio, so recording is unavailable here." };
  }
  return captureTake(
    {
      requestStream: (constraints) => navigator.mediaDevices.getUserMedia(constraints),
      createRecorder: (stream) => {
        const recorder = new MediaRecorder(stream as MediaStream);
        return {
          start: () => recorder.start(),
          stop: () => recorder.stop(),
          get ondataavailable() {
            return recorder.ondataavailable as ((event: { data: { arrayBuffer(): Promise<ArrayBuffer> } }) => void) | null;
          },
          set ondataavailable(handler: ((event: { data: { arrayBuffer(): Promise<ArrayBuffer> } }) => void) | null) {
            recorder.ondataavailable = handler as ((this: MediaRecorder, ev: BlobEvent) => unknown) | null;
          },
          get onstop() {
            return recorder.onstop as (() => void) | null;
          },
          set onstop(handler: (() => void) | null) {
            recorder.onstop = handler as ((this: MediaRecorder, ev: Event) => unknown) | null;
          },
          get onerror() {
            return recorder.onerror as ((event: { error?: unknown }) => void) | null;
          },
          set onerror(handler: ((event: { error?: unknown }) => void) | null) {
            recorder.onerror = handler as ((this: MediaRecorder, ev: Event) => unknown) | null;
          },
        };
      },
      stopStream: (stream) => {
        for (const track of (stream as MediaStream).getTracks()) track.stop();
      },
      store,
    },
    options
  );
}
