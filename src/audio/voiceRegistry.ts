export interface ScheduledVoice { source: AudioScheduledSourceNode; gain: GainNode; stopTime: number; }
export const MAX_TRACKED_VOICES = 512;
export function releaseVoiceNodes(voice: ScheduledVoice): void {
  const { source, gain } = voice;
  try {
    const fire = () => {
      try {
        gain.disconnect();
      } catch {
        // Already disconnected.
      }
      try {
        source.disconnect();
      } catch {
        // Already disconnected.
      }
    };
    if (typeof source.addEventListener === "function") {
      source.addEventListener("ended", fire, { once: true });
    } else {
      (source as { onended?: (() => void) | null }).onended = fire;
    }
  } catch {
    // A node type that refuses listeners simply keeps its old (GC-dependent) behaviour.
  }
}
export const PANIC_FADE_SEC = 0.005;
export const DEFAULT_MAX_ACTIVE_VOICES = 128;
export const STEAL_FADE_SEC = 0.005;
export class VoiceRegistry {
  private voices: ScheduledVoice[] = [];
  private maxActiveVoices: number;
  private stolenVoices = 0;
  constructor(
    private readonly now: () => number,
    maxActiveVoices: number = DEFAULT_MAX_ACTIVE_VOICES
  ) {
    this.maxActiveVoices = VoiceRegistry.sanitizeCap(maxActiveVoices);
  }
  private static sanitizeCap(value: number): number {
    if (!Number.isFinite(value) || value < 1) return DEFAULT_MAX_ACTIVE_VOICES;
    return Math.floor(value);
  }
  setMaxActiveVoices(value: number): void {
    this.maxActiveVoices = VoiceRegistry.sanitizeCap(value);
  }
  get maxVoices(): number {
    return this.maxActiveVoices;
  }
  get activeVoices(): number {
    return this.voices.length;
  }
  get stealCount(): number {
    return this.stolenVoices;
  }
  private releaseVoice(voice: ScheduledVoice, now: number, fadeSec: number): void {
    try {
      const gain = voice.gain.gain;
      if (typeof gain.cancelScheduledValues === "function") gain.cancelScheduledValues(now);
      if (typeof gain.setValueAtTime === "function") {
        gain.setValueAtTime(Math.max(0, gain.value), now);
      }
      if (typeof gain.linearRampToValueAtTime === "function") {
        gain.linearRampToValueAtTime(0.0001, now + fadeSec);
      }
      voice.source.stop(now + fadeSec + 0.001);
    } catch {
      // The node may already be stopped or disconnected; nothing to do.
    }
  }
  private stealQuietest(now: number): boolean {
    if (this.voices.length === 0) return false;
    let victimIdx = 0;
    for (let i = 1; i < this.voices.length; i++) {
      if (this.voices[i].stopTime < this.voices[victimIdx].stopTime) victimIdx = i;
    }
    const victim = this.voices[victimIdx];
    this.releaseVoice(victim, now, STEAL_FADE_SEC);
    this.voices.splice(victimIdx, 1);
    this.stolenVoices += 1;
    return true;
  }
  register(source: AudioScheduledSourceNode, gain: GainNode, stopTime: number): void {
    const now = this.now();
    this.prune(now);
    while (this.voices.length >= this.maxActiveVoices) {
      if (!this.stealQuietest(now)) break;
    }
    const voice: ScheduledVoice = { source, gain, stopTime };
    releaseVoiceNodes(voice);
    this.voices.push(voice);
    if (this.voices.length > MAX_TRACKED_VOICES) {
      this.voices.splice(0, this.voices.length - MAX_TRACKED_VOICES);
    }
  }
  prune(now = this.now()): void {
    if (this.voices.length === 0) return;
    const surviving: ScheduledVoice[] = [];
    for (const voice of this.voices) {
      if (voice.stopTime > now) {
        surviving.push(voice);
      } else {
        releaseVoiceNodes(voice);
      }
    }
    this.voices = surviving;
  }
  panic(): void {
    const now = this.now();
    for (const voice of this.voices) {
      this.releaseVoice(voice, now, PANIC_FADE_SEC);
    }
    this.voices = [];
  }
  clear(): void {
    this.voices = [];
  }
  get size(): number {
    return this.voices.length;
  }
}
export const MASTER_LIMITER_SETTINGS = { threshold: -1.0, knee: 0.0, ratio: 20.0, attack: 0.003, release: 0.05 } as const;
export function applyMasterLimiter(limiter: DynamicsCompressorNode, ctx: BaseAudioContext): void {
  const t = ctx.currentTime;
  limiter.threshold.setValueAtTime(MASTER_LIMITER_SETTINGS.threshold, t);
  limiter.knee.setValueAtTime(MASTER_LIMITER_SETTINGS.knee, t);
  limiter.ratio.setValueAtTime(MASTER_LIMITER_SETTINGS.ratio, t);
  limiter.attack.setValueAtTime(MASTER_LIMITER_SETTINGS.attack, t);
  limiter.release.setValueAtTime(MASTER_LIMITER_SETTINGS.release, t);
}
export function createEngineAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
  if (!AudioContextClass) return null;
  return new AudioContextClass();
}
export function rampBusMute(
  gain: GainNode,
  ctx: BaseAudioContext,
  muted: boolean,
  restoreTo: number,
  fadeSec = 0.006
): void {
  const t = ctx.currentTime;
  try {
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), t);
    gain.gain.linearRampToValueAtTime(muted ? 0.0001 : Math.max(0.0001, restoreTo), t + fadeSec);
  } catch {
    try {
      gain.gain.value = muted ? 0.0001 : restoreTo;
    } catch {
      /* ignore */
    }
  }
}
