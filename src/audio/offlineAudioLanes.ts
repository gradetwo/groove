import type { SequencerPattern, SequencerTrack } from "../types/genre";
import { SAMPLE_CATALOGUE, findSampleAsset, sampleReferenceProblem } from "../data/sampleCatalogue";
import type { SampleAsset } from "../data/sampleCatalogue";
import { isSampledLane, sampledAssetForLane, sampledDrumVoicingForLane } from "../data/sampledInstruments";
import { programForIdentity } from "../data/stringTechniques";
import type { StringTechnique } from "../data/stringTechniques";
import { stepTiming } from "../data/tempoMap";
import type { TempoPoint } from "../data/tempoMap";
import { stepDuration } from "../data/noteLayer";
import { deriveTrackStates } from "./trackStates";
import type { SampleLoader, LoadedNote } from "./sampleLoader";
import { planLegatoJoins, type LegatoJoinMark, type LegatoJoinReading } from "./legatoJoin";
import type { LegatoVoiceReading } from "./legatoVoices";
export function isAudioLane(track: { track_id?: string } | null | undefined): boolean {
  return (track?.track_id ?? "").toLowerCase() === "audio";
}
export interface OfflineAudioLaneRef { trackIndex: number; track_id: string; laneId?: string; name: string; }
export interface OfflineAudioLaneEvent extends OfflineAudioLaneRef {
  assetId: string;
  pitch?: number;
  atSeconds: number;
  seconds?: number;
  gainDb: number;
  pan?: number;
  technique?: StringTechnique;
  voiceRank?: number;
  legato?: LegatoJoinMark;
  handedOn?: boolean;
}
export interface OfflineAudioLaneProblem extends OfflineAudioLaneRef { assetId?: string; reason: string; }
export interface OfflineAudioLanePlan {
  events: OfflineAudioLaneEvent[];
  lanes: OfflineAudioLaneRef[];
  problems: OfflineAudioLaneProblem[];
  legato?: LegatoJoinReading;
}
export interface OfflineAudioLanePlanOptions {
  bpm?: number;
  tempoTrack?: readonly TempoPoint[];
  totalSteps?: number;
  stemTrackIdx?: number;
  stepSpan?: number;
  stepOffset?: number;
  timeOffsetSec?: number;
  silencedTrackIndexes?: readonly number[];
}
function laneGainDb(track: SequencerTrack): number {
  const volume = track.volume;
  if (typeof volume !== "number" || !Number.isFinite(volume) || volume <= 0) return 0;
  return 20 * Math.log10(Math.min(2, volume));
}
function noteSeconds(track: SequencerTrack, step: number, timing: { lengthAt: (step: number) => number }): number {
  return stepDuration(track, step) * timing.lengthAt(step);
}
function pitchedSteps(track: SequencerTrack, fallbackPitch?: number): Array<{ step: number; pitch: number }> {
  const notes: Array<{ step: number; pitch: number }> = [];
  (track.steps ?? []).forEach((value, step) => {
    if (!value) return;
    const stack = track.pitches?.[step];
    if (Array.isArray(stack) && stack.length > 0) {
      for (const pitch of stack) if (typeof pitch === "number" && pitch > 0) notes.push({ step, pitch });
      return;
    }
    const pitch = track.pitch?.[step];
    if (typeof pitch === "number" && pitch > 0) notes.push({ step, pitch });
    /**
     * ⭐ **A drum lane's step carries no pitch — its role supplies one.**
     *
     * `kick`, `snare`, `hihat` and `percussion` are one instrument each, so the genre data writes `steps` and `velocity`
     * and no `pitch` column at all. The note comes from `src/audio/drumRoles.ts` (General MIDI Percussion, the map the
     * library itself is written in), and the caller passes it here once it has resolved the lane to a kit. Without it
     * this function returns nothing for a drum lane and the planner reports "an instrument, and the lane has no pitched
     * steps" — a true sentence about a lane that is not missing anything, which is how the drum half of the catalogue
     * stayed unreachable while the melodic half played.
     *
     * A lane that *does* write a `pitch` keeps it: the fallback is a **fallback**, so a pattern that deliberately
     * places a hit on another pad still plays that pad.
     */
    else if (fallbackPitch !== undefined) notes.push({ step, pitch: fallbackPitch });
  });
  return notes;
}
function silencedFromPattern(tracks: readonly SequencerTrack[]): Set<number> {
  const states = deriveTrackStates({ tracks: [...tracks] });
  const anySolo = states.some((state) => state.solo);
  const silenced = new Set<number>();
  states.forEach((state, index) => {
    if (state.mute || (anySolo && !state.solo)) silenced.add(index);
  });
  return silenced;
}
export function planOfflineAudioLanes(
  pattern: Pick<SequencerPattern, "tracks" | "bpm" | "totalSteps">,
  catalogue: readonly SampleAsset[] = SAMPLE_CATALOGUE,
  options: OfflineAudioLanePlanOptions = {}
): OfflineAudioLanePlan {
  const tracks = pattern.tracks ?? [];
  const events: OfflineAudioLaneEvent[] = [];
  const lanes: OfflineAudioLaneRef[] = [];
  const problems: OfflineAudioLaneProblem[] = [];
  const silenced = options.silencedTrackIndexes ? new Set(options.silencedTrackIndexes) : silencedFromPattern(tracks);
  const bpm = options.bpm ?? pattern.bpm ?? 120;
  const totalSteps =
    options.totalSteps ??
    pattern.totalSteps ??
    Math.max(16, tracks.reduce((longest, track) => Math.max(longest, track.steps?.length ?? 0), 0));
  const stepOffset = Math.max(0, Math.floor(options.stepOffset ?? 0));
  const stepSpan = Math.max(0, Math.floor(options.stepSpan ?? totalSteps));
  const timeOffsetSec = Number.isFinite(options.timeOffsetSec) ? (options.timeOffsetSec as number) : 0;
  const inRange = (step: number): boolean => step >= stepOffset && step < stepOffset + stepSpan;
  const timing = stepTiming({ bpm, tempoTrack: options.tempoTrack ? [...options.tempoTrack] : undefined }, Math.max(totalSteps, stepOffset + stepSpan));
  const lastTimedStep = timing.starts.length - 1;
  for (let trackIndex = 0; trackIndex < tracks.length; trackIndex += 1) {
    const track = tracks[trackIndex]!;
    if (!isAudioLane(track) && !isSampledLane(track)) continue;
    if (options.stemTrackIdx !== undefined && options.stemTrackIdx !== trackIndex) continue;
    const ref: OfflineAudioLaneRef = { trackIndex, track_id: track.track_id, ...(track.laneId ? { laneId: track.laneId } : {}), name: track.name };
    if (silenced.has(trackIndex)) {
      const state = deriveTrackStates({ tracks: [...tracks] })[trackIndex];
      const why = state?.mute ? "the lane is muted" : "another track is soloed, so this lane is soloed out";
      problems.push({ ...ref, ...(track.sample?.assetId ? { assetId: track.sample.assetId } : {}), reason: `${why}, so it is not in the render` });
      continue;
    }
    const problem = sampleReferenceProblem(track, catalogue);
    if (problem) {
      problems.push({ ...ref, ...(sampledAssetForLane(track) ? { assetId: sampledAssetForLane(track)! } : {}), reason: problem });
      continue;
    }
    const assetId = sampledAssetForLane(track)!;
    const asset = findSampleAsset(assetId, catalogue)!;
    const gainDb = laneGainDb(track);
    const pan = typeof track.pan === "number" && Number.isFinite(track.pan) ? Math.max(-1, Math.min(1, track.pan)) : undefined;
    const technique = programForIdentity(track.instrument ?? "")?.technique;
    if (asset.sfz) {
      const drumNote = sampledDrumVoicingForLane(track)?.note;
      const notes = pitchedSteps(track, drumNote);
      if (notes.length === 0) {
        problems.push({
          ...ref,
          assetId,
          reason: `"${assetId}" is an instrument, and the lane has no pitched steps, so there is no note to resolve from it`,
        });
        continue;
      }
      let planned = 0;
      for (const { step, pitch } of notes) {
        if (!inRange(step)) continue;
        events.push({
          ...ref,
          assetId,
          pitch,
          atSeconds: (timing.starts[Math.min(step, lastTimedStep)] ?? 0) - timeOffsetSec,
          seconds: noteSeconds(track, step, timing),
          gainDb,
          ...(pan === undefined ? {} : { pan }),
          ...(technique === undefined ? {} : { technique }),
        });
        planned += 1;
      }
      if (planned === 0) continue;
      lanes.push(ref);
      continue;
    }
    if (!inRange(0)) continue;
    events.push({ ...ref, assetId, atSeconds: 0 - timeOffsetSec, gainDb, ...(pan === undefined ? {} : { pan }) });
    lanes.push(ref);
  }
  const joined = planLegatoJoins(events);
  return { events: joined.events, lanes, problems, ...(joined.reading.lanes.length > 0 ? { legato: joined.reading } : {}) };
}
export interface OfflineAudioLaneSink {
  start(buffer: AudioBuffer, event: OfflineAudioLaneEvent, ratio: number, note?: LoadedNote): void;
  legatoReading?(): LegatoVoiceReading;
}
export interface OfflineAudioLaneReport {
  lanes: OfflineAudioLaneRef[];
  events: number;
  problems: OfflineAudioLaneProblem[];
  catalogueProblem?: string;
  legato?: { planned: LegatoJoinReading; voices?: LegatoVoiceReading };
}
export interface OfflineAudioLaneScheduleInput {
  pattern: Pick<SequencerPattern, "tracks" | "bpm" | "totalSteps">;
  loader: SampleLoader;
  sink: OfflineAudioLaneSink;
  catalogue?: readonly SampleAsset[];
  catalogueProblem?: string;
  bpm?: number;
  tempoTrack?: readonly TempoPoint[];
  totalSteps?: number;
  stepSpan?: number;
  stepOffset?: number;
  timeOffsetSec?: number;
  stemTrackIdx?: number;
  silencedTrackIndexes?: readonly number[];
}
export interface OfflineAudioLanePreparation { loaded: number; total: number; ready: boolean; empty: boolean; problems: string[]; }
export interface PrepareOfflineAudioLanesInput {
  pattern: Pick<SequencerPattern, "tracks" | "bpm" | "totalSteps">;
  loader: SampleLoader;
  catalogue?: readonly SampleAsset[];
  bpm?: number;
  tempoTrack?: readonly TempoPoint[];
  totalSteps?: number;
  stepSpan?: number;
  stepOffset?: number;
  timeOffsetSec?: number;
  stemTrackIdx?: number;
  silencedTrackIndexes?: readonly number[];
  onProgress?: (progress: { loaded: number; total: number }) => void;
}
function recordingKey(event: Pick<OfflineAudioLaneEvent, "assetId" | "pitch" | "technique">): string {
  return `${event.assetId}\u0000${event.pitch ?? ""}\u0000${event.technique ?? ""}`;
}
export async function prepareOfflineAudioLanes(input: PrepareOfflineAudioLanesInput): Promise<OfflineAudioLanePreparation> {
  const plan = planOfflineAudioLanes(input.pattern, input.catalogue ?? SAMPLE_CATALOGUE, {
    ...(input.bpm === undefined ? {} : { bpm: input.bpm }),
    ...(input.tempoTrack === undefined ? {} : { tempoTrack: input.tempoTrack }),
    ...(input.totalSteps === undefined ? {} : { totalSteps: input.totalSteps }),
    ...(input.stepSpan === undefined ? {} : { stepSpan: input.stepSpan }),
    ...(input.stepOffset === undefined ? {} : { stepOffset: input.stepOffset }),
    ...(input.timeOffsetSec === undefined ? {} : { timeOffsetSec: input.timeOffsetSec }),
    ...(input.stemTrackIdx === undefined ? {} : { stemTrackIdx: input.stemTrackIdx }),
    ...(input.silencedTrackIndexes === undefined ? {} : { silencedTrackIndexes: input.silencedTrackIndexes }),
  });
  const wanted = new Map<string, OfflineAudioLaneEvent>();
  for (const event of plan.events) {
    const key = recordingKey(event);
    if (!wanted.has(key)) wanted.set(key, event);
  }
  const problems = [...plan.problems.map((problem) => (problem.assetId ? `${problem.assetId}: ${problem.reason}` : problem.reason))];
  let loaded = 0;
  const total = wanted.size;
  input.onProgress?.({ loaded, total });
  const events = [...wanted.values()];
  const WARM_UP_CONCURRENCY = 6;
  let cursor = 0;
  const loadOne = async (event: OfflineAudioLaneEvent): Promise<void> => {
    try {
      if (event.pitch === undefined) {
        await input.loader.load(event.assetId);
      } else {
        await input.loader.loadNote(event.assetId, event.pitch, event.technique === undefined ? undefined : { technique: event.technique });
      }
      loaded += 1;
    } catch (error) {
      problems.push(`${event.assetId}${event.pitch === undefined ? "" : ` note ${event.pitch}`}: ${error instanceof Error ? error.message : String(error)}`);
    }
    input.onProgress?.({ loaded, total });
  };
  const workers = Array.from({ length: Math.min(WARM_UP_CONCURRENCY, events.length) }, async () => {
    while (cursor < events.length) {
      const event = events[cursor]!;
      cursor += 1;
      await loadOne(event);
    }
  });
  await Promise.all(workers);
  return { loaded, total, ready: problems.length === 0, empty: total === 0, problems };
}
export async function scheduleOfflineAudioLanes(input: OfflineAudioLaneScheduleInput): Promise<OfflineAudioLaneReport> {
  const plan = planOfflineAudioLanes(input.pattern, input.catalogue ?? SAMPLE_CATALOGUE, {
    ...(input.bpm === undefined ? {} : { bpm: input.bpm }),
    ...(input.tempoTrack === undefined ? {} : { tempoTrack: input.tempoTrack }),
    ...(input.totalSteps === undefined ? {} : { totalSteps: input.totalSteps }),
    ...(input.stepSpan === undefined ? {} : { stepSpan: input.stepSpan }),
    ...(input.stepOffset === undefined ? {} : { stepOffset: input.stepOffset }),
    ...(input.timeOffsetSec === undefined ? {} : { timeOffsetSec: input.timeOffsetSec }),
    ...(input.stemTrackIdx === undefined ? {} : { stemTrackIdx: input.stemTrackIdx }),
    ...(input.silencedTrackIndexes === undefined ? {} : { silencedTrackIndexes: input.silencedTrackIndexes }),
  });
  const problems: OfflineAudioLaneProblem[] = [...plan.problems];
  const reported = new Set(problems.map((problem) => `${problem.trackIndex}::${problem.reason}`));
  const started = new Set<number>();
  let events = 0;
  for (const event of plan.events) {
    try {
      if (event.pitch === undefined) {
        const buffer = await input.loader.load(event.assetId);
        input.sink.start(buffer, event, 1);
      } else {
        const note = await input.loader.loadNote(event.assetId, event.pitch, event.technique === undefined ? undefined : { technique: event.technique });
        input.sink.start(note.buffer, event, note.ratio, note);
      }
      events += 1;
      started.add(event.trackIndex);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      const key = `${event.trackIndex}::${reason}`;
      if (reported.has(key)) continue;
      reported.add(key);
      problems.push({ trackIndex: event.trackIndex, track_id: event.track_id, ...(event.laneId ? { laneId: event.laneId } : {}), name: event.name, assetId: event.assetId, reason });
    }
  }
  const rendered = plan.lanes.filter((lane) => started.has(lane.trackIndex));
  const voices = input.sink.legatoReading?.();
  return {
    lanes: rendered,
    events,
    problems,
    ...(plan.legato ? { legato: { planned: plan.legato, ...(voices ? { voices } : {}) } } : {}),
    ...(input.catalogueProblem ? { catalogueProblem: input.catalogueProblem } : {}),
  };
}
