import type { ArrangementV2, NoteEvent, TrackKindV2 } from "../types/arrangementV2";
import type { GrooveProjectPackage } from "../types/project";
import type { SequencerPattern, SequencerTrack } from "../types/genre";
import type { ImportedPart } from "./musicxmlImport";
import { addTrack, MAX_BARS } from "./arrangementEdits";
import { sampledInstrumentFor } from "./sampledInstruments";
import { placementForPart, type SituationPlacement, type StringSituationSpec } from "./stringSituation";
import { projectSongToV2, v1KindForTrackId } from "./arrangementProjection";
import { notesFromLane } from "./noteLayer";
import { drumNoteForRole } from "../audio/drumRoles";
import { beatsPerBar, sortNotes, STEPS_PER_BEAT } from "./noteEvents";
export interface ArrangementImportResult {
  arrangement: ArrangementV2;
  trackIds: string[];
  tracks: number;
  notes: number;
  problems: string[];
  situations?: SituationPlacement[];
  mapped?: number;
}
export function importedPartVoice(instrument: string | undefined): { kind: TrackKindV2; sample?: { assetId: string } } {
  const choice = sampledInstrumentFor(instrument);
  return choice === undefined ? { kind: "synth" } : { kind: "sampler", sample: { assetId: choice.assetId } };
}
export function importedTempoAndMeter(imported: { tempoBpm?: number; timeSignature?: string }): { bpm?: number; timeSignature?: string; } {
  return { ...(imported.tempoBpm === undefined ? {} : { bpm: imported.tempoBpm }), ...(imported.timeSignature === undefined ? {} : { timeSignature: imported.timeSignature }) };
}
export function barsCoveringNotes(
  currentBars: number,
  parts: readonly { notes: readonly NoteEvent[] }[],
  beats: number
): number {
  const perBar = Math.max(1, beats);
  let furthest = 0;
  for (const part of parts) {
    for (const note of part.notes) {
      const end = note.startBeats + Math.max(0, note.lengthBeats);
      if (end > furthest) furthest = end;
    }
  }
  if (furthest <= 0) return currentBars;
  const needed = Math.ceil(furthest / perBar);
  if (needed <= currentBars) return currentBars;
  return Math.min(MAX_BARS, needed);
}
export function arrangementWithImportedParts(
  arrangement: ArrangementV2,
  imported: { parts: readonly ImportedPart[]; problems?: readonly string[]; tempoBpm?: number; timeSignature?: string },
  options: { instruments?: Record<number, string>; situations?: Record<number, StringSituationSpec> } = {}
): ArrangementImportResult {
  const problems = [...(imported.problems ?? [])];
  const instruments = options.instruments ?? {};
  const situations = options.situations ?? {};
  const resolved: Record<number, string> = { ...instruments };
  const readings: SituationPlacement[] = [];
  const bpm = arrangement.bpm ?? 120;
  const withNotes: Array<{ part: ImportedPart; index: number }> = [];
  imported.parts.forEach((part, index) => {
    if (part.notes.length > 0) withNotes.push({ part, index });
    else problems.push(`part ${index + 1} "${part.name}" holds no notes and was not added as a track`);
  });
  for (const index of Object.keys(situations).map(Number)) {
    const spec = situations[index];
    const part = imported.parts[index];
    if (!spec || !Number.isInteger(index) || index < 0 || index >= imported.parts.length) {
      problems.push(
        `a situation was given for part ${Number.isFinite(index) ? index + 1 : "(not a number)"}, and the file has ${imported.parts.length} part(s)` +
          ` (${imported.parts.map((candidate, at) => `${at + 1} "${candidate.name}"`).join(", ") || "none"}), so nothing was given that situation`
      );
      continue;
    }
    const placement = placementForPart(spec, part.notes, bpm);
    readings.push(placement);
    problems.push(...placement.problems);
    if (placement.instrument) {
      if (instruments[index] !== undefined) {
        problems.push(
          `part ${index + 1} "${part.name}" was given both the instrument "${instruments[index]}" and the situation "${spec.situation}"; ` +
            `the situation was applied, so the track is "${placement.instrument}" (${placement.assetId}) and the name was not`
        );
      }
      resolved[index] = placement.instrument;
    } else if (instruments[index] !== undefined) {
      problems.push(
        `part ${index + 1} "${part.name}" was given the situation "${spec.situation}", which could not serve it, so the named instrument "${instruments[index]}" stands`
      );
    }
  }
  let next = arrangement;
  const trackIds: string[] = [];
  let notes = 0;
  let mapped = 0;
  for (const { part, index } of withNotes) {
    const instrument = resolved[index];
    const voice = importedPartVoice(instrument);
    const withTrack = addTrack(next, voice.kind, part.name.slice(0, 40) || "Imported", { ...(instrument === undefined ? {} : { instrument }), ...(voice.sample === undefined ? {} : { sample: voice.sample }) });
    const trackId = withTrack.tracks[withTrack.tracks.length - 1]!.id;
    const named = instruments[index];
    if (named !== undefined && named !== "" && resolved[index] === named && sampledInstrumentFor(named) === undefined) {
      problems.push(
        `part ${index + 1} "${part.name}" was named "${named}", which is not one of the recorded instruments, so the track keeps its built-in synthesizer`
      );
    }
    if (voice.kind === "sampler") mapped += 1;
    next = { ...withTrack, notesByTrack: { ...(withTrack.notesByTrack ?? {}), [trackId]: sortNotes(part.notes) } };
    trackIds.push(trackId);
    notes += part.notes.length;
  }
  next = {
    ...next,
    bars: barsCoveringNotes(next.bars ?? 8, withNotes.map(({ part }) => part), beatsPerBar(next.timeSignature)),
    ...importedTempoAndMeter(imported),
  };
  return { arrangement: next, trackIds, tracks: trackIds.length, notes, problems, ...(mapped === 0 ? {} : { mapped }), ...(readings.length ? { situations: readings } : {}) };
}
export function arrangementFromGroovePackage(pkg: GrooveProjectPackage, songId: string): ArrangementImportResult {
  const project = pkg.project;
  const clips: Record<string, SequencerPattern | undefined> = pkg.arrangement?.clips ?? { A: project.patterns.A, B: project.patterns.B };
  const projected = projectSongToV2({ id: songId, clips });
  const problems: string[] = [];
  const notesByTrack: Record<string, NoteEvent[]> = {};
  let notes = 0;
  for (const track of projected.tracks) {
    const source = findSourceTrack(clips, track.fromTrackId, track.fromLaneId);
    if (!source) {
      problems.push(`"${track.name}" named a lane the package no longer carries, so it was imported with no notes`);
      notesByTrack[track.id] = [];
      continue;
    }
    const expanded = notesForTrack(source, clipSteps(clips, track.fromTrackId, track.fromLaneId), problems);
    notesByTrack[track.id] = expanded;
    notes += expanded.length;
  }
  const timeSignature = project.timeSignature || undefined;
  const stepCount = project.stepCount || 16;
  const beats = Math.max(1, beatsPerBar(timeSignature));
  const bars = Math.max(1, Math.ceil(stepCount / STEPS_PER_BEAT / beats));
  const arrangement: ArrangementV2 = { ...projected, notesByTrack, bpm: project.bpm, ...(timeSignature === undefined ? {} : { timeSignature }), bars };
  return { arrangement, trackIds: [], tracks: projected.tracks.length, notes, problems };
}
function findSourceTrack(clips: Record<string, SequencerPattern | undefined>, fromTrackId?: string, fromLaneId?: string): SequencerTrack | undefined {
  if (!fromTrackId) return undefined;
  for (const clip of Object.values(clips)) {
    for (const track of clip?.tracks ?? []) {
      if (track.track_id !== fromTrackId) continue;
      if (fromLaneId ? track.laneId === fromLaneId : track.laneId === undefined) return track;
    }
  }
  for (const clip of Object.values(clips)) {
    for (const track of clip?.tracks ?? []) {
      if (track.track_id === fromTrackId) return track;
    }
  }
  return undefined;
}
function clipSteps(clips: Record<string, SequencerPattern | undefined>, fromTrackId?: string, fromLaneId?: string): number {
  for (const clip of Object.values(clips)) {
    for (const track of clip?.tracks ?? []) {
      if (track.track_id !== fromTrackId) continue;
      if (fromLaneId !== undefined && track.laneId !== fromLaneId) continue;
      return clip?.totalSteps ?? track.steps?.length ?? 16;
    }
  }
  return 16;
}
export function projectedDrumPitch(trackId: string): { pitch: number; problem?: undefined } | { pitch?: undefined; problem: string } {
  const note = drumNoteForRole(trackId);
  if (note === undefined) {
    return {
      problem: `the drum lane "${trackId}" has no note in DRUM_ROLE_NOTES (src/audio/drumRoles.ts), so its hits were imported at pitch 0 — add the role's General MIDI number there to place them`,
    };
  }
  return { pitch: note };
}
function notesForTrack(track: SequencerTrack, patternSteps: number, problems: string[]): NoteEvent[] {
  const lane = notesFromLane(track, patternSteps);
  const drum = v1KindForTrackId(track.track_id) === "drumkit";
  const unpitched = drum ? lane.filter((note) => note.pitch <= 0).length : 0;
  const decision = unpitched > 0 ? projectedDrumPitch(track.track_id) : undefined;
  if (decision?.problem) problems.push(decision.problem);
  const roleNote = decision?.pitch;
  const notes: NoteEvent[] = [];
  for (const step of lane) {
    const at = Math.round(step.startStep);
    const syllable = track.syllables?.[at]?.trim();
    notes.push({ pitch: step.pitch > 0 ? step.pitch : roleNote ?? step.pitch, startBeats: step.startStep / STEPS_PER_BEAT, lengthBeats: Math.max(1 / STEPS_PER_BEAT, step.durationSteps / STEPS_PER_BEAT), velocity: Math.max(1, Math.min(127, Math.round(step.velocity * 127))), ...(syllable ? { syllable } : {}) });
  }
  return sortNotes(notes);
}
