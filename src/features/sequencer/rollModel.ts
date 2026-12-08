import { MAX_NOTE_GATE_STEPS, type SequencerPattern, type SequencerTrack } from "../../types/genre";
import { chordNotesForStep, chordVoicingForStep, type VoicingStyle } from "../../audio/chordVoicing";
import { parseScaleString, SCALES, type NoteName } from "../../utils/scaleTheory";
export interface RollStepNote { stepIdx: number; midi: number; gate: number; velocity: number; }
export type RollNoteId = string;
export function noteId(note: { stepIdx: number; midi: number }): RollNoteId {
  return `${note.stepIdx}:${note.midi}`;
}
export function parseNoteId(id: RollNoteId): { stepIdx: number; midi: number } {
  const [step, midi] = id.split(":");
  return { stepIdx: Number(step), midi: Number(midi) };
}
export const ROLL_EDITABLE_ROLES = ["bass", "chords", "lead"] as const;
export function isRollEditableTrack(track: SequencerTrack | undefined): boolean {
  if (!track) return false;
  return (ROLL_EDITABLE_ROLES as readonly string[]).includes(track.track_id);
}
const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const CHORD_SUFFIX_LUT: string[] = new Array(4096);
for (let m = 0; m < 4096; m++) {
  const has = (b: number) => (m & (1 << b)) !== 0;
  let suf = "";
  if (has(4) && has(7) && has(11) && has(2)) suf = "maj9";
  else if (has(3) && has(7) && has(10) && has(2)) suf = "m9";
  else if (has(4) && has(7) && has(10) && has(2)) suf = "9";
  else if (has(4) && has(7) && has(11)) suf = "maj7";
  else if (has(3) && has(7) && has(10)) suf = "m7";
  else if (has(4) && has(7) && has(10)) suf = "7";
  else if (has(3) && has(6) && has(10)) suf = "m7b5";
  else if (has(3) && has(6) && has(9)) suf = "dim7";
  else if (has(4) && has(7) && has(2)) suf = "add9";
  else if (has(4) && has(7)) suf = "";
  else if (has(3) && has(7)) suf = "m";
  else if (has(3) && has(6)) suf = "dim";
  else if (has(4) && has(8)) suf = "aug";
  else if (has(5) && has(7)) suf = "sus4";
  else if (has(2) && has(7)) suf = "sus2";
  else if (m === ((1 << 0) | (1 << 7))) suf = "5";
  CHORD_SUFFIX_LUT[m] = suf;
}
export function detectChordName(midis: number[]): string {
  const len = midis ? midis.length : 0;
  if (len === 0) return "";
  let rootMidi = Math.round(midis[0]!);
  if (len === 1) return NOTE_NAMES[((rootMidi % 12) + 12) % 12]!;
  for (let i = 1; i < len; i++) {
    const v = Math.round(midis[i]!);
    if (v < rootMidi) rootMidi = v;
  }
  const rootPc = ((rootMidi % 12) + 12) % 12;
  let mask = 0;
  for (let i = 0; i < len; i++) {
    const iv = (((Math.round(midis[i]!) - rootMidi) % 12) + 12) % 12;
    mask |= 1 << iv;
  }
  const suf = CHORD_SUFFIX_LUT[mask]!;
  return suf ? `${NOTE_NAMES[rootPc]}${suf}` : NOTE_NAMES[rootPc]!;
}
export function notesFromTrack(
  track: SequencerTrack | undefined,
  fallbackMidi = 60,
  scale?: string
): RollStepNote[] {
  if (!track?.steps) return [];
  const notes: RollStepNote[] = [];
  const isChords = track.track_id === "chords" || (track.name ? track.name.toLowerCase().includes("chord") : false);
  track.steps.forEach((value, stepIdx) => {
    if (!(value > 0)) return;
    const gate = track.gate?.[stepIdx] ?? 0.8;
    const velocity = track.velocity?.[stepIdx] ?? 100;
    const stack = track.pitches?.[stepIdx];
    const midis =
      Array.isArray(stack) && stack.length > 0
        ? [...new Set(stack.filter((n) => Number.isFinite(n) && n > 0).map((n) => Math.round(n)))]
        : null;
    if (midis && midis.length > 0) {
      for (const midi of midis) notes.push({ stepIdx, midi, gate, velocity });
      return;
    }
    const raw = track.pitch?.[stepIdx];
    const midi = typeof raw === "number" && raw > 0 ? raw : fallbackMidi;
    if (isChords) {
      const derived = chordNotesForStep(track, stepIdx, midi, scale);
      if (derived && derived.length > 0) {
        for (const m of derived) notes.push({ stepIdx, midi: Math.round(m), gate, velocity });
        return;
      }
    }
    notes.push({ stepIdx, midi, gate, velocity });
  });
  return notes;
}
export function noteEndStep(note: RollStepNote): number {
  return note.stepIdx + Math.max(0.1, note.gate);
}
export function visiblePitchRange(notes: readonly RollStepNote[], padSemitones = 2, minRows = 13): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < notes.length; i++) {
    const m = notes[i]!.midi;
    if (m < lo) lo = m;
    if (m > hi) hi = m;
  }
  if (!Number.isFinite(lo)) { lo = 60; hi = 72; }
  let min = lo - padSemitones;
  let max = hi + padSemitones;
  while (max - min + 1 < minRows) {
    if (min > 0) min -= 1;
    if (max - min + 1 < minRows && max < 127) max += 1;
    if (min === 0 && max === 127) break;
  }
  return [Math.max(0, min), Math.min(127, max)];
}
export function withTrackNotes(
  pattern: SequencerPattern,
  trackIdx: number,
  notes: readonly RollStepNote[],
  stepCount: number
): SequencerPattern {
  const tracks = pattern.tracks.map((track, idx) => {
    if (idx !== trackIdx) return track;
    const steps = track.steps.slice(0, stepCount);
    while (steps.length < stepCount) steps.push(0);
    const pitch: (number | null)[] = Array.from({ length: stepCount }, (_, i) => track.pitch?.[i] ?? null);
    const pitches: (number[] | null)[] = Array.from(
      { length: stepCount },
      (_, i) => track.pitches?.[i] ?? null
    );
    const gate = Array.from({ length: stepCount }, (_, i) => track.gate?.[i] ?? 0.8);
    const velocity = Array.from({ length: stepCount }, (_, i) => track.velocity?.[i] ?? 100);
    for (let i = 0; i < stepCount; i++) {
      steps[i] = 0;
      pitch[i] = null;
      pitches[i] = null;
    }
    const stacks = new Map<number, number[]>();
    for (const note of notes) {
      if (note.stepIdx < 0 || note.stepIdx >= stepCount) continue;
      const midi = Math.max(0, Math.min(127, Math.round(note.midi)));
      const stack = stacks.get(note.stepIdx);
      if (stack) {
        if (!stack.includes(midi)) stack.push(midi);
      } else {
        stacks.set(note.stepIdx, [midi]);
        steps[note.stepIdx] = 1;
        gate[note.stepIdx] = Math.max(0.1, Math.min(MAX_NOTE_GATE_STEPS, note.gate));
        velocity[note.stepIdx] = Math.max(0, Math.min(127, Math.round(note.velocity)));
      }
    }
    for (const [stepIdx, stack] of stacks) {
      const sorted = [...stack].sort((a, b) => a - b);
      pitches[stepIdx] = sorted;
      pitch[stepIdx] = sorted[0];
    }
    const maxAuthoredStep = notes.reduce((max, n) => Math.max(max, n.stepIdx + 1), 0);
    const trackLength =
      track.trackLength && maxAuthoredStep > track.trackLength
        ? Math.max(track.trackLength, maxAuthoredStep, stepCount)
        : track.trackLength;
    return { ...track, steps, pitch, pitches, gate, velocity, ...(trackLength ? { trackLength } : {}) };
  });
  return { ...pattern, tracks };
}
export function addNote(
  pattern: SequencerPattern,
  trackIdx: number,
  stepIdx: number,
  midi: number,
  stepCount: number,
  velocity = 100,
  gate = 0.8
): SequencerPattern {
  if (stepIdx < 0 || stepIdx >= stepCount) return pattern;
  const notes = notesFromTrack(pattern.tracks[trackIdx]);
  const target = Math.round(midi);
  if (notes.some((n) => n.stepIdx === stepIdx && n.midi === target)) return pattern;
  const existing = notes.find((n) => n.stepIdx === stepIdx);
  notes.push({ stepIdx, midi: target, gate: existing?.gate ?? gate, velocity: existing?.velocity ?? velocity });
  return withTrackNotes(pattern, trackIdx, notes, stepCount);
}
export function removeNote(pattern: SequencerPattern, trackIdx: number, stepIdx: number, stepCount: number): SequencerPattern {
  const notes = notesFromTrack(pattern.tracks[trackIdx]).filter((n) => n.stepIdx !== stepIdx);
  return withTrackNotes(pattern, trackIdx, notes, stepCount);
}
export function removeNoteAt(
  pattern: SequencerPattern,
  trackIdx: number,
  stepIdx: number,
  midi: number,
  stepCount: number
): SequencerPattern {
  const notes = notesFromTrack(pattern.tracks[trackIdx]).filter(
    (n) => !(n.stepIdx === stepIdx && n.midi === midi)
  );
  return withTrackNotes(pattern, trackIdx, notes, stepCount);
}
export function moveNote(
  pattern: SequencerPattern,
  trackIdx: number,
  fromStep: number,
  toStep: number,
  midi: number | null,
  stepCount: number,
  fromMidi?: number
): SequencerPattern {
  if (toStep < 0 || toStep >= stepCount) return pattern;
  const notes = notesFromTrack(pattern.tracks[trackIdx]);
  const moving = notes.find((n) => n.stepIdx === fromStep && (fromMidi === undefined || n.midi === fromMidi));
  if (!moving) return pattern;
  const kept = notes.filter(
    (n) => !(n.stepIdx === fromStep && (fromMidi === undefined || n.midi === fromMidi)) && n.stepIdx !== toStep
  );
  kept.push({ ...moving, stepIdx: toStep, midi: midi === null ? moving.midi : Math.max(0, Math.min(127, midi)) });
  return withTrackNotes(pattern, trackIdx, kept, stepCount);
}
export function clampGate(gate: number): number {
  return Math.max(0.1, Math.min(MAX_NOTE_GATE_STEPS, gate));
}
export function resizeNote(
  pattern: SequencerPattern,
  trackIdx: number,
  stepIdx: number,
  gate: number,
  stepCount: number
): SequencerPattern {
  const notes = notesFromTrack(pattern.tracks[trackIdx]).map((n) =>
    n.stepIdx === stepIdx ? { ...n, gate: clampGate(gate) } : n
  );
  return withTrackNotes(pattern, trackIdx, notes, stepCount);
}
function scaleNotesLength(
  pattern: SequencerPattern,
  trackIdx: number,
  selection: readonly RollNoteId[],
  deltaGate: number,
  stepCount: number
): SequencerPattern {
  const steps = new Set(selectedSteps(selection));
  const next = notesFromTrack(pattern.tracks[trackIdx]).map((n) =>
    steps.has(n.stepIdx) ? { ...n, gate: clampGate(n.gate + deltaGate) } : n
  );
  return withTrackNotes(pattern, trackIdx, next, stepCount);
}
export function setNoteVelocity(
  pattern: SequencerPattern,
  trackIdx: number,
  stepIdx: number,
  velocity: number,
  stepCount: number
): SequencerPattern {
  const notes = notesFromTrack(pattern.tracks[trackIdx]).map((n) =>
    n.stepIdx === stepIdx ? { ...n, velocity: Math.max(0, Math.min(127, Math.round(velocity))) } : n
  );
  return withTrackNotes(pattern, trackIdx, notes, stepCount);
}
export function transposeTrack(
  pattern: SequencerPattern,
  trackIdx: number,
  semitones: number,
  stepCount: number
): SequencerPattern {
  const notes = notesFromTrack(pattern.tracks[trackIdx]).map((n) => ({ ...n, midi: Math.max(0, Math.min(127, n.midi + semitones)) }));
  return withTrackNotes(pattern, trackIdx, notes, stepCount);
}
export function transposeNotes(
  pattern: SequencerPattern,
  trackIdx: number,
  selectedNoteIds: readonly RollNoteId[],
  semitones: number,
  stepCount: number
): { pattern: SequencerPattern; nextSelection: RollNoteId[] } {
  if (selectedNoteIds.length === 0) {
    return { pattern: transposeTrack(pattern, trackIdx, semitones, stepCount), nextSelection: [] };
  }
  const selectedSet = new Set(selectedNoteIds);
  const nextSelection: RollNoteId[] = [];
  const notes = notesFromTrack(pattern.tracks[trackIdx], 60, pattern.scale).map((n) => {
    if (selectedSet.has(noteId(n))) {
      const nextMidi = Math.max(0, Math.min(127, n.midi + semitones));
      const updated: RollStepNote = { ...n, midi: nextMidi };
      nextSelection.push(noteId(updated));
      return updated;
    }
    return n;
  });
  return { pattern: withTrackNotes(pattern, trackIdx, notes, stepCount), nextSelection };
}
export function loopLengthOf(track: SequencerTrack | undefined, stepCount: number): number {
  const len = track?.trackLength;
  if (typeof len === "number" && len > 0) return Math.min(len, stepCount);
  return stepCount;
}
export function stepBeatsFor(resolution: SequencerPattern["resolution"]): number {
  if (resolution === "1/8") return 0.5;
  if (resolution === "1/32") return 0.125;
  return 0.25;
}
type RollTool = "pointer" | "pencil" | "eraser" | "scissors" | "marquee";
export type RollSnap = "off" | "1/4" | "1/8" | "1/16" | "1/32";
export const ROLL_SNAP_STEPS: Record<RollSnap, number> = { off: 0, "1/4": 1, "1/8": 0.5, "1/16": 0.25, "1/32": 0.125 };
export function snapValue(value: number, snap: RollSnap): number {
  const grid = ROLL_SNAP_STEPS[snap];
  if (!grid) return value;
  return Math.round(value / grid) * grid;
}
export function normalizeSelection(selection: readonly RollNoteId[]): RollNoteId[] {
  const unique = [...new Set(selection)].filter((id) => /^\d+:-?\d+$/.test(id));
  return unique.sort((a, b) => {
    const x = parseNoteId(a);
    const y = parseNoteId(b);
    return x.stepIdx - y.stepIdx || x.midi - y.midi;
  });
}
export function selectedSteps(selection: readonly RollNoteId[]): number[] {
  return [...new Set(selection.map((id) => parseNoteId(id).stepIdx))].sort((a, b) => a - b);
}
export function notesInRect(
  notes: readonly RollStepNote[],
  rect: { stepFrom: number; stepTo: number; pitchFrom: number; pitchTo: number }
): RollNoteId[] {
  const lo = Math.min(rect.stepFrom, rect.stepTo);
  const hi = Math.max(rect.stepFrom, rect.stepTo);
  const pitchLo = Math.min(rect.pitchFrom, rect.pitchTo);
  const pitchHi = Math.max(rect.pitchFrom, rect.pitchTo);
  return normalizeSelection(
    notes.filter((n) => n.stepIdx >= lo && n.stepIdx <= hi && n.midi >= pitchLo && n.midi <= pitchHi).map(noteId)
  );
}
export function moveNotes(
  pattern: SequencerPattern,
  trackIdx: number,
  selection: readonly RollNoteId[],
  deltaSteps: number,
  deltaPitch: number,
  stepCount: number
): { pattern: SequencerPattern; selection: RollNoteId[] } {
  const selected = normalizeSelection(selection);
  const notes = notesFromTrack(pattern.tracks[trackIdx]);
  const selectedSet = new Set(selected);
  const moving = notes.filter((n) => selectedSet.has(noteId(n)));
  if (moving.length === 0) return { pattern, selection: selected };
  const destinations = moving.map((n) => n.stepIdx + deltaSteps);
  if (destinations.some((d) => d < 0 || d >= stepCount)) return { pattern, selection: selected };
  if (moving.some((n) => n.midi + deltaPitch < 0 || n.midi + deltaPitch > 127)) {
    return { pattern, selection: selected };
  }
  const destinationSet = new Set(destinations);
  const kept = notes.filter((n) => !selectedSet.has(noteId(n)) && !destinationSet.has(n.stepIdx));
  const moved = moving.map((n) => ({ ...n, stepIdx: n.stepIdx + deltaSteps, midi: n.midi + deltaPitch }));
  return { pattern: withTrackNotes(pattern, trackIdx, [...kept, ...moved], stepCount), selection: normalizeSelection(moved.map(noteId)) };
}
export function copyNotes(
  pattern: SequencerPattern,
  trackIdx: number,
  selection: readonly RollNoteId[],
  deltaSteps: number,
  stepCount: number
): { pattern: SequencerPattern; selection: RollNoteId[] } {
  const selected = normalizeSelection(selection);
  const selectedSet = new Set(selected);
  const notes = notesFromTrack(pattern.tracks[trackIdx]);
  const copies = notes
    .filter((n) => selectedSet.has(noteId(n)))
    .map((n) => ({ ...n, stepIdx: n.stepIdx + deltaSteps }))
    .filter((n) => n.stepIdx >= 0 && n.stepIdx < stepCount);
  if (copies.length === 0) return { pattern, selection: selected };
  const copyStepSet = new Set(copies.map((n) => n.stepIdx));
  const kept = notes.filter((n) => !copyStepSet.has(n.stepIdx));
  return { pattern: withTrackNotes(pattern, trackIdx, [...kept, ...copies], stepCount), selection: normalizeSelection(copies.map(noteId)) };
}
export function deleteNotes(
  pattern: SequencerPattern,
  trackIdx: number,
  selection: readonly RollNoteId[],
  stepCount: number
): SequencerPattern {
  const selected = new Set(normalizeSelection(selection));
  const kept = notesFromTrack(pattern.tracks[trackIdx]).filter((n) => !selected.has(noteId(n)));
  return withTrackNotes(pattern, trackIdx, kept, stepCount);
}
export function setNotesVelocity(
  pattern: SequencerPattern,
  trackIdx: number,
  selection: readonly RollNoteId[],
  velocity: number,
  stepCount: number
): SequencerPattern {
  const selected = selectedSteps(selection);
  const steps = selected.length > 0 ? new Set(selected) : null;
  const next = notesFromTrack(pattern.tracks[trackIdx]).map((n) =>
    steps === null || steps.has(n.stepIdx) ? { ...n, velocity: Math.max(1, Math.min(127, Math.round(velocity))) } : n
  );
  return withTrackNotes(pattern, trackIdx, next, stepCount);
}
export function scaleNotesVelocity(
  pattern: SequencerPattern,
  trackIdx: number,
  selection: readonly RollNoteId[],
  deltaVelocity: number,
  stepCount: number
): SequencerPattern {
  const steps = new Set(selectedSteps(selection));
  const next = notesFromTrack(pattern.tracks[trackIdx]).map((n) =>
    steps.has(n.stepIdx) ? { ...n, velocity: Math.max(1, Math.min(127, Math.round(n.velocity + deltaVelocity))) } : n
  );
  return withTrackNotes(pattern, trackIdx, next, stepCount);
}
export function compressNotesVelocity(
  pattern: SequencerPattern,
  trackIdx: number,
  selection: readonly RollNoteId[],
  targetVel = 85,
  ratio = 0.5,
  stepCount?: number
): SequencerPattern {
  const selected = selectedSteps(selection);
  const steps = selected.length > 0 ? new Set(selected) : null;
  const allNotes = notesFromTrack(pattern.tracks[trackIdx], 60, pattern.scale);
  const targetStepCount = stepCount ?? pattern.tracks[trackIdx]?.steps.length ?? 16;
  const next = allNotes.map((n) => {
    if (steps !== null && !steps.has(n.stepIdx)) return n;
    const diff = targetVel - n.velocity;
    const newVel = Math.round(n.velocity + diff * ratio);
    return { ...n, velocity: Math.max(1, Math.min(127, newVel)) };
  });
  return withTrackNotes(pattern, trackIdx, next, targetStepCount);
}
export function humanizeNotesVelocity(
  pattern: SequencerPattern,
  trackIdx: number,
  selection: readonly RollNoteId[],
  jitter = 10,
  stepCount?: number
): SequencerPattern {
  const selected = selectedSteps(selection);
  const steps = selected.length > 0 ? new Set(selected) : null;
  const allNotes = notesFromTrack(pattern.tracks[trackIdx], 60, pattern.scale);
  const targetStepCount = stepCount ?? pattern.tracks[trackIdx]?.steps.length ?? 16;
  const next = allNotes.map((n) => {
    if (steps !== null && !steps.has(n.stepIdx)) return n;
    const seed = (n.stepIdx * 23 + n.midi * 19) % 100;
    const offset = Math.round(((seed / 50) - 1) * jitter);
    return { ...n, velocity: Math.max(1, Math.min(127, n.velocity + offset)) };
  });
  return withTrackNotes(pattern, trackIdx, next, targetStepCount);
}
export function rampNotesVelocity(
  pattern: SequencerPattern,
  trackIdx: number,
  selection: readonly RollNoteId[],
  startVel = 40,
  endVel = 120,
  stepCount: number
): SequencerPattern {
  const rawSteps = selectedSteps(selection);
  const allNotes = notesFromTrack(pattern.tracks[trackIdx], 60, pattern.scale);
  const steps = rawSteps.length > 0 ? rawSteps : [...new Set(allNotes.map((n) => n.stepIdx))].sort((a, b) => a - b);
  if (steps.length === 0) return pattern;
  const velMap = new Map<number, number>();
  if (steps.length === 1) {
    velMap.set(steps[0], Math.round((startVel + endVel) / 2));
  } else {
    steps.forEach((st, idx) => {
      const frac = idx / (steps.length - 1);
      velMap.set(st, Math.max(1, Math.min(127, Math.round(startVel + frac * (endVel - startVel)))));
    });
  }
  const next = allNotes.map((n) => {
    const ramped = velMap.get(n.stepIdx);
    return ramped !== undefined ? { ...n, velocity: ramped } : n;
  });
  return withTrackNotes(pattern, trackIdx, next, stepCount);
}
export function duplicateBar1Notes(
  pattern: SequencerPattern,
  trackIdx: number,
  stepsPerBar: number,
  stepCount: number
): SequencerPattern {
  if (stepsPerBar <= 0 || stepCount <= stepsPerBar) return pattern;
  const barCount = Math.ceil(stepCount / stepsPerBar);
  const track = pattern.tracks[trackIdx];
  if (!track) return pattern;
  const allNotes = notesFromTrack(track);
  const bar1Notes = allNotes.filter((n) => n.stepIdx < stepsPerBar);
  if (bar1Notes.length === 0) return pattern;
  const nextNotes: RollStepNote[] = [...bar1Notes];
  for (let bar = 1; bar < barCount; bar++) {
    const offset = bar * stepsPerBar;
    for (const n of bar1Notes) {
      const stepIdx = offset + n.stepIdx;
      if (stepIdx < stepCount) {
        nextNotes.push({ ...n, stepIdx });
      }
    }
  }
  return withTrackNotes(pattern, trackIdx, nextNotes, stepCount);
}
export function quantizeLengths(
  pattern: SequencerPattern,
  trackIdx: number,
  selection: readonly RollNoteId[],
  snap: RollSnap,
  stepCount: number
): SequencerPattern {
  const steps = new Set(selectedSteps(selection));
  const next = notesFromTrack(pattern.tracks[trackIdx]).map((n) =>
    steps.has(n.stepIdx) ? { ...n, gate: Math.max(0.1, Math.min(MAX_NOTE_GATE_STEPS, snapValue(n.gate, snap))) } : n
  );
  return withTrackNotes(pattern, trackIdx, next, stepCount);
}
export function legatoNotes(
  pattern: SequencerPattern,
  trackIdx: number,
  selection: readonly RollNoteId[],
  stepCount: number,
  loopLength = stepCount,
  maxGate = MAX_NOTE_GATE_STEPS
): SequencerPattern {
  const steps = new Set(selectedSteps(selection));
  const notes = notesFromTrack(pattern.tracks[trackIdx]);
  const sounding = [...new Set(notes.map((n) => n.stepIdx))];
  const next = notes.map((n) => {
    if (!steps.has(n.stepIdx)) return n;
    const later = sounding.filter((step) => step > n.stepIdx);
    const boundary = later.length ? Math.min(...later) : loopLength;
    return { ...n, gate: Math.max(0.1, Math.min(maxGate, boundary - n.stepIdx)) };
  });
  return withTrackNotes(pattern, trackIdx, next, stepCount);
}
export function splitNote(
  pattern: SequencerPattern,
  trackIdx: number,
  stepIdx: number,
  stepCount: number
): { pattern: SequencerPattern; split: boolean } {
  const notes = notesFromTrack(pattern.tracks[trackIdx]);
  const onStep = notes.filter((n) => n.stepIdx === stepIdx);
  if (onStep.length === 0) return { pattern, split: false };
  const at = stepIdx + 1;
  if (at >= stepCount) return { pattern, split: false };
  if (notes.some((n) => n.stepIdx === at)) return { pattern, split: false };
  const half = Math.max(0.1, Math.min(MAX_NOTE_GATE_STEPS, (onStep[0].gate ?? 0.8) / 2));
  const next = [
    ...notes.filter((n) => n.stepIdx !== stepIdx),
    ...onStep.map((n) => ({ ...n, gate: half })),
    ...onStep.map((n) => ({ ...n, stepIdx: at, gate: half })),
  ];
  return { pattern: withTrackNotes(pattern, trackIdx, next, stepCount), split: true };
}
export function scaleHighlightFor(scale: string | undefined | null): { rootPc: number; pcs: Set<number> } {
  const text = (scale ?? "C major").trim();
  const match = /^([A-Ga-g])([#b]?)/.exec(text);
  const letters: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let root = 0;
  if (match) {
    root = letters[match[1].toUpperCase()] ?? 0;
    if (match[2] === "#") root += 1;
    if (match[2] === "b") root -= 1;
  }
  const rootPc = ((root % 12) + 12) % 12;
  const minor = /minor|m\b|dorian|phrygian|aeolian|locrian/i.test(text);
  const intervals = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  return { rootPc, pcs: new Set(intervals.map((i) => (rootPc + i) % 12)) };
}
export type ChordStampType = "note" | "triad" | "seventh" | "ninth" | "sus4" | "sus2" | "power";
export function chordNotesForStamp(
  targetRoot: number,
  scale: string | undefined | null,
  chordType: ChordStampType
): number[] {
  const root = Math.round(targetRoot);
  const normalizedScale = scale ?? undefined;
  if (chordType === "note") return [root];
  if (chordType === "triad") return chordVoicingForStep(root, normalizedScale, { style: "triad" });
  if (chordType === "seventh") return chordVoicingForStep(root, normalizedScale, { style: "seventh" });
  if (chordType === "ninth") return [root, root + 4, root + 7, root + 11, root + 14];
  if (chordType === "sus4") return chordVoicingForStep(root, normalizedScale, { style: "sus" });
  if (chordType === "sus2") return [root, root + 2, root + 7];
  if (chordType === "power") return chordVoicingForStep(root, normalizedScale, { style: "power" });
  return [root];
}
export function addChord(
  pattern: SequencerPattern,
  trackIdx: number,
  stepIdx: number,
  rootMidi: number,
  stepCount: number,
  chordType: ChordStampType = "triad",
  velocity = 100,
  gate = 0.8
): SequencerPattern {
  if (stepIdx < 0 || stepIdx >= stepCount) return pattern;
  if (chordType === "note") {
    return addNote(pattern, trackIdx, stepIdx, rootMidi, stepCount, velocity, gate);
  }
  const notes = notesFromTrack(pattern.tracks[trackIdx], 60, pattern.scale).filter((n) => n.stepIdx !== stepIdx);
  const targetRoot = Math.round(rootMidi);
  const chordNotes = chordNotesForStamp(targetRoot, pattern.scale, chordType);
  for (const midi of chordNotes) {
    notes.push({ stepIdx, midi, gate, velocity });
  }
  return withTrackNotes(pattern, trackIdx, notes, stepCount);
}
function bucketNotesByStep(notes: readonly RollStepNote[], stepCount: number): (RollStepNote[] | undefined)[] {
  const buckets: (RollStepNote[] | undefined)[] = new Array(stepCount);
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]!;
    const s = n.stepIdx;
    if (s < 0 || s >= stepCount) continue;
    let b = buckets[s];
    if (!b) { b = []; buckets[s] = b; }
    b.push(n);
  }
  return buckets;
}
export function invertSelectedChord(
  pattern: SequencerPattern,
  trackIdx: number,
  selectedNoteIds: readonly RollNoteId[],
  direction: "up" | "down",
  stepCount: number
): SequencerPattern {
  if (selectedNoteIds.length === 0) return pattern;
  const targetSteps = new Set<number>();
  for (let i = 0; i < selectedNoteIds.length; i++) targetSteps.add(parseNoteId(selectedNoteIds[i]!).stepIdx);
  const buckets = bucketNotesByStep(notesFromTrack(pattern.tracks[trackIdx], 60, pattern.scale), stepCount);
  const nextNotes: RollStepNote[] = [];
  for (let s = 0; s < stepCount; s++) {
    const stepNotes = buckets[s];
    if (!stepNotes) continue;
    if (!targetSteps.has(s) || stepNotes.length <= 1) {
      for (let i = 0; i < stepNotes.length; i++) nextNotes.push(stepNotes[i]!);
      continue;
    }
    stepNotes.sort((a, b) => a.midi - b.midi);
    if (direction === "up") {
      for (let i = 1; i < stepNotes.length; i++) nextNotes.push(stepNotes[i]!);
      const lowest = stepNotes[0]!;
      nextNotes.push({ ...lowest, midi: Math.min(127, lowest.midi + 12) });
    } else {
      for (let i = 0; i < stepNotes.length - 1; i++) nextNotes.push(stepNotes[i]!);
      const highest = stepNotes[stepNotes.length - 1]!;
      nextNotes.push({ ...highest, midi: Math.max(0, highest.midi - 12) });
    }
  }
  return withTrackNotes(pattern, trackIdx, nextNotes, stepCount);
}
export function drop2SelectedChord(
  pattern: SequencerPattern,
  trackIdx: number,
  selectedNoteIds: readonly RollNoteId[],
  stepCount: number
): SequencerPattern {
  if (selectedNoteIds.length === 0) return pattern;
  const targetSteps = new Set<number>();
  for (let i = 0; i < selectedNoteIds.length; i++) targetSteps.add(parseNoteId(selectedNoteIds[i]!).stepIdx);
  const buckets = bucketNotesByStep(notesFromTrack(pattern.tracks[trackIdx], 60, pattern.scale), stepCount);
  const nextNotes: RollStepNote[] = [];
  for (let s = 0; s < stepCount; s++) {
    const stepNotes = buckets[s];
    if (!stepNotes) continue;
    if (!targetSteps.has(s) || stepNotes.length < 3) {
      for (let i = 0; i < stepNotes.length; i++) nextNotes.push(stepNotes[i]!);
      continue;
    }
    stepNotes.sort((a, b) => a.midi - b.midi);
    const dropIdx = stepNotes.length - 2;
    for (let i = 0; i < stepNotes.length; i++) if (i !== dropIdx) nextNotes.push(stepNotes[i]!);
    const target = stepNotes[dropIdx]!;
    nextNotes.push({ ...target, midi: Math.max(0, target.midi - 12) });
  }
  return withTrackNotes(pattern, trackIdx, nextNotes, stepCount);
}
export function humanizeSelectedNotes(
  pattern: SequencerPattern,
  trackIdx: number,
  selectedNoteIds: readonly RollNoteId[],
  stepCount: number,
  velocityJitter = 8,
  gateJitter = 0.05
): SequencerPattern {
  const selected = new Set(selectedNoteIds);
  const notes = notesFromTrack(pattern.tracks[trackIdx], 60, pattern.scale).map((n) => {
    if (selected.size > 0 && !selected.has(noteId(n))) return n;
    const seed = (n.stepIdx * 17 + n.midi * 31) % 100;
    const vOffset = Math.round(((seed / 50) - 1) * velocityJitter);
    const gOffset = (((seed % 20) / 10) - 1) * gateJitter;
    return { ...n, velocity: Math.max(1, Math.min(127, n.velocity + vOffset)), gate: Math.max(0.1, Math.min(MAX_NOTE_GATE_STEPS, Number((n.gate + gOffset).toFixed(3)))) };
  });
  return withTrackNotes(pattern, trackIdx, notes, stepCount);
}
export function arpeggiateSelectedNotes(
  pattern: SequencerPattern,
  trackIdx: number,
  selectedNoteIds: readonly RollNoteId[],
  direction: "up" | "down" | "updown" = "up",
  stepCount: number,
  stepInterval = 1
): { pattern: SequencerPattern; nextSelection: RollNoteId[] } {
  if (selectedNoteIds.length === 0) return { pattern, nextSelection: [...selectedNoteIds] };
  const allNotes = notesFromTrack(pattern.tracks[trackIdx], 60, pattern.scale);
  const selectedSet = new Set(selectedNoteIds);
  const targetStepSet = new Set<number>();
  for (let i = 0; i < selectedNoteIds.length; i++) targetStepSet.add(parseNoteId(selectedNoteIds[i]!).stepIdx);
  const targetSteps = [...targetStepSet].sort((a, b) => a - b);

  // O(N) cell map keyed by packed integer (stepIdx << 7) | midi — avoids O(N^2) filter/copy per arpeggio note
  const cellMap = new Map<number, RollStepNote>();
  const byStepSelected = new Map<number, RollStepNote[]>();
  for (let i = 0; i < allNotes.length; i++) {
    const n = allNotes[i]!;
    cellMap.set((n.stepIdx << 7) | (n.midi & 0x7f), n);
    if (selectedSet.has(noteId(n))) {
      let arr = byStepSelected.get(n.stepIdx);
      if (!arr) { arr = []; byStepSelected.set(n.stepIdx, arr); }
      arr.push(n);
    }
  }
  const newSelectedIds: RollNoteId[] = [];
  for (let ti = 0; ti < targetSteps.length; ti++) {
    const s = targetSteps[ti]!;
    // Re-read notes currently at step s that belong to selectedSet (handles overlap from earlier targetSteps)
    const raw = byStepSelected.get(s);
    if (!raw) continue;
    const chordNotes: RollStepNote[] = [];
    for (let i = 0; i < raw.length; i++) {
      const n = raw[i]!;
      const cur = cellMap.get((s << 7) | (n.midi & 0x7f));
      if (cur !== undefined) chordNotes.push(cur);
    }
    if (chordNotes.length <= 1) {
      for (let i = 0; i < chordNotes.length; i++) newSelectedIds.push(noteId(chordNotes[i]!));
      continue;
    }
    for (let i = 0; i < chordNotes.length; i++) cellMap.delete((s << 7) | (chordNotes[i]!.midi & 0x7f));
    chordNotes.sort((a, b) => a.midi - b.midi);
    const sequence =
      direction === "up"
        ? chordNotes
        : direction === "down"
          ? [...chordNotes].reverse()
          : [...chordNotes, ...chordNotes.slice(1, -1).reverse()];
    for (let idx = 0; idx < sequence.length; idx++) {
      const n = sequence[idx]!;
      const targetStep = s + idx * stepInterval;
      if (targetStep < stepCount) {
        const key = (targetStep << 7) | (n.midi & 0x7f);
        const newNote: RollStepNote = { ...n, stepIdx: targetStep, gate: Math.min(n.gate, 0.8) };
        cellMap.delete(key);
        cellMap.set(key, newNote);
        newSelectedIds.push(noteId(newNote));
      }
    }
  }
  const updatedPattern = withTrackNotes(pattern, trackIdx, [...cellMap.values()], stepCount);
  return { pattern: updatedPattern, nextSelection: newSelectedIds };
}
export interface ChordProgressionDef {
  id: string;
  name: { zh: string; en: string };
  romanNumerals: string;
  degrees: number[];
  desc: { zh: string; en: string };
}
export const CHORD_PROGRESSIONS: readonly ChordProgressionDef[] = [
  {
    id: "pop_4chords",
    name: { zh: "流行黄金四和弦", en: "Pop 4-Chords" },
    romanNumerals: "I - V - vi - IV",
    degrees: [1, 5, 6, 4],
    desc: { zh: "流行乐最具爆发力的万能进行", en: "Classic uplifting anthemic pop chord progression" },
  },
  {
    id: "emotional_6415",
    name: { zh: "流行与EDM抒情", en: "Emotional Lift" },
    romanNumerals: "vi - IV - I - V",
    degrees: [6, 4, 1, 5],
    desc: { zh: "深情优美，常用于电音与流行慢歌副歌", en: "Powerful emotional arc, popular in EDM and vocal ballads" },
  },
  {
    id: "jazz_2516",
    name: { zh: "爵士与新灵魂 2-5-1", en: "Jazz & Neo-Soul 2-5-1" },
    romanNumerals: "ii - V - I - vi",
    degrees: [2, 5, 1, 6],
    desc: { zh: "爵士、R&B与Lo-Fi的核心顺滑解决进行", en: "Standard jazz cadence with smooth harmonic resolution" },
  },
  {
    id: "royal_road_4536",
    name: { zh: "王道进行 (J-Pop)", en: "Royal Road (4-5-3-6)" },
    romanNumerals: "IV - V - iii - vi",
    degrees: [4, 5, 3, 6],
    desc: { zh: "日本流行与City Pop标志性感人旋律进行", en: "Iconic Japanese pop and City Pop chord sequence" },
  },
  {
    id: "epic_minor_1637",
    name: { zh: "暗黑史诗小调", en: "Epic Minor (1-6-3-7)" },
    romanNumerals: "i - VI - III - VII",
    degrees: [1, 6, 3, 7],
    desc: { zh: "Synthwave、Trap与史诗配乐经典骨架", en: "Staple of Synthwave, Cinematic and Dark Trap" },
  },
  {
    id: "blues_rock_1415",
    name: { zh: "布鲁斯与摇滚", en: "Blues & Rock (1-4-1-5)" },
    romanNumerals: "I - IV - I - V",
    degrees: [1, 4, 1, 5],
    desc: { zh: "经典布鲁斯、放克与摇滚律动循环", en: "Root blues and raw rock harmonic cycle" },
  },
  {
    id: "dorian_funk_14",
    name: { zh: "放克双和弦", en: "Dorian Funk Vamp" },
    romanNumerals: "i - IV",
    degrees: [1, 4],
    desc: { zh: "Daft Punk 与 Nu-Disco 标志性双和弦律动", en: "Signature two-chord vamp for Nu-Disco and French House" },
  },
  {
    id: "canon_8chords",
    name: { zh: "帕赫贝尔卡农", en: "Canon Progression" },
    romanNumerals: "I - V - vi - iii - IV - I - IV - V",
    degrees: [1, 5, 6, 3, 4, 1, 4, 5],
    desc: { zh: "帕赫贝尔经典卡农进行，优雅庄重", en: "Timeless classical progression with majestic voice leading" },
  },
] as const;
export function resolveProgressionChords(
  scaleStr: string | undefined | null,
  progression: ChordProgressionDef,
  options?: { chordStyle?: VoicingStyle; baseOctave?: number; }
): Array<{ rootMidi: number; chordNotes: number[]; roman: string }> {
  const { root, scaleId } = parseScaleString(scaleStr ?? undefined);
  const scale = SCALES[scaleId] || SCALES.minor;
  const rootIndex = (NOTE_NAMES as readonly string[]).indexOf(root);
  const baseOctave = options?.baseOctave ?? 4;
  const tonicMidi = 12 * (baseOctave + 1) + (rootIndex >= 0 ? rootIndex : 0);
  const chordStyle = options?.chordStyle ?? "triad";
  const romanParts = progression.romanNumerals.split(/[\s-]+/).filter((p) => p.length > 0);
  return progression.degrees.map((degree, idx) => {
    const degOffset = Math.max(1, degree) - 1;
    const intervalIdx = degOffset % scale.intervals.length;
    const octaveOffset = Math.floor(degOffset / scale.intervals.length) * 12;
    const semitone = scale.intervals[intervalIdx] + octaveOffset;
    const chordRootMidi = tonicMidi + semitone;
    const chordNotes = chordVoicingForStep(chordRootMidi, scaleStr ?? undefined, { style: chordStyle });
    return {
      rootMidi: chordRootMidi,
      chordNotes,
      roman: romanParts[idx] || `${degree}`,
    };
  });
}
export interface ProgressionInstance { chordIdx: number; stepIdx: number; span: number; gate: number; }
export interface ProgressionPlan {
  chords: Array<{ rootMidi: number; chordNotes: number[]; roman: string }>;
  instances: ProgressionInstance[];
  stepsPerChord: number;
  stepsPerBeat: number;
  cycleSteps: number;
  placedChords: number;
  cycles: number;
  truncated: boolean;
  start: number;
}
export function previewProgressionNotes(
  scaleStr: string | undefined | null,
  progression: ChordProgressionDef,
  stepCount: number,
  stepsPerBar: number,
  options?: { chordStyle?: VoicingStyle; baseOctave?: number; startStep?: number; velocity?: number; gate?: number; }
): ProgressionPlan {
  const chords = resolveProgressionChords(scaleStr, progression, { chordStyle: options?.chordStyle ?? "triad", baseOctave: options?.baseOctave ?? 4 });
  const total = chords.length;
  const bar = Math.max(1, Math.round(stepsPerBar));
  const beat = Math.max(1, Math.round(bar / 4));
  const start = Math.max(0, Math.min(Math.max(0, stepCount - 1), options?.startStep ?? 0));
  const availableSteps = Math.max(1, stepCount - start);
  const gateFor = (span: number) =>
    options?.gate != null
      ? Math.max(0.1, Math.min(MAX_NOTE_GATE_STEPS, options.gate))
      : Math.max(0.1, Math.min(MAX_NOTE_GATE_STEPS, Number((span * 0.9).toFixed(2))));
  if (total === 0) {
    return { chords, instances: [], stepsPerChord: beat, stepsPerBeat: beat, cycleSteps: 0, placedChords: 0, cycles: 0, truncated: false, start };
  }
  const stepsPerChord =
    [bar, Math.max(beat, Math.round(bar / 2)), beat].find((steps) => steps * total <= availableSteps) ??
    beat;
  const placedChords = Math.min(total, Math.max(1, Math.floor(availableSteps / stepsPerChord)));
  const cycleSteps = placedChords * stepsPerChord;
  const instances: ProgressionInstance[] = [];
  for (let cursor = 0; cursor < availableSteps; ) {
    const span = Math.min(stepsPerChord, availableSteps - cursor);
    if (span < beat && instances.length > 0) {
      const prev = instances[instances.length - 1];
      prev.span += span;
      prev.gate = gateFor(prev.span);
      break;
    }
    instances.push({ chordIdx: instances.length % placedChords, stepIdx: start + cursor, span, gate: gateFor(span) });
    cursor += span;
  }
  return {
    chords,
    instances,
    stepsPerChord,
    stepsPerBeat: beat,
    cycleSteps,
    placedChords,
    cycles: Math.max(1, Math.ceil(availableSteps / Math.max(1, cycleSteps))),
    truncated: placedChords < total,
    start,
  };
}
export function applyChordProgression(
  pattern: SequencerPattern,
  trackIdx: number,
  progression: ChordProgressionDef,
  stepCount: number,
  stepsPerBar: number,
  options?: { chordStyle?: VoicingStyle; baseOctave?: number; startStep?: number; velocity?: number; gate?: number; }
): SequencerPattern {
  const plan = previewProgressionNotes(pattern.scale, progression, stepCount, stepsPerBar, options);
  if (plan.chords.length === 0 || plan.instances.length === 0) return pattern;
  const velocity = options?.velocity ?? 100;
  const preservedNotes = notesFromTrack(pattern.tracks[trackIdx], 60, pattern.scale).filter(
    (n) => n.stepIdx < plan.start
  );
  const newNotes: RollStepNote[] = [...preservedNotes];
  for (const instance of plan.instances) {
    if (instance.stepIdx >= stepCount) continue;
    const chord = plan.chords[instance.chordIdx];
    if (!chord) continue;
    for (const midi of chord.chordNotes) {
      newNotes.push({ stepIdx: instance.stepIdx, midi, gate: instance.gate, velocity });
    }
  }
  return withTrackNotes(pattern, trackIdx, newNotes, stepCount);
}
