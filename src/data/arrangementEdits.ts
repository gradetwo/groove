import type { ArrangementV2, NoteEvent, TakeRegion, TrackKindV2, TrackV2, TrackRegion } from "../types/arrangementV2";
import { clampForParameter, clampGainDb, type AutomationLane } from "./automation";
import { normaliseTrackRegion, regionBars, sameTrackRegion } from "./arrangementLanes";
import { stepCountFor, stepsPerBarFor } from "./noteEvents";
import type { PlannedTake } from "./takePlanning";
import { DEFAULT_SAMPLER_ASSET, defaultContentFor, type DefaultContent } from "./defaultContent";
import { addNote, moveNote, notesFromSteps, removeNote, setNoteLength, setNoteSyllable, setNoteVelocity, stepsFromNotes, STEPS_PER_BEAT } from "./noteEvents";
import type { TrackInsertPatch } from "./trackInsert";
import { chordVoicingForStep } from "../audio/chordVoicing";
let nextId = 1;
export function resetTrackIdsForTests(): void {
  nextId = 1;
}
function freshId(kind: TrackKindV2): string {
  return `${kind}-${nextId++}`;
}
export const TRACK_KINDS: readonly TrackKindV2[] = ["synth", "sampler", "drumkit", "fx", "folder"];
export function requireTrackKind(kind: string, trackName?: string): TrackKindV2 {
  if ((TRACK_KINDS as readonly string[]).includes(kind)) return kind as TrackKindV2;
  throw new Error(
    `${trackName ? `track "${trackName}"` : "a track"} names kind "${kind}", which this build does not have — the kinds are ${TRACK_KINDS.join(", ")}; the kind once spelled "instrument" is now "synth", so an old arrangement that still says "instrument" has to be re-created rather than read as a synth`
  );
}
function starterNotes(content: DefaultContent): NoteEvent[] {
  return notesFromSteps(content.steps, { velocity: 100, ...(content.pitches ? { pitches: content.pitches } : {}) });
}
export function createArrangement(songId: string, kind: TrackKindV2 = "synth"): ArrangementV2 {
  const id = freshId(kind);
  const content = defaultContentFor(kind);
  return { songId, tracks: [{ id, kind, name: DEFAULT_NAME[kind], ...(content.sample ? { sample: content.sample } : {}) }], notesByTrack: { [id]: starterNotes(content) }, bars: DEFAULT_BARS, sourceSlots: [] };
}
export const DEFAULT_BARS = 8;
export const MAX_BARS = 128;
const DEFAULT_NAME: Record<TrackKindV2, string> = { drumkit: "Drums", synth: "Synth", sampler: "Sampler", fx: "FX", folder: "Folder" };
export interface Template { id: string; name: string; kinds: Array<{ kind: TrackKindV2; name: string }>; }
export const TEMPLATES: readonly Template[] = [{ id: "drums-bass", name: "Drums + Bass", kinds: [{ kind: "drumkit", name: "Drums" }, { kind: "synth", name: "Bass" }] }, { id: "drums-bass-chords", name: "Drums + Bass + Chords", kinds: [{ kind: "drumkit", name: "Drums" }, { kind: "synth", name: "Bass" }, { kind: "synth", name: "Chords" }] }, { id: "samplers", name: "Samplers", kinds: [{ kind: "sampler", name: "Sampler 1" }, { kind: "sampler", name: "Sampler 2" }] }];
export function createArrangementFromTemplate(songId: string, templateId: string | undefined, blankKind: TrackKindV2 = "synth"): ArrangementV2 {
  const template = TEMPLATES.find((candidate) => candidate.id === templateId);
  if (!template) return createArrangement(songId, blankKind);
  const tracks: TrackV2[] = [];
  const notesByTrack: Record<string, NoteEvent[]> = {};
  for (const { kind, name } of template.kinds) {
    const id = freshId(kind);
    const content = defaultContentFor(kind);
    tracks.push({ id, kind, name, ...(content.sample ? { sample: content.sample } : {}) });
    notesByTrack[id] = starterNotes(content);
  }
  return { songId, tracks, notesByTrack, bars: DEFAULT_BARS, sourceSlots: [] };
}
export function starterNotesFor(kind: TrackKindV2): NoteEvent[] {
  return starterNotes(defaultContentFor(kind));
}
export function carriesStarterNotes(kind: TrackKindV2, notes: readonly NoteEvent[] | undefined): boolean {
  const starter = starterNotesFor(kind);
  if (starter.length === 0 || !notes || notes.length !== starter.length) return false;
  return notes.every((note, index) => {
    const expected = starter[index]!;
    return (note.pitch === expected.pitch && note.startBeats === expected.startBeats && note.lengthBeats === expected.lengthBeats && note.velocity === expected.velocity);
  });
}
export function changeTrackKind(arrangement: ArrangementV2, trackId: string, kind: TrackKindV2): ArrangementV2 {
  return {
    ...arrangement,
    tracks: arrangement.tracks.map((track) => {
      if (track.id !== trackId) return track;
      const { sample: _dropped, ...rest } = track;
      const sample = kind === "sampler" ? (track.sample ?? { assetId: DEFAULT_SAMPLER_ASSET }) : undefined;
      return { ...rest, kind, ...(sample ? { sample } : {}) };
    }),
  };
}
export function addTrack(arrangement: ArrangementV2, kind: TrackKindV2, name: string, extra: Partial<TrackV2> = {}): ArrangementV2 {
  const id = freshId(kind);
  const content = defaultContentFor(kind);
  return { ...arrangement, tracks: [...arrangement.tracks, { id, kind, name, ...(content.sample ? { sample: content.sample } : {}), ...extra }], notesByTrack: { ...(arrangement.notesByTrack ?? {}), [id]: starterNotes(content) } };
}
export function removeTrack(arrangement: ArrangementV2, trackId: string): ArrangementV2 {
  const doomed = new Set([trackId]);
  for (let changed = true; changed; ) {
    changed = false;
    for (const track of arrangement.tracks) {
      if (track.parentId && doomed.has(track.parentId) && !doomed.has(track.id)) {
        doomed.add(track.id);
        changed = true;
      }
    }
  }
  const notes = { ...(arrangement.notesByTrack ?? {}) };
  for (const id of doomed) delete notes[id];
  return { ...arrangement, tracks: arrangement.tracks.filter((track) => !doomed.has(track.id)), notesByTrack: notes };
}
export function insertTrack(arrangement: ArrangementV2, track: TrackV2, notes: readonly NoteEvent[], index: number): ArrangementV2 {
  const existing = arrangement.tracks.findIndex((candidate) => candidate.id === track.id);
  const withoutTrack = existing === -1 ? arrangement.tracks : arrangement.tracks.filter((candidate) => candidate.id !== track.id);
  const tracks = [...withoutTrack];
  tracks.splice(Math.max(0, Math.min(index, tracks.length)), 0, track);
  return { ...arrangement, tracks, notesByTrack: { ...(arrangement.notesByTrack ?? {}), [track.id]: [...notes] } };
}
export function replaceTrack(arrangement: ArrangementV2, track: TrackV2): ArrangementV2 {
  if (!arrangement.tracks.some((candidate) => candidate.id === track.id)) return arrangement;
  return { ...arrangement, tracks: arrangement.tracks.map((candidate) => (candidate.id === track.id ? track : candidate)) };
}
export function setTrackParent(arrangement: ArrangementV2, trackId: string, parentId: string | undefined): ArrangementV2 {
  if (parentId === trackId) return arrangement;
  return { ...arrangement, tracks: arrangement.tracks.map((track) => (track.id === trackId ? { ...track, parentId } : track)) };
}
export function setTrackFlag(arrangement: ArrangementV2, trackId: string, flag: "muted" | "soloed" | "armed", value: boolean): ArrangementV2 {
  return { ...arrangement, tracks: arrangement.tracks.map((track) => (track.id === trackId ? { ...track, [flag]: value } : track)) };
}
export function renameTrack(arrangement: ArrangementV2, trackId: string, name: string): ArrangementV2 {
  const trimmed = name.trim();
  if (!trimmed) return arrangement;
  return { ...arrangement, tracks: arrangement.tracks.map((track) => (track.id === trackId ? { ...track, name: trimmed } : track)) };
}
export function setArrangementTempo(arrangement: ArrangementV2, bpm: number): ArrangementV2 {
  const rounded = Math.round(bpm);
  const clamped = Math.max(20, Math.min(300, Number.isFinite(rounded) ? rounded : 120));
  return { ...arrangement, bpm: clamped };
}
export function setArrangementTempoMap(
  arrangement: ArrangementV2,
  points: readonly { atBar: number; bpm: number; curve?: "jump" | "linear" }[]
): ArrangementV2 {
  if (points.length === 0) {
    const { tempoTrack: _cleared, ...rest } = arrangement;
    return rest;
  }
  const cleaned = points.map((point, index) => {
    const { atBar, bpm } = point;
    if (!Number.isInteger(atBar) || atBar < 0) {
      throw new Error(`tempo point ${index + 1} has bar "${point.atBar}" — bars are whole numbers from 0 up`);
    }
    if (!Number.isFinite(bpm) || bpm < 20 || bpm > 300) {
      throw new Error(`tempo point ${index + 1} is ${point.bpm} bpm — the range is 20…300, the same one set_arrangement_tempo enforces`);
    }
    return { atBar, bpm: Math.round(bpm), ...(point.curve === undefined ? {} : { curve: point.curve }) };
  });
  const byBar = new Map<number, { atBar: number; bpm: number; curve?: "jump" | "linear" }>();
  for (const point of cleaned) byBar.set(point.atBar, point);
  return { ...arrangement, tempoTrack: [...byBar.values()].sort((a, b) => a.atBar - b.atBar) };
}
export function setArrangementBars(arrangement: ArrangementV2, bars: number): ArrangementV2 {
  const rounded = Math.round(bars);
  const clamped = Math.max(1, Math.min(MAX_BARS, Number.isFinite(rounded) ? rounded : 1));
  return { ...arrangement, bars: clamped };
}
export function setArrangementTimeSignature(arrangement: ArrangementV2, timeSignature: string): ArrangementV2 {
  const normalised = timeSignature.trim().replace(/\s*\/\s*/, "/");
  const match = /^(\d+)\/(\d+)$/.exec(normalised);
  const perBar = match ? Number(match[1]) : 0;
  const unit = match ? Number(match[2]) : 0;
  if (!match || perBar <= 0 || unit <= 0) {
    throw new Error(`"${timeSignature}" is not a time signature — write it as two positive numbers, e.g. "4/4", "3/4", "6/8"`);
  }
  return { ...arrangement, timeSignature: normalised };
}
export function setTrackGain(arrangement: ArrangementV2, trackId: string, gainDb: number): ArrangementV2 {
  const clamped = Math.max(-60, Math.min(12, gainDb));
  return {
    ...arrangement,
    tracks: arrangement.tracks.map((track) => (track.id === trackId ? { ...track, gainDb: clamped } : track)),
  };
}
export function setTrackAutomation(
  arrangement: ArrangementV2,
  trackId: string,
  lane: AutomationLane
): ArrangementV2 {
  const ordered = lane.points
    .filter((point) => Number.isFinite(point.atBeats) && Number.isFinite(point.value))
    .map((point) => ({ atBeats: Math.max(0, point.atBeats), value: clampForParameter(lane.parameter, point.value) }))
    .sort((a, b) => a.atBeats - b.atBeats);
  const points: { atBeats: number; value: number }[] = [];
  for (const point of ordered) {
    if (points[points.length - 1]?.atBeats === point.atBeats) points[points.length - 1] = point;
    else points.push(point);
  }
  return {
    ...arrangement,
    tracks: arrangement.tracks.map((track) => {
      if (track.id !== trackId) return track;
      const existing = (track.automation ?? []).filter((l) => l.parameter !== lane.parameter);
      return { ...track, automation: [...existing, { parameter: lane.parameter, points }] };
    }),
  };
}
export function setTrackPan(arrangement: ArrangementV2, trackId: string, pan: number): ArrangementV2 {
  const clamped = Math.max(-1, Math.min(1, pan));
  return {
    ...arrangement,
    tracks: arrangement.tracks.map((track) => (track.id === trackId ? { ...track, pan: clamped } : track)),
  };
}
export function setTrackSends(
  arrangement: ArrangementV2,
  trackId: string,
  sends: { sendA?: number; sendB?: number }
): ArrangementV2 {
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  return {
    ...arrangement,
    tracks: arrangement.tracks.map((track) =>
      track.id === trackId
        ? { ...track, ...(sends.sendA === undefined ? {} : { sendA: clamp01(sends.sendA) }), ...(sends.sendB === undefined ? {} : { sendB: clamp01(sends.sendB) }) }
        : track
    ),
  };
}
export function setTrackInsert(
  arrangement: ArrangementV2,
  trackId: string,
  patch: TrackInsertPatch
): ArrangementV2 {
  const clean: TrackInsertPatch = {};
  for (const key of ["hpfEnabled", "hpfHz", "compEnabled", "compThresholdDb", "compRatio", "compAttackSec", "compReleaseSec", "compMakeupDb", "driveEnabled", "driveAmount", "driveMix", "width"] as const) {
    if (patch[key] !== undefined) (clean as any)[key] = patch[key];
  }
  for (const band of ["low", "mid", "high"] as const) {
    if (patch[band] !== undefined) clean[band] = { ...patch[band] };
  }
  return {
    ...arrangement,
    tracks: arrangement.tracks.map((track) =>
      track.id === trackId
        ? Object.keys(clean).length === 0
          ? { ...track, insert: undefined }
          : { ...track, insert: clean }
        : track
    ),
  };
}
export function setCollapsed(arrangement: ArrangementV2, trackId: string, collapsed: boolean): ArrangementV2 {
  return { ...arrangement, tracks: arrangement.tracks.map((track) => (track.id === trackId ? { ...track, collapsed } : track)) };
}
export function setTrackRegion(arrangement: ArrangementV2, trackId: string, region: TrackRegion | undefined): ArrangementV2 {
  const track = arrangement.tracks.find((candidate) => candidate.id === trackId);
  if (track === undefined) return arrangement;
  const bars = regionBars(arrangement);
  const next = normaliseTrackRegion(region, bars);
  if (sameTrackRegion(normaliseTrackRegion(track.region, bars), next)) return arrangement;
  return {
    ...arrangement,
    tracks: arrangement.tracks.map((candidate) => {
      if (candidate.id !== trackId) return candidate;
      if (next === undefined) {
        const { region: _defaulted, ...rest } = candidate;
        return rest;
      }
      return { ...candidate, region: next };
    }),
  };
}
export function toggleStep(arrangement: ArrangementV2, trackId: string, index: number): ArrangementV2 {
  const track = arrangement.tracks.find((candidate) => candidate.id === trackId);
  if (!track || track.kind === "fx" || track.kind === "folder") return arrangement;
  const notes = arrangement.notesByTrack?.[trackId] ?? [];
  const stepCount = stepCountFor(notes, arrangement.bars, stepsPerBarFor(arrangement.timeSignature));
  const { steps, pitches } = stepsFromNotes(notes, stepCount);
  if (index < 0 || index >= stepCount) return arrangement;
  steps[index] = steps[index] ? 0 : 1;
  const pitch = pitches.find((value) => value > 0) ?? 60;
  const next = notesFromSteps(steps, { pitches: pitches.map((value) => (value > 0 ? value : pitch)), velocity: 100 });
  return { ...arrangement, notesByTrack: { ...(arrangement.notesByTrack ?? {}), [trackId]: next } };
}
export function setTrackSteps(arrangement: ArrangementV2, trackId: string, steps: readonly number[]): ArrangementV2 {
  const track = arrangement.tracks.find((candidate) => candidate.id === trackId);
  if (!track || track.kind === "fx" || track.kind === "folder") return arrangement;
  const existing = arrangement.notesByTrack?.[trackId] ?? [];
  const pitch = existing.length > 0 ? Math.min(...existing.map((note) => note.pitch)) : 60;
  const normalised = steps.map((value) => (value ? 1 : 0));
  return { ...arrangement, notesByTrack: { ...(arrangement.notesByTrack ?? {}), [trackId]: notesFromSteps(normalised, { velocity: 100, pitches: normalised.map(() => pitch) }) } };
}
export function addTrackNote(arrangement: ArrangementV2, trackId: string, note: NoteEvent): ArrangementV2 {
  const track = arrangement.tracks.find((candidate) => candidate.id === trackId);
  if (!track || track.kind === "fx" || track.kind === "folder") return arrangement;
  const notes = arrangement.notesByTrack?.[trackId] ?? [];
  return { ...arrangement, notesByTrack: { ...(arrangement.notesByTrack ?? {}), [trackId]: addNote(notes, note) } };
}
export function addTrackNotes(arrangement: ArrangementV2, trackId: string, notes: readonly NoteEvent[]): ArrangementV2 {
  return notes.reduce((current, note) => addTrackNote(current, trackId, note), arrangement);
}
export function removeTrackNote(arrangement: ArrangementV2, trackId: string, at: { pitch: number; startBeats: number }): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId] ?? [];
  return { ...arrangement, notesByTrack: { ...(arrangement.notesByTrack ?? {}), [trackId]: removeNote(notes, at) } };
}
export function moveTrackNote(
  arrangement: ArrangementV2,
  trackId: string,
  from: { pitch: number; startBeats: number },
  to: { pitch: number; startBeats: number }
): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId] ?? [];
  return { ...arrangement, notesByTrack: { ...(arrangement.notesByTrack ?? {}), [trackId]: moveNote(notes, from, to) } };
}
export function setTrackNoteVelocity(arrangement: ArrangementV2, trackId: string, at: { pitch: number; startBeats: number }, velocity: number): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId] ?? [];
  return { ...arrangement, notesByTrack: { ...(arrangement.notesByTrack ?? {}), [trackId]: setNoteVelocity(notes, at, velocity) } };
}
export function setTrackNoteSyllable(arrangement: ArrangementV2, trackId: string, at: { pitch: number; startBeats: number }, syllable: string): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId] ?? [];
  return { ...arrangement, notesByTrack: { ...(arrangement.notesByTrack ?? {}), [trackId]: setNoteSyllable(notes, at, syllable) } };
}
export function setTrackNoteLength(arrangement: ArrangementV2, trackId: string, at: { pitch: number; startBeats: number }, lengthBeats: number): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId] ?? [];
  return { ...arrangement, notesByTrack: { ...(arrangement.notesByTrack ?? {}), [trackId]: setNoteLength(notes, at, lengthBeats) } };
}
export function setTrackInstrument(arrangement: ArrangementV2, trackId: string, instrument: string): ArrangementV2 {
  const wanted = instrument.trim();
  return {
    ...arrangement,
    tracks: arrangement.tracks.map((track) =>
      track.id === trackId && track.kind === "synth" && wanted !== "" ? { ...track, instrument: wanted } : track
    ),
  };
}
export function setTrackGs1Patch(arrangement: ArrangementV2, trackId: string, shareCode: string): ArrangementV2 {
  const wanted = shareCode.trim();
  return {
    ...arrangement,
    tracks: arrangement.tracks.map((track) => {
      if (track.id !== trackId || track.kind !== "synth") return track;
      const next = { ...track };
      if (wanted === "") delete next.gs1Patch;
      else next.gs1Patch = wanted;
      return next;
    }),
  };
}
export function setTrackSample(arrangement: ArrangementV2, trackId: string, assetId: string): ArrangementV2 {
  return {
    ...arrangement,
    tracks: arrangement.tracks.map((track) =>
      track.id === trackId && track.kind === "sampler" ? { ...track, sample: { assetId } } : track
    ),
  };
}
export function addTake(arrangement: ArrangementV2, trackId: string, planned: PlannedTake): ArrangementV2 {
  const track = arrangement.tracks.find((candidate) => candidate.id === trackId);
  if (!track) return arrangement;
  const withTake: ArrangementV2 = {
    ...arrangement,
    tracks: arrangement.tracks.map((candidate) =>
      candidate.id === trackId
        ? { ...candidate, takes: [...(candidate.takes ?? []), planned.take], selectedTakeId: planned.take.id }
        : candidate
    ),
  };
  return planned.region ? assignTakeToRange(withTake, trackId, planned.region.startBar, planned.region.endBar, planned.take.id) : withTake;
}
export function selectTrackTake(arrangement: ArrangementV2, trackId: string, takeId: string | undefined): ArrangementV2 {
  return {
    ...arrangement,
    tracks: arrangement.tracks.map((track) => {
      if (track.id !== trackId) return track;
      if (takeId !== undefined && !(track.takes ?? []).some((take) => take.id === takeId)) return track;
      return takeId === undefined ? { ...track, selectedTakeId: undefined } : { ...track, selectedTakeId: takeId };
    }),
  };
}
export function assignTakeToRange(arrangement: ArrangementV2, trackId: string, startBar: number, endBar: number, takeId: string): ArrangementV2 {
  return {
    ...arrangement,
    tracks: arrangement.tracks.map((track) => {
      if (track.id !== trackId) return track;
      if (endBar <= startBar) return track;
      if (!(track.takes ?? []).some((take) => take.id === takeId)) return track;
      const kept: TakeRegion[] = [];
      for (const region of track.takeRegions ?? []) {
        if (region.endBar <= startBar || region.startBar >= endBar) {
          kept.push(region);
          continue;
        }
        if (region.startBar < startBar) kept.push({ ...region, endBar: startBar });
        if (region.endBar > endBar) kept.push({ ...region, startBar: endBar });
      }
      kept.push({ startBar, endBar, takeId });
      kept.sort((a, b) => a.startBar - b.startBar);
      return { ...track, takeRegions: kept };
    }),
  };
}
export function rampArrangementNoteVelocity(
  arrangement: ArrangementV2,
  trackId: string,
  startVel = 40,
  endVel = 120
): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId];
  if (notes === undefined || notes.length === 0) return arrangement;
  const ordered = [...notes].sort((a, b) => a.startBeats - b.startBeats);
  const landed = ordered.map((note, index) => {
    const velocity =
      ordered.length === 1
        ? Math.round((startVel + endVel) / 2)
        : Math.round(startVel + (index / (ordered.length - 1)) * (endVel - startVel));
    return { ...note, velocity: Math.max(1, Math.min(127, velocity)) };
  });
  return { ...arrangement, notesByTrack: { ...arrangement.notesByTrack, [trackId]: landed } };
}
export function humanizeArrangementNoteVelocity(
  arrangement: ArrangementV2,
  trackId: string,
  options: { amount?: number; only?: readonly { pitch: number; startBeats: number }[] } = {}
): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId];
  if (notes === undefined || notes.length === 0) return arrangement;
  const amount = Math.max(0, options.amount ?? 8);
  if (amount === 0) return arrangement;
  const marked = options.only === undefined ? null : new Set(options.only.map((note) => `${note.pitch}@${note.startBeats}`));
  const landed = notes.map((note) => {
    if (marked !== null && !marked.has(`${note.pitch}@${note.startBeats}`)) return note;
    const seed = (Math.round(note.startBeats * 96) * 23 + note.pitch * 19) % 100;
    const offset = Math.round((seed / 50 - 1) * amount);
    return { ...note, velocity: Math.max(1, Math.min(127, note.velocity + offset)) };
  });
  return { ...arrangement, notesByTrack: { ...arrangement.notesByTrack, [trackId]: landed } };
}
export function quantizeArrangementNoteLengths(
  arrangement: ArrangementV2,
  trackId: string,
  snapBeats: number
): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId];
  if (notes === undefined || notes.length === 0 || !(snapBeats > 0)) return arrangement;
  const landed = notes.map((note) => {
    const snapped = Math.round(note.lengthBeats / snapBeats) * snapBeats;
    return { ...note, lengthBeats: Math.max(snapBeats, snapped) };
  });
  return { ...arrangement, notesByTrack: { ...arrangement.notesByTrack, [trackId]: landed } };
}
export interface NoteRect { fromBeats: number; toBeats: number; pitchFrom: number; pitchTo: number; }
export function notesWithinRect(notes: readonly NoteEvent[], rect: NoteRect): NoteEvent[] {
  const lo = Math.min(rect.fromBeats, rect.toBeats);
  const hi = Math.max(rect.fromBeats, rect.toBeats);
  const pitchLo = Math.min(rect.pitchFrom, rect.pitchTo);
  const pitchHi = Math.max(rect.pitchFrom, rect.pitchTo);
  return notes.filter((note) => note.startBeats >= lo && note.startBeats <= hi && note.pitch >= pitchLo && note.pitch <= pitchHi);
}
export function duplicateNotesByDelta(
  arrangement: ArrangementV2,
  trackId: string,
  rect: NoteRect,
  deltaBeats: number
): { arrangement: ArrangementV2; copied: NoteEvent[] } {
  const notes = arrangement.notesByTrack?.[trackId] ?? [];
  const within = notesWithinRect(notes, rect);
  const endBeats = (arrangement.bars ?? 4) * 4;
  const copies = within
    .map((note) => ({ ...note, startBeats: note.startBeats + deltaBeats }))
    .filter((note) => note.startBeats >= 0 && note.startBeats < endBeats);
  if (copies.length === 0) return { arrangement, copied: [] };
  const landed = new Set(copies.map((note) => `${note.pitch}@${note.startBeats}`));
  const kept = notes.filter((note) => !landed.has(`${note.pitch}@${note.startBeats}`));
  return { arrangement: { ...arrangement, notesByTrack: { ...arrangement.notesByTrack, [trackId]: [...kept, ...copies] } }, copied: copies };
}
export function removeNotesWithinRect(arrangement: ArrangementV2, trackId: string, rect: NoteRect): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId];
  if (notes === undefined || notes.length === 0) return arrangement;
  const doomed = new Set(notesWithinRect(notes, rect));
  const kept = notes.filter((note) => !doomed.has(note));
  return { ...arrangement, notesByTrack: { ...arrangement.notesByTrack, [trackId]: kept } };
}
export function legatoNotesInRect(
  arrangement: ArrangementV2,
  trackId: string,
  rect: NoteRect,
  options: { loopEndBeats?: number; maxLengthBeats?: number; minLengthBeats?: number; only?: readonly { pitch: number; startBeats: number }[]; } = {}
): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId];
  if (notes === undefined || notes.length === 0) return arrangement;
  const targets = new Set(
    options.only === undefined
      ? notesWithinRect(notes, rect)
      : notes.filter((note) =>
          options.only!.some((mark) => mark.pitch === note.pitch && mark.startBeats === note.startBeats)
        )
  );
  if (targets.size === 0) return arrangement;
  const sounding = [...new Set(notes.map((note) => note.startBeats))].sort((a, b) => a - b);
  const fallbackEnd = options.loopEndBeats ?? (arrangement.bars ?? 4) * 4;
  const floor = options.minLengthBeats ?? 0.1;
  const landed = notes.map((note) => {
    if (!targets.has(note)) return note;
    const later = sounding.filter((start) => start > note.startBeats);
    const boundary = later.length > 0 ? later[0]! : fallbackEnd;
    const reach = Math.max(floor, boundary - note.startBeats);
    const ceiling = options.maxLengthBeats ?? reach;
    return { ...note, lengthBeats: Math.max(floor, Math.min(ceiling, reach)) };
  });
  return { ...arrangement, notesByTrack: { ...arrangement.notesByTrack, [trackId]: landed } };
}
export function arpeggiateNotesInRect(
  arrangement: ArrangementV2,
  trackId: string,
  rect: NoteRect,
  options: { direction?: "up" | "down" | "updown"; stepBeats?: number; only?: readonly { pitch: number; startBeats: number }[]; } = {}
): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId];
  if (notes === undefined || notes.length === 0) return arrangement;
  const targets =
    options.only === undefined
      ? notesWithinRect(notes, rect)
      : notes.filter((note) => options.only!.some((mark) => mark.pitch === note.pitch && mark.startBeats === note.startBeats));
  if (targets.length < 2) return arrangement;
  const direction = options.direction ?? "up";
  const stepBeats = options.stepBeats ?? 0.25;
  const endBeats = (arrangement.bars ?? 4) * 4;
  const groupsByStart = new Map<number, NoteEvent[]>();
  for (let i = 0; i < targets.length; i++) {
    const note = targets[i]!;
    let g = groupsByStart.get(note.startBeats);
    if (!g) { g = []; groupsByStart.set(note.startBeats, g); }
    g.push(note);
  }
  const starts = [...groupsByStart.keys()].sort((a, b) => a - b);
  const removed = new Set<NoteEvent>();
  for (let i = 0; i < starts.length; i++) {
    const g = groupsByStart.get(starts[i]!)!;
    if (g.length > 1) for (let j = 0; j < g.length; j++) removed.add(g[j]!);
  }
  if (removed.size === 0) return { ...arrangement, notesByTrack: { ...arrangement.notesByTrack, [trackId]: [...notes] } };
  const cellMap = new Map<string, NoteEvent>();
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]!;
    if (!removed.has(n)) cellMap.set(`${n.startBeats}:${n.pitch}`, n);
  }
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i]!;
    const group = groupsByStart.get(start)!;
    if (group.length <= 1) continue;
    const up = [...group].sort((a, b) => a.pitch - b.pitch);
    const sequence =
      direction === "up" ? up : direction === "down" ? [...up].reverse() : [...up, ...up.slice(1, -1).reverse()];
    for (let index = 0; index < sequence.length; index++) {
      const note = sequence[index]!;
      const at = start + index * stepBeats;
      if (at >= endBeats) continue;
      const key = `${at}:${note.pitch}`;
      cellMap.delete(key);
      cellMap.set(key, { ...note, startBeats: at, lengthBeats: Math.min(note.lengthBeats, 0.8 * stepBeats) });
    }
  }
  return { ...arrangement, notesByTrack: { ...arrangement.notesByTrack, [trackId]: [...cellMap.values()] } };
}
export type ChordStampTypeV2 = "note" | "triad" | "seventh" | "ninth" | "sus4" | "sus2" | "power";
export function stampChordInRect(
  arrangement: ArrangementV2,
  trackId: string,
  rect: NoteRect,
  options: { type: ChordStampTypeV2; rootMidi: number; velocity?: number; lengthBeats?: number; scale?: string; only?: readonly { pitch: number; startBeats: number }[]; }
): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId] ?? [];
  const start = options.only?.[0]?.startBeats ?? rect.fromBeats;
  if (start < 0 || start >= (arrangement.bars ?? 4) * 4) return arrangement;
  const root = Math.round(options.rootMidi);
  const velocity = Math.max(1, Math.min(127, options.velocity ?? 100));
  const lengthBeats = Math.max(0.05, options.lengthBeats ?? 0.5);
  const pitches =
    options.type === "note"
      ? [root]
      : options.type === "ninth"
        ? [root, root + 4, root + 7, root + 11, root + 14]
        : options.type === "sus2"
          ? [root, root + 2, root + 7]
          : chordVoicingForStep(root, options.scale, { style: options.type === "triad" ? "triad" : options.type === "seventh" ? "seventh" : options.type === "sus4" ? "sus" : "power" });
  const kept = notes.filter((note) => note.startBeats !== start);
  const stamped = [...new Set(pitches.map((pitch) => Math.round(pitch)))].map((pitch) => ({ pitch, startBeats: start, lengthBeats, velocity }));
  return { ...arrangement, notesByTrack: { ...arrangement.notesByTrack, [trackId]: [...kept, ...stamped] } };
}
export function rampVelocityInRange(
  arrangement: ArrangementV2,
  trackId: string,
  fromBeats: number,
  toBeats: number,
  fromFactor: number,
  toFactor: number
): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId];
  if (notes === undefined || notes.length === 0) return arrangement;
  const span = toBeats - fromBeats;
  const landed = notes.map((note) => {
    if (note.startBeats < fromBeats || note.startBeats >= toBeats) return note;
    const at = span > 0 ? (note.startBeats - fromBeats) / span : 0;
    const factor = fromFactor + at * (toFactor - fromFactor);
    return { ...note, velocity: Math.max(1, Math.min(127, Math.round(note.velocity * factor))) };
  });
  return { ...arrangement, notesByTrack: { ...arrangement.notesByTrack, [trackId]: landed } };
}
export function transposeNotesInRange(
  arrangement: ArrangementV2,
  trackId: string,
  fromBeats: number,
  toBeats: number,
  semitones: number
): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId];
  if (notes === undefined || notes.length === 0) return arrangement;
  const delta = Math.round(Number.isFinite(semitones) ? semitones : 0);
  const landed = notes.map((note) => {
    if (note.startBeats < fromBeats || note.startBeats >= toBeats) return note;
    if (delta === 0) return { ...note };
    return { ...note, pitch: Math.min(127, Math.max(1, note.pitch + delta)) };
  });
  return { ...arrangement, notesByTrack: { ...arrangement.notesByTrack, [trackId]: landed } };
}
const VARIATION_SCALES: Record<string, number[]> = { minorPentatonic: [0, 3, 5, 7, 10], dorian: [0, 2, 3, 5, 7, 9, 10], naturalMinor: [0, 2, 3, 5, 7, 8, 10], major: [0, 2, 4, 5, 7, 9, 11], blues: [0, 3, 5, 6, 7, 10] };
export type VariationIntensity = "subtle" | "medium" | "wild";
export interface VaryNotesOptions { intensity?: VariationIntensity; scale?: keyof typeof VARIATION_SCALES; random?: () => number; }
export function varyArrangementNotes(
  arrangement: ArrangementV2,
  trackId: string,
  options: VaryNotesOptions = {}
): ArrangementV2 {
  const notes = arrangement.notesByTrack?.[trackId];
  if (notes === undefined || notes.length === 0) return arrangement;
  const intensity = options.intensity ?? "medium";
  const random = options.random ?? Math.random;
  const threshold = intensity === "subtle" ? 0.25 : intensity === "medium" ? 0.5 : 0.8;
  const scale = VARIATION_SCALES[options.scale ?? "minorPentatonic"] ?? VARIATION_SCALES.minorPentatonic;
  const landed = notes.map((note) => {
    if (random() >= threshold) return note;
    const lowest = Math.min(...notes.map((candidate) => candidate.pitch));
    if (note.pitch === lowest) return note;
    const step = random() < 0.5 ? -1 : 1;
    const index = scale.indexOf(((note.pitch % 12) + 12) % 12);
    const degree = index === -1 ? 0 : index;
    const nextDegree = (degree + step + scale.length) % scale.length;
    const octave = Math.floor(note.pitch / 12) * 12;
    const pitch = Math.max(0, Math.min(127, octave + scale[nextDegree]!));
    const velocity = Math.max(1, Math.min(127, note.velocity + (step > 0 ? 10 : -10)));
    return { ...note, pitch, velocity };
  });
  return { ...arrangement, notesByTrack: { ...arrangement.notesByTrack, [trackId]: landed } };
}
