import type { AudioEngine } from "./AudioEngine";
let active: AudioEngine | null = null;
export function setActiveAudioEngine(engine: AudioEngine | null): void {
  active = engine;
}
export function getActiveAudioEngine(): AudioEngine | null {
  return active;
}
