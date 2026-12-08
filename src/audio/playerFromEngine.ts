import type { ArrangementPlayer, ArrangementTransport, ArrangementTransportState } from "./playArrangementV2";
import type { SampleAsset } from "../data/sampleCatalogue";
import { browserSampleDecoder } from "./browserSampleGraph";
import { createSampleLoader, type SampleDecoder } from "./sampleLoader";
import { startSamplerNote, type SamplerVoice } from "./samplerVoice";
import { KeyswitchState } from "./sfz/keyswitch";
import { createSamplerLanePlayback, type SamplerLaneEngine, type SamplerLanePlayback } from "./samplerLanePlayback";
import type { AudioEngine } from "./AudioEngine";
import type { SequencerPattern } from "../types/genre";
export interface EngineAudioTap extends SamplerLaneEngine {
  setPattern?: (pattern: SequencerPattern, resetStates?: boolean) => void;
  play?: AudioEngine["play"];
  stop?: AudioEngine["stop"];
  pause?: AudioEngine["pause"];
  canReturnToStart?: AudioEngine["canReturnToStart"];
  setBpm?: AudioEngine["setBpm"];
  getCurrentStep?: AudioEngine["getCurrentStep"];
  getIsPlaying?: AudioEngine["getIsPlaying"];
  setOnStep?: AudioEngine["setOnStep"];
  setOnPlay?: AudioEngine["setOnPlay"];
  setOnStop?: AudioEngine["setOnStop"];
}
export interface PlayerDependencies {
  engine: EngineAudioTap;
  loadCatalogue: () => Promise<{ assets: readonly SampleAsset[] }>;
  decode?: SampleDecoder;
  fetchSfzText?: (url: string) => Promise<string>;
}
export function createArrangementPlayer({ engine, loadCatalogue, decode, fetchSfzText }: PlayerDependencies): ArrangementPlayer {
  const voices = new Map<number, SamplerVoice[]>();
  const MAX_VOICES_PER_NOTE = 8;
  const oneShotKeys = new Set<number>();
  const keyswitches = new Map<string, KeyswitchState>();
  const keyswitchByVoiceKey = new Map<number, KeyswitchState>();
  const keyswitchFor = (trackId: string | undefined, assetId: string): KeyswitchState => {
    const key = trackId ?? `asset:${assetId}`;
    const existing = keyswitches.get(key);
    if (existing) return existing;
    const created = new KeyswitchState();
    keyswitches.set(key, created);
    return created;
  };
  let recorded: SamplerLanePlayback | null = null;
  let pausedAtStep: number | null = null;
  const soundingByGroup = new Map<number, Set<SamplerVoice>>();
  const rememberGroup = (group: number | undefined, voice: SamplerVoice) => {
    if (group === undefined) return;
    const set = soundingByGroup.get(group) ?? new Set<SamplerVoice>();
    set.add(voice);
    soundingByGroup.set(group, set);
  };
  const choke = (group: number | undefined): number => {
    if (group === undefined) return 0;
    const set = soundingByGroup.get(group);
    if (!set) return 0;
    let stopped = 0;
    for (const voice of set) {
      try {
        voice.fadeOut();
        stopped += 1;
      } catch {
        // A voice that has already ended is not an error: `stop()` is idempotent in intent, and a choke that throws would silence the note that caused it.
      }
    }
    set.clear();
    return stopped;
  };
  const audition = async ({ assetId, midi, trackId, gainDb }: { assetId: string; midi: number; trackId?: string; gainDb?: number }) => {
    const keyswitch = keyswitchFor(trackId, assetId);
    keyswitchByVoiceKey.set(keyFor(trackId, midi), keyswitch);
    keyswitch.noteOn(midi, DEFAULT_AUDITION_VELOCITY);
    if (engine.audioContext === null || engine.musicDestination == null) {
      return { ok: false as const, reason: "audio engine is not ready" };
    }
    const destination = engine.musicDestination;
    const context = engine.audioContext;
    if (context.state !== "running") {
      const resumable = context as BaseAudioContext & { resume?: () => Promise<void> };
      if (typeof resumable.resume === "function") {
        try {
          await resumable.resume();
        } catch {
          // The refusal is reported below, by reading the state rather than by trusting the exception.
        }
      }
      const stateAfterResume: string = context.state;
      if (stateAfterResume !== "running") {
        return { ok: false as const, reason: "the browser has not allowed audio to start — tap the screen or press play once, then play a key" };
      }
    }
    const { assets } = await loadCatalogue();
    const loader = createSampleLoader(decode ?? browserSampleDecoder(engine.audioContext), assets, fetchSfzText);
    try {
      const note = await loader.loadNote(assetId, midi, { keyswitch });
      choke(note.group);
      const key = keyFor(trackId, midi);
      const cap = note.notePolyphony ?? MAX_VOICES_PER_NOTE;
      const sounding = (voices.get(key) ?? []).filter((voice) => !voice.ended);
      if (sounding.length >= cap) {
        return { ok: false as const, reason: `note_polyphony=${cap} is already sounding for this note` };
      }
      const controllerGainDb = note.gainScale === undefined ? 0 : 20 * Math.log10(Math.max(note.gainScale, 1e-6));
      const startGainDb = (gainDb ?? 0) + controllerGainDb;
      const voice = startSamplerNote({ context: engine.audioContext, destination, buffer: note.buffer, ratio: note.ratio, ...(startGainDb === 0 ? {} : { gainDb: startGainDb }) });
      rememberGroup(note.offBy, voice);
      if (note.oneShot) oneShotKeys.add(key);
      else oneShotKeys.delete(key);
      sounding.push(voice);
      voices.set(key, sounding);
      return {
        ok: true as const,
        ratio: note.ratio,
        samplePath: note.samplePath,
        ...(note.switchState === undefined ? {} : { switchState: note.switchState }),
        ...(note.switchLabel === undefined ? {} : { switchLabel: note.switchLabel }),
      };
    } catch (error) {
      return { ok: false as const, reason: error instanceof Error ? error.message : String(error) };
    }
  };
  const stopScheduled = (): number => {
    const stopped = recorded?.stop() ?? 0;
    recorded = null;
    return stopped;
  };
  const stopTransport = (): number => {
    pausedAtStep = null;
    const stopped = stopScheduled();
    const canStop = engine.canReturnToStart?.() ?? (engine.getIsPlaying?.() !== false);
    if (canStop) engine.stop?.();
    return stopped;
  };
  const pauseTransport = (): number => {
    const stopped = stopScheduled();
    if (engine.pause) {
      pausedAtStep = engine.getCurrentStep?.() ?? 0;
      engine.pause();
    } else {
      pausedAtStep = null;
      if (engine.getIsPlaying?.() !== false) engine.stop?.();
    }
    return stopped;
  };
  const transportListeners = new Set<(state: ArrangementTransportState) => void>();
  let transportWired = false;
  const reportTransport = (state: ArrangementTransportState): void => {
    for (const listener of transportListeners) {
      try {
        listener(state);
      } catch {
        // A listener must never be able to stop the transport's step callback — the same rule `playheadBus` states.
      }
    }
  };
  const wireTransport = (): void => {
    if (transportWired) return;
    transportWired = true;
    engine.setOnStep?.((info) => reportTransport({ step: info.step, playing: true }));
    engine.setOnPlay?.(() => reportTransport({ step: engine.getCurrentStep?.() ?? 0, playing: true }));
    engine.setOnStop?.(() => reportTransport({ step: engine.getCurrentStep?.() ?? 0, playing: false }));
  };
  const unwireTransport = (): void => {
    if (!transportWired) return;
    transportWired = false;
    engine.setOnStep?.(() => undefined);
    engine.setOnPlay?.(() => undefined);
    engine.setOnStop?.(() => undefined);
  };
  const transport: ArrangementTransport = {
    read: () => ({ step: engine.getCurrentStep?.() ?? 0, playing: engine.getIsPlaying?.() ?? false }),
    subscribe: (listener) => {
      transportListeners.add(listener);
      wireTransport();
      return () => {
        transportListeners.delete(listener);
        if (transportListeners.size === 0) unwireTransport();
      };
    },
  };
  return {
    async play({ pattern, samplerLanes, bpm }) {
      if (engine.audioContext === null || engine.musicDestination === null) {
        // eslint-disable-next-line no-console -- the same shape the transport uses when the engine is not ready
        console.warn("audio engine is not ready; nothing was played");
        return { planned: 0, reason: "audio engine is not ready" };
      }
      if (!engine.setPattern || !engine.play) {
        // eslint-disable-next-line no-console -- the same shape the transport uses when the engine is not ready
        console.warn("audio engine has no transport; the arrangement was not played");
        return { planned: 0, reason: "audio engine has no transport" };
      }
      engine.setBpm?.(bpm);
      engine.setPattern(pattern);
      const resumeFrom = pausedAtStep;
      pausedAtStep = null;
      if (resumeFrom === null) {
        stopTransport();
      } else {
        stopScheduled();
      }
      await engine.play();
      let problem: string | undefined;
      let servedProblem: string | undefined;
      if (samplerLanes.length > 0) {
        let assets: readonly SampleAsset[] = [];
        try {
          assets = (await loadCatalogue()).assets;
        } catch (error) {
          problem = `sampler notes were not resolved: catalogue unavailable (${error instanceof Error ? error.message : String(error)})`;
          // eslint-disable-next-line no-console -- the same shape the transport uses when the catalogue is unavailable
          console.warn("catalogue unavailable; the arrangement's sampler steps are silent", error);
        }
        if (assets.length > 0) {
          const playback = createSamplerLanePlayback({
            engine,
            pattern,
            catalogue: assets,
            bpm,
            lanes: samplerLanes,
            loaderFor: (catalogue, context) =>
              createSampleLoader(decode ?? browserSampleDecoder(context), catalogue, fetchSfzText),
            speak: (catalogue) => {
              const prepared = engine.prepareSampledLanes?.(catalogue) ?? { stoodDown: [], problems: [] };
              servedProblem = prepared.problems.length > 0 ? prepared.problems.join("; ") : undefined;
            },
            onFirstPassProblems: (problems) => {
              const reasons = [...problems, ...(servedProblem === undefined ? [] : [servedProblem])];
              problem = reasons.length > 0 ? reasons.join("; ") : undefined;
            },
            warn: (message) => {
              // eslint-disable-next-line no-console -- the same prefix and shape `useTransportActions` reports sampler problems with
              console.warn(message);
            },
          });
          recorded = playback;
          await playback.play(bpm, resumeFrom === null ? {} : { fromStep: resumeFrom });
          if (recorded !== playback) playback.stop();
        }
      }
      const planned = pattern.tracks.reduce((total, lane) => total + lane.steps.filter((value) => value !== 0).length, 0);
      return problem === undefined ? { planned } : { planned, problem };
    },
    stop: stopTransport,
    pause: pauseTransport,
    transport,
    audition,
    releaseNote({ trackId, midi }) {
      keyswitchByVoiceKey.get(keyFor(trackId, midi))?.noteOff(midi);
      const key = keyFor(trackId, midi);
      if (oneShotKeys.has(key)) return 0;
      const list = voices.get(key);
      if (!list) return 0;
      voices.delete(key);
      for (const voice of list) voice.stop();
      return list.length;
    },
  };
}
const DEFAULT_AUDITION_VELOCITY = 100;
function keyFor(trackId: string | undefined, midi: number): number {
  const track = trackId ?? "";
  let hash = midi;
  for (let index = 0; index < track.length; index += 1) hash = (hash * 31 + track.charCodeAt(index)) % 2 ** 31;
  return hash;
}
