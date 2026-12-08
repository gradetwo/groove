import type { AudioEngine } from "../audio/AudioEngine";
import type { SequencerAction, SequencerState } from "../features/sequencer/useSequencerStore";
export interface GrooveProbeSurface {
  engine: AudioEngine;
  readState?: () => SequencerState;
  currentPattern?: () => unknown;
  commit?: (action: SequencerAction, recordHistory?: boolean) => void;
  auditionById?: (genreId: string) => Promise<void> | void;
}
export function probeRequested(search: string): boolean {
  try {
    return new URLSearchParams(search).get("probe") === "1";
  } catch {
    return false;
  }
}
let requestedAtLoad: boolean | null = null;
function requestedAtLoadNow(): boolean {
  if (requestedAtLoad !== null) return requestedAtLoad;
  if (typeof window === "undefined") return false;
  requestedAtLoad = probeRequested((window as unknown as { __grooveLaunchSearch?: string }).__grooveLaunchSearch ?? window.location.search);
  return requestedAtLoad;
}
export function captureRequested(search: string): boolean {
  try {
    return new URLSearchParams(search).get("capture") === "1";
  } catch {
    return false;
  }
}
declare global {
  interface Window { __grooveProbe?: GrooveProbeSurface; }
}
export function installProbeHooks(
  surface: GrooveProbeSurface,
  search: string | undefined = undefined
): boolean {
  if (typeof window === "undefined") return false;
  if (search === undefined ? !requestedAtLoadNow() : !probeRequested(search)) return false;
  window.__grooveProbe = { ...(window.__grooveProbe ?? {}), ...surface } as GrooveProbeSurface;
  return true;
}
export function uninstallProbeHooks(): void {
  if (typeof window === "undefined") return;
  delete window.__grooveProbe;
}
