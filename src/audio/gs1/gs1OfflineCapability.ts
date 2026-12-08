import { createGs1Host, type Gs1Host } from "./Gs1Host";
import type { Gs1Capability } from "./gs1Capability";
export const GS1_OFFLINE_PEAK_THRESHOLD = 1e-4;
export const GS1_OFFLINE_PROBE_SEC = 0.25;
export interface OfflineProbeDeps { renderPeak: () => Promise<number>; }
export async function probeOfflineGs1(deps: OfflineProbeDeps): Promise<Gs1Capability> {
  try {
    const peak = await deps.renderPeak();
    if (!Number.isFinite(peak)) return "unmeasured";
    return peak >= GS1_OFFLINE_PEAK_THRESHOLD ? "usable" : "silent";
  } catch {
    return "unmeasured";
  }
}
let cached: Gs1Capability | undefined;
export function gs1OfflineCapability(): Gs1Capability | undefined {
  return cached;
}
export function setGs1OfflineCapability(verdict: Gs1Capability): void {
  cached = verdict;
}
export function resetGs1OfflineCapability(): void {
  cached = undefined;
}
export interface OfflineProbeOptions { sampleRate?: number; renderPeak?: () => Promise<number>; }
export async function ensureOfflineGs1Capability(options: OfflineProbeOptions = {}): Promise<Gs1Capability> {
  if (cached) return cached;
  const renderPeak =
    options.renderPeak ??
    (async () => {
      const Ctor = (globalThis as { OfflineAudioContext?: new (channels: number, frames: number, rate: number) => OfflineAudioContext })
        .OfflineAudioContext;
      if (!Ctor) throw new Error("no OfflineAudioContext");
      const rate = options.sampleRate ?? 44100;
      const frames = Math.max(1, Math.round(rate * GS1_OFFLINE_PROBE_SEC));
      const ctx = new Ctor(1, frames, rate);
      if (typeof ctx.audioWorklet?.addModule !== "function") throw new Error("no audioWorklet on the offline context");
      let host: Gs1Host | null = null;
      try {
        host = await createGs1Host({ context: ctx });
        await host.ready;
        host.output.connect(ctx.destination);
        host.noteOn(60, 0.9);
        const rendered = await ctx.startRendering();
        const data = rendered.getChannelData(0);
        let peak = 0;
        for (let i = 0; i < data.length; i += 1) {
          const value = Math.abs(data[i]);
          if (value > peak) peak = value;
        }
        return peak;
      } finally {
        try {
          host?.dispose();
        } catch {
          /* already gone */
        }
      }
    });
  cached = await probeOfflineGs1({ renderPeak });
  return cached;
}
