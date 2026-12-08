import { createSeededNoiseBuffer, DEFAULT_NOISE_SEED } from "./noise";
export interface VinylScrub { setIntensity(velocity: number): void; end(): void; dispose(): void; }
export const SCRUB_LEVEL_PLAYING = 0.2;
export const SCRUB_LEVEL_STOPPED = 0.12;
export const SCRUB_BASE_HZ = 420;
export const SCRUB_MAX_HZ = 4200;
export const SCRUB_HZ_PER_VELOCITY = 3600;
export interface VinylScrubOptions { playing: boolean; seed?: number; }
export function createVinylScrub(
  ctx: AudioContext,
  destination: AudioNode | null,
  options: VinylScrubOptions
): VinylScrub | null {
  if (!ctx || !destination) return null;
  try {
    const noise = ctx.createBufferSource();
    noise.buffer = createSeededNoiseBuffer(ctx, 1, options.seed ?? DEFAULT_NOISE_SEED);
    noise.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = SCRUB_BASE_HZ;
    filter.Q.value = 1.1;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    noise.connect(filter).connect(gain).connect(destination);
    noise.start();
    const level = options.playing ? SCRUB_LEVEL_PLAYING : SCRUB_LEVEL_STOPPED;
    let disposed = false;
    return {
      setIntensity(velocity: number) {
        if (disposed) return;
        const now = ctx.currentTime;
        const magnitude = Math.abs(velocity);
        gain.gain.setTargetAtTime(Math.min(1, magnitude * 1.5) * level, now, 0.03);
        filter.frequency.setTargetAtTime(SCRUB_BASE_HZ + Math.min(SCRUB_MAX_HZ, magnitude * SCRUB_HZ_PER_VELOCITY), now, 0.05);
      },
      end() {
        if (disposed) return;
        gain.gain.setTargetAtTime(0, ctx.currentTime, 0.07);
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        try {
          noise.stop();
          noise.disconnect();
          filter.disconnect();
          gain.disconnect();
        } catch {
          /* an already-stopped source, or a fake graph that does not implement stop() */
        }
      },
    };
  } catch {
    return null;
  }
}
