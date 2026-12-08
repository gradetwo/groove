import type { SequencerPattern, SequencerTrack } from "../types/genre";
import type { ArrangementV2, NoteEvent, TrackV2 } from "../types/arrangementV2";
import { clampForParameter, isInsertParameter, samplePerStep, type AutomationParameter } from "./automation";
import { STEPS_PER_BAR, STEP_BEATS, stepsFromNotes, stackFromNotes, stepCountFor, stepsPerBarFor } from "./noteEvents";
import { requireTrackKind } from "./arrangementEdits";
import { applyInsertPatch, resolveTrackInsertForGenre } from "./genreInsert";
import { sampledAssetForLane } from "./sampledInstruments";
import { flattenSong } from "./songFlatten";
import type { Song } from "../types/song";
import type { FlattenedSong } from "./songFlatten";
export type NotesByTrack = Record<string, NoteEvent[] | undefined>;
const ROLE_BY_KIND: Record<Exclude<TrackV2["kind"], "folder">, SequencerTrack["track_id"]> = { drumkit: "kick", synth: "lead", sampler: "audio", fx: "fx" };
export function laneRoleForTrack(track: TrackV2): SequencerTrack["track_id"] | undefined {
  const kind = requireTrackKind(track.kind as string, track.name);
  if (kind === "folder") return undefined;
  return (track.fromTrackId ?? ROLE_BY_KIND[kind]) as SequencerTrack["track_id"];
}
export function laneInstrumentForTrack(track: TrackV2): string {
  return requireTrackKind(track.kind as string, track.name) === "sampler" ? "sampler" : track.instrument ?? "synth";
}
function automatedValueSteps(track: TrackV2, parameter: AutomationParameter, stepCount: number): number[] | null {
  const points = track.automation?.find((lane) => lane.parameter === parameter)?.points;
  if (!points || points.length === 0) return null;
  const raw = samplePerStep(points, stepCount, STEP_BEATS);
  return parameter === "gainDb" ? raw.map(gainDbToLinear) : raw.map((value) => clampForParameter(parameter, value));
}
function laneParametersOf(track: TrackV2): AutomationParameter[] {
  return (track.automation ?? []).map((lane) => lane.parameter);
}
function automatedSteps(track: TrackV2, stepCount: number): { volumeByStep?: number[]; panByStep?: number[]; sendAByStep?: number[]; sendBByStep?: number[]; insertByStep?: Record<string, number[]>; } {
  const out: { volumeByStep?: number[]; panByStep?: number[]; sendAByStep?: number[]; sendBByStep?: number[]; insertByStep?: Record<string, number[]>; } = {};
  const keys = { gainDb: "volumeByStep", pan: "panByStep", sendA: "sendAByStep", sendB: "sendBByStep" } as const;
  for (const parameter of Object.keys(keys) as Array<keyof typeof keys>) {
    const perStep = automatedValueSteps(track, parameter, stepCount);
    if (perStep !== null) out[keys[parameter]] = perStep;
  }
  const insert: Record<string, number[]> = {};
  for (const parameter of laneParametersOf(track)) {
    if (!isInsertParameter(parameter)) continue;
    const perStep = automatedValueSteps(track, parameter, stepCount);
    if (perStep !== null) insert[parameter] = perStep;
  }
  if (Object.keys(insert).length > 0) out.insertByStep = insert;
  return out;
}
function gainDbToLinear(gainDb: number): number {
  return Math.min(2, Math.max(0, Math.pow(10, gainDb / 20)));
}
export interface CompiledLane { track: SequencerTrack; sourceTrackId: string; steps: number[]; pitches: number[]; }
function compiledOrNotes(arrangement: ArrangementV2, notesOrCompiled: NotesByTrack | readonly CompiledLane[]): readonly CompiledLane[] {
  return Array.isArray(notesOrCompiled) ? notesOrCompiled : compileArrangementToLanes(arrangement, notesOrCompiled as NotesByTrack);
}
export function compileArrangementToLanes(arrangement: ArrangementV2, notes: NotesByTrack = {}): CompiledLane[] {
  const compiled: CompiledLane[] = [];
  for (const track of arrangement.tracks) {
    const role = laneRoleForTrack(track);
    if (role === undefined) continue;
    const trackId = role;
    const notesForTrack = notes[track.id] ?? [];
    const stepCount = stepCountFor(notesForTrack, arrangement.bars, stepsPerBarFor(arrangement.timeSignature));
    const { steps, pitches } = stepsFromNotes(notesForTrack, stepCount);
    const stack = stackFromNotes(notesForTrack, stepCount);
    const laneGate = gateFromNotes(notesForTrack, stepCount);
    compiled.push({
      sourceTrackId: track.id,
      steps,
      pitches,
      track: {
        track_id: trackId,
        name: track.name,
        instrument: laneInstrumentForTrack(track),
        steps,
        ...(pitches.some((value) => value !== 0) ? { pitch: pitches } : {}),
        ...(stack.some((column) => column !== null) ? { pitches: stack } : {}),
        ...(laneGate.some((steps) => steps > 0) ? { gate: laneGate } : {}),
        ...(sampledAssetForLane({ track_id: trackId, instrument: laneInstrumentForTrack(track), sample: track.sample })
          ? { sample: { assetId: sampledAssetForLane({ track_id: trackId, instrument: laneInstrumentForTrack(track), sample: track.sample })! } }
          : {}),
        ...(track.fromLaneId ? { laneId: track.fromLaneId } : {}),
        ...(track.gs1Patch ? { gs1Patch: track.gs1Patch } : {}),
        ...(track.gs1PatchOverrides ? { gs1PatchOverrides: track.gs1PatchOverrides } : {}),
        ...(typeof track.gainDb === "number" && Number.isFinite(track.gainDb) ? { volume: gainDbToLinear(track.gainDb) } : {}),
        ...automatedSteps(track, stepCount),
        ...(typeof track.pan === "number" && Number.isFinite(track.pan) ? { pan: Math.max(-1, Math.min(1, track.pan)) } : {}),
        ...(typeof track.sendA === "number" && Number.isFinite(track.sendA)
          ? { sendA: Math.max(0, Math.min(1, track.sendA)) }
          : {}),
        ...(typeof track.sendB === "number" && Number.isFinite(track.sendB)
          ? { sendB: Math.max(0, Math.min(1, track.sendB)) }
          : {}),
        ...(track.muted ? { mute: true } : {}),
        ...(track.soloed ? { solo: true } : {}),
        ...(() => {
          if (!track.insert || Object.keys(track.insert).length === 0) return {};
          const base = resolveTrackInsertForGenre(trackId, undefined);
          return { insert: applyInsertPatch(base, track.insert) };
        })(),
      } as SequencerTrack,
    });
  }
  return compiled;
}
function gateFromNotes(notes: readonly NoteEvent[], stepCount: number): number[] {
  const gate = new Array<number>(stepCount).fill(0);
  for (const note of notes) {
    const step = Math.round(note.startBeats / STEP_BEATS);
    if (step < 0 || step >= stepCount) continue;
    const steps = note.lengthBeats / STEP_BEATS;
    if (!Number.isFinite(steps) || steps <= 0) continue;
    gate[step] = Math.max(gate[step]!, steps);
  }
  return gate;
}
export function compileArrangementToSongInput(arrangement: ArrangementV2, notes: NotesByTrack = {}) {
  const tracks = compileArrangementToLanes(arrangement, notes).map((lane) => lane.track);
  return { clips: { A: { tracks } }, sections: [{ id: "compiled", slot: "A", bars: arrangement.bars ?? 1 }], boundaries: [0], bpm: arrangement.bpm ?? DEFAULT_ARRANGEMENT_BPM, ...(arrangement.tempoTrack?.length ? { tempoTrack: arrangement.tempoTrack } : {}) };
}
export function compileArrangementToPattern(arrangement: ArrangementV2, notes?: NotesByTrack): SequencerPattern;
export function compileArrangementToPattern(arrangement: ArrangementV2, compiled?: readonly CompiledLane[]): SequencerPattern;
export function compileArrangementToPattern(arrangement: ArrangementV2, notesOrCompiled: NotesByTrack | readonly CompiledLane[] = {}): SequencerPattern {
  const compiled = compiledOrNotes(arrangement, notesOrCompiled);
  const laneSteps = compiled.reduce((longest, detail) => Math.max(longest, detail.steps.length), 0);
  const totalSteps = Math.max(STEPS_PER_BAR, laneSteps);
  const song: Song = {
    id: arrangement.songId,
    name: arrangement.songId,
    genreId: "",
    bpm: arrangement.bpm ?? DEFAULT_ARRANGEMENT_BPM,
    swing: 0,
    resolution: "1/16",
    clips: {
      A: {
        genre_id: "",
        bpm: arrangement.bpm ?? DEFAULT_ARRANGEMENT_BPM,
        scale: "chromatic",
        totalSteps,
        tracks: compiled.map((entry) => entry.track),
      },
    },
    sections: [{ id: "compiled", slot: "A", bars: 1 }],
    loopRange: null,
  };
  return flattenSong(song).pattern;
}
export const DEFAULT_ARRANGEMENT_BPM = 120;
export function flattenArrangementV2(
  arrangement: ArrangementV2,
  notes: NotesByTrack = {}
): { flattened: FlattenedSong; bars: number } {
  const pattern = compileArrangementToPattern(arrangement, notes);
  const bars = arrangement.bars ?? 1;
  return { flattened: { pattern, problems: [], totalBars: bars, boundaries: [0], totalSteps: pattern.totalSteps ?? pattern.tracks[0]?.steps?.length ?? 0 }, bars };
}
