export interface SamplerVoiceInput {
  context: BaseAudioContext;
  destination: AudioNode;
  buffer: AudioBuffer;
  ratio: number;
  whenSeconds?: number;
  gainDb?: number;
  pan?: number;
  seconds?: number;
  loopMode?: "loop_continuous" | "loop_sustain";
  loopStartFrames?: number;
  loopEndFrames?: number;
  releaseSeconds?: number;
}
export function samplerReleaseSeconds(seconds: number | undefined, recordingSeconds: number): number | undefined {
  if (seconds === undefined) return undefined;
  if (!(seconds < recordingSeconds)) return undefined;
  return DEFAULT_SAMPLER_RELEASE_SECONDS;
}
const CHOKE_FADE_SECONDS = 0.05;
const CHOKE_FADE_TAIL_SECONDS = 0.005;
export const MIN_RELEASE_SECONDS = 0.25;
export const DEFAULT_SAMPLER_RELEASE_SECONDS = MIN_RELEASE_SECONDS;
export interface SamplerVoice {
  stop(whenSeconds?: number): void;
  takeOver(input: SamplerVoiceTakeOverInput): boolean;
  fadeOut(seconds?: number): void;
  ratio: number;
  currentRatio: number;
  looping: boolean;
  ended: boolean;
}
export interface SamplerVoiceTakeOverInput { ratio: number; atSeconds: number; endsAtSeconds: number; releaseSeconds?: number; glideSeconds?: number; }
export function startSamplerNote({
  context,
  destination,
  buffer,
  ratio,
  whenSeconds,
  gainDb = 0,
  pan = 0,
  seconds,
  loopMode,
  loopStartFrames,
  loopEndFrames,
  releaseSeconds,
}: SamplerVoiceInput): SamplerVoice {
  const source = context.createBufferSource();
  source.buffer = buffer;
  const safeRatio = Number.isFinite(ratio) && ratio > 0 ? ratio : 1;
  source.playbackRate.value = safeRatio;
  const loopStartSeconds = Math.max(0, (loopStartFrames ?? 0) / buffer.sampleRate);
  const loopEndSeconds = Math.max(0, (loopEndFrames ?? buffer.length) / buffer.sampleRate);
  const looping =
    (loopMode === "loop_continuous" || loopMode === "loop_sustain") &&
    Number.isFinite(loopStartSeconds) &&
    Number.isFinite(loopEndSeconds) &&
    loopEndSeconds > loopStartSeconds;
  if (looping) {
    source.loop = true;
    source.loopStart = loopStartSeconds;
    source.loopEnd = loopEndSeconds;
  }
  const gain = context.createGain();
  const levelGain = Math.pow(10, gainDb / 20);
  gain.gain.value = levelGain;
  const panned = Number.isFinite(pan) && pan !== 0;
  if (panned) {
    const panner = context.createStereoPanner();
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    source.connect(gain).connect(panner).connect(destination);
  } else {
    source.connect(gain).connect(destination);
  }
  const startedAt = whenSeconds ?? context.currentTime;
  const release =
    releaseSeconds !== undefined && Number.isFinite(releaseSeconds) && releaseSeconds > 0 && seconds !== undefined && Number.isFinite(seconds)
      ? releaseSeconds
      : undefined;
  const releaseWindow = release !== undefined && seconds !== undefined ? Math.min(release, seconds * 0.4) : undefined;
  let releaseScheduled = false;
  let releaseShape: { start: number; end: number; level: number } | undefined;
  let currentRatio = safeRatio;
  const extendable = looping || releaseWindow !== undefined || seconds === undefined;
  if (looping && seconds !== undefined) {
    source.start(startedAt);
    source.stop(startedAt + seconds);
  } else if (releaseWindow !== undefined && seconds !== undefined) {
    source.start(startedAt);
    const rampStart = Math.max(startedAt, startedAt + seconds - releaseWindow);
    gain.gain.setValueAtTime(levelGain, rampStart);
    gain.gain.linearRampToValueAtTime(0, startedAt + seconds);
    source.stop(startedAt + seconds + CHOKE_FADE_TAIL_SECONDS);
    releaseShape = { start: rampStart, end: startedAt + seconds, level: levelGain };
    releaseScheduled = true;
  } else if (seconds === undefined) source.start(startedAt);
  else source.start(startedAt, 0, seconds);
  const levelAt = (time: number): number => {
    const shape = releaseShape;
    if (!shape || time <= shape.start) return levelGain;
    if (time >= shape.end) return 0;
    return shape.level * ((shape.end - time) / (shape.end - shape.start));
  };
  const voice: SamplerVoice = {
    ratio: safeRatio,
    get currentRatio() {
      return currentRatio;
    },
    looping,
    ended: false,
    takeOver({ ratio: nextRatio, atSeconds, endsAtSeconds, releaseSeconds: takeOverRelease, glideSeconds = 0 }): boolean {
      if (!extendable || voice.ended) return false;
      if (!Number.isFinite(atSeconds) || !Number.isFinite(endsAtSeconds) || endsAtSeconds <= atSeconds) return false;
      const at = Math.max(0, atSeconds);
      try {
        const safe = Number.isFinite(nextRatio) && nextRatio > 0 ? nextRatio : currentRatio;
        source.playbackRate.cancelScheduledValues(at);
        source.playbackRate.setValueAtTime(currentRatio, at);
        if (glideSeconds > 0) source.playbackRate.linearRampToValueAtTime(safe, at + glideSeconds);
        else source.playbackRate.setValueAtTime(safe, at);
        currentRatio = safe;
        const held = levelAt(at);
        gain.gain.cancelScheduledValues(at);
        gain.gain.setValueAtTime(held, at);
        releaseShape = undefined;
        releaseScheduled = false;
        if (takeOverRelease !== undefined && Number.isFinite(takeOverRelease) && takeOverRelease > 0) {
          const window = Math.min(takeOverRelease, (endsAtSeconds - at) * 0.4);
          if (window > 0) {
            const rampStart = Math.max(at, endsAtSeconds - window);
            gain.gain.setValueAtTime(held, rampStart);
            gain.gain.linearRampToValueAtTime(0, endsAtSeconds);
            releaseShape = { start: rampStart, end: endsAtSeconds, level: held };
            releaseScheduled = true;
          }
        }
        source.stop(endsAtSeconds + CHOKE_FADE_TAIL_SECONDS);
        voice.ended = false;
        return true;
      } catch {
        return false;
      }
    },
    fadeOut(seconds = CHOKE_FADE_SECONDS) {
      try {
        const now = context.currentTime;
        const value = gain.gain.value;
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(value, now);
        gain.gain.linearRampToValueAtTime(0, now + seconds);
        source.stop(now + seconds + CHOKE_FADE_TAIL_SECONDS);
        voice.ended = true;
      } catch {
        // A closed context, or a source that never started: a choke must never be able to throw into the caller that is starting the next note.
      }
    },
    stop(when) {
      try {
        if (releaseScheduled) {
          voice.ended = true;
          return;
        }
        if (looping && loopMode === "loop_sustain") source.loop = false;
        source.stop(when);
        voice.ended = true;
      } catch {
        // A source that never started, or one already stopped: both are states a caller may reach by pressing and releasing fast, and neither is worth an exception in a key handler.
      }
    },
  };
  if ("onended" in source) {
    (source as AudioBufferSourceNode).onended = () => {
      voice.ended = true;
    };
  }
  return voice;
}
