import { createSampleLoader, type SampleLoader } from "./sampleLoader";
import { browserSampleDecoder } from "./browserSampleGraph";
import { planSamplerSteps, scheduleSamplerSteps } from "./samplerSteps";
import type { SamplerVoice } from "./samplerVoice";
import { sampledAssetForLane } from "../data/sampledInstruments";
import { STEPS_PER_BEAT } from "../data/noteEvents";
import type { SampleAsset } from "../data/sampleCatalogue";
import type { SequencerPattern, SequencerTrack } from "../types/genre";
function stepSecondsFor(bpm: number | undefined): number {
  const tempo = bpm && bpm > 0 ? bpm : 120;
  return 60 / tempo / STEPS_PER_BEAT;
}
function passStepCount(pattern: Pick<SequencerPattern, "totalSteps" | "tracks">): number {
  const stated = pattern.totalSteps;
  if (typeof stated === "number" && stated > 0) return stated;
  return Math.max(0, ...(pattern.tracks ?? []).map((track) => track.steps?.length ?? 0));
}
export function samplerLanesOf(
  pattern: Pick<SequencerPattern, "tracks">
): { sourceTrackId: string; lane: SequencerTrack }[] {
  const lanes: { sourceTrackId: string; lane: SequencerTrack }[] = [];
  (pattern.tracks ?? []).forEach((track) => {
    if (!sampledAssetForLane(track)) return;
    lanes.push({ sourceTrackId: track.track_id ?? track.name ?? `lane-${lanes.length}`, lane: track });
  });
  return lanes;
}
export function audibleSamplerLanesOf(
  pattern: Pick<SequencerPattern, "tracks">,
  getTrackState: (index: number) => { mute?: boolean; solo?: boolean } | undefined,
  getTrackStates: () => readonly { mute?: boolean; solo?: boolean }[]
): { sourceTrackId: string; lane: SequencerTrack }[] {
  const states = getTrackStates();
  const anySolo = states.some((state) => state?.solo);
  const audible = (index: number): boolean => {
    const state = getTrackState(index) ?? states[index];
    if (state === undefined) return true;
    return !state.mute && !(anySolo && !state.solo);
  };
  const lanes: { sourceTrackId: string; lane: SequencerTrack }[] = [];
  (pattern.tracks ?? []).forEach((track, index) => {
    if (!sampledAssetForLane(track)) return;
    if (!audible(index)) return;
    lanes.push({ sourceTrackId: track.track_id ?? track.name ?? `lane-${lanes.length}`, lane: track });
  });
  return lanes;
}
export interface SamplerLaneEngine {
  audioContext: BaseAudioContext | null;
  musicDestination?: AudioNode | null;
  prepareSampledLanes?: (catalogue: readonly SampleAsset[]) => { stoodDown: number[]; problems: readonly string[] };
  onLoopWrap?: (wrapTimeSeconds: number) => void;
  getTrackState?: (index: number) => { mute?: boolean; solo?: boolean } | undefined;
  getTrackStates?: () => readonly { mute?: boolean; solo?: boolean }[];
}
export interface SamplerLane { sourceTrackId: string; lane: SequencerTrack; }
export interface SamplerLanePlayRequest { fromStep?: number; }
export interface SamplerLanePlayback { play(bpm: number, request?: SamplerLanePlayRequest): Promise<void>; stop(): number; readonly sounding: number; }
export interface SamplerLanePlaybackOptions {
  engine: SamplerLaneEngine;
  pattern: SequencerPattern;
  catalogue: readonly SampleAsset[];
  bpm: number;
  lanes?: readonly SamplerLane[];
  loaderFor?: (catalogue: readonly SampleAsset[], context: BaseAudioContext) => SampleLoader;
  loader?: SampleLoader;
  speak?: (catalogue: readonly SampleAsset[]) => void;
  onFirstPassProblems?: (problems: readonly string[]) => void;
  warn?: (message: string) => void;
}
export function createSamplerLanePlayback({
  engine,
  pattern,
  catalogue,
  bpm,
  lanes: givenLanes,
  loaderFor,
  loader,
  speak,
  onFirstPassProblems,
  warn,
}: SamplerLanePlaybackOptions): SamplerLanePlayback {
  const lanes =
    givenLanes ??
    (typeof engine.getTrackState === "function" && typeof engine.getTrackStates === "function"
      ? audibleSamplerLanesOf(
          pattern,
          (index) => engine.getTrackState!.call(engine, index),
          () => engine.getTrackStates!.call(engine)
        )
      : samplerLanesOf(pattern));
  const events = planSamplerSteps(lanes, { bpm });
  let voices: SamplerVoice[] = [];
  let generation = 0;
  let tail: ReturnType<typeof setTimeout> | null = null;
  let active = false;
  const previousLoopWrap = engine.onLoopWrap;
  let runLoader: SampleLoader | null = loader ?? null;
  let fromStep: number | undefined;
  let spokeThisRun = false;
  const clearTail = () => {
    if (tail !== null) {
      clearTimeout(tail);
      tail = null;
    }
  };
  const handleWrap = (wrapTimeSeconds: number): void => {
    previousLoopWrap?.(wrapTimeSeconds);
    if (!active) return;
    void place(wrapTimeSeconds).catch(() => undefined);
  };
  const place = async (startSeconds?: number): Promise<void> => {
    if (events.length === 0) return;
    const context = engine.audioContext;
    const destination = engine.musicDestination ?? null;
    if (context === null || destination === null) return;
    if (!spokeThisRun) {
      spokeThisRun = true;
      speak?.(catalogue);
    }
    if (runLoader === null) {
      runLoader = loaderFor ? loaderFor(catalogue, context) : createSampleLoader(browserSampleDecoder(context), catalogue);
    }
    const mine = generation;
    const report = await scheduleSamplerSteps(events, { context, destination, loader: runLoader, bpm, ...(startSeconds === undefined ? {} : { startSeconds }), ...(fromStep === undefined ? {} : { fromStep }) });
    for (const problem of report.problems) warn?.(`[sampled-instrument] ${problem}`);
    if (mine === generation) onFirstPassProblems?.(report.problems);
    if (mine !== generation) {
      for (const voice of report.voices) {
        try {
          voice.stop();
        } catch {
          /* a voice that never started is not an error */
        }
      }
      return;
    }
    voices.push(...report.voices);
  };
  return {
    async play(bpmFromCaller: number, request: SamplerLanePlayRequest = {}): Promise<void> {
      if (events.length === 0) return;
      if (engine.audioContext === null || (engine.musicDestination ?? null) === null) {
        warn?.("[sampled-instrument] recorded lanes were not sounded: the audio engine is not ready");
        return;
      }
      active = true;
      generation += 1;
      spokeThisRun = false;
      fromStep = request.fromStep && request.fromStep > 0 ? request.fromStep : undefined;
      clearTail();
      engine.onLoopWrap = handleWrap;
      await place();
      if (!active) return;
      clearTail();
      const tempo = bpmFromCaller && bpmFromCaller > 0 ? bpmFromCaller : bpm;
      const remainingSteps = Math.max(0, passStepCount(pattern) - (fromStep ?? 0));
      const pass = remainingSteps * stepSecondsFor(tempo);
      tail = setTimeout(() => {
        if (!active) return;
        fromStep = undefined;
        void place((engine.audioContext?.currentTime ?? 0) + pass).catch(() => undefined);
      }, Math.max(0, pass) * 1000);
    },
    stop(): number {
      active = false;
      generation += 1;
      clearTail();
      if (engine.onLoopWrap === handleWrap) engine.onLoopWrap = previousLoopWrap;
      const started = voices;
      voices = [];
      for (const voice of started) {
        try {
          voice.stop();
        } catch {
          // A voice that has already ended is not an error: stopping twice must not throw over the lane beside it.
        }
      }
      return started.length;
    },
    get sounding(): number {
      return voices.length;
    },
  };
}
