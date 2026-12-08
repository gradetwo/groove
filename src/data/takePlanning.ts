import type { Take, TakeRegion } from "../types/arrangementV2";
export interface CaptureResult { bytes: ArrayBuffer; source: Take["source"]; recordedAt: number; startBar?: number; endBar?: number; label?: string; }
export interface PlannedTake { take: Take; region?: TakeRegion; }
let nextTake = 1;
export function resetTakeIdsForTests(): void {
  nextTake = 1;
}
export function planTakeFromCapture(capture: CaptureResult, idOverride?: string): PlannedTake {
  const take: Take = {
    id: idOverride ?? `take-${nextTake++}`,
    recordedAt: capture.recordedAt,
    source: capture.source,
    ...(capture.label ? { label: capture.label } : {}),
  };
  const hasRange = typeof capture.startBar === "number" && typeof capture.endBar === "number" && capture.endBar > capture.startBar;
  return hasRange ? { take, region: { startBar: capture.startBar!, endBar: capture.endBar!, takeId: take.id } } : { take };
}
export type CaptureRefusal = "permission-denied" | "no-device" | "unsupported" | "unavailable" | "failed";
export function classifyCaptureRefusal(error: unknown): { refusal: CaptureRefusal; summary: string } {
  const name = error instanceof Error ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") {
    return { refusal: "permission-denied", summary: "Microphone permission was refused, so nothing was recorded. Grant it for this site and try again." };
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return { refusal: "no-device", summary: "No recording device was found. Connect a microphone or interface and try again." };
  }
  if (name === "NotSupportedError") {
    return { refusal: "unavailable", summary: "The browser would not provide a recording stream — a device may be missing, busy, or blocked by a policy on this machine." };
  }
  return { refusal: "failed", summary: "Recording failed to start." };
}
