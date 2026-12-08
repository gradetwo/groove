import type { NoteEvent } from "../types/arrangementV2";
export const STEPS_PER_BEAT = 4;
export const STEPS_PER_BAR = 16;
export const STEP_BEATS = 1 / STEPS_PER_BEAT;
export function beatsPerBar(timeSignature?: string): number {
  const match = /^(\d+)\s*\/\s*(\d+)$/.exec((timeSignature ?? "").trim());
  if (!match) return 4;
  const perBar = Number(match[1]);
  const unit = Number(match[2]);
  if (!Number.isFinite(perBar) || !Number.isFinite(unit) || perBar <= 0 || unit <= 0) return 4;
  return (perBar * 4) / unit;
}
export function stepsPerBarFor(timeSignature?: string): number {
  return Math.max(1, Math.round(beatsPerBar(timeSignature) * STEPS_PER_BEAT));
}
export interface StepView { steps: number[]; pitches: number[]; }
export function stepsFromNotes(notes: readonly NoteEvent[], stepCount: number): StepView {
  const steps = new Array<number>(stepCount).fill(0);
  const pitches = new Array<number>(stepCount).fill(0);
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i]!;
    const index = Math.round(note.startBeats * STEPS_PER_BEAT);
    if (index < 0 || index >= stepCount) continue;
    steps[index] = 1;
    const prev = pitches[index]!;
    pitches[index] = prev === 0 ? note.pitch : note.pitch < prev ? note.pitch : prev;
  }
  return { steps, pitches };
}
export interface CollapsedNoteColumn { step: number; keptPitch: number; droppedPitches: number[]; notes: number; }
export function stackFromNotes(notes: readonly NoteEvent[], stepCount: number): (number[] | null)[] {
  const out = new Array<number[] | null>(stepCount).fill(null);
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i]!;
    const index = Math.round(note.startBeats * STEPS_PER_BEAT);
    if (index < 0 || index >= stepCount) continue;
    const stack = out[index];
    if (stack) stack.push(note.pitch);
    else out[index] = [note.pitch];
  }
  return out;
}
export function collapsedNoteColumns(notes: readonly NoteEvent[], stepCount: number): CollapsedNoteColumn[] {
  const stacks = stackFromNotes(notes, stepCount);
  const columns: CollapsedNoteColumn[] = [];
  for (let step = 0; step < stepCount; step++) {
    const stack = stacks[step];
    if (!stack || stack.length < 2) continue;
    let keptPitch = stack[0]!;
    for (let i = 1; i < stack.length; i++) if (stack[i]! < keptPitch) keptPitch = stack[i]!;
    const droppedPitches: number[] = [];
    for (let i = 0; i < stack.length; i++) if (stack[i]! !== keptPitch) droppedPitches.push(stack[i]!);
    columns.push({ step, keptPitch, droppedPitches, notes: stack.length });
  }
  return columns;
}
export function notesFromSteps(
  steps: readonly number[],
  { pitches, velocity = 100, lengthBeats = STEP_BEATS }: { pitches?: readonly number[]; velocity?: number; lengthBeats?: number } = {}
): NoteEvent[] {
  const notes: NoteEvent[] = [];
  for (let index = 0; index < steps.length; index++) {
    if (!steps[index]) continue;
    notes.push({ pitch: pitches?.[index] ?? 60, startBeats: index * STEP_BEATS, lengthBeats, velocity });
  }
  return notes;
}
function isSorted(notes: readonly NoteEvent[]): boolean {
  for (let i = 1; i < notes.length; i++) {
    const prev = notes[i - 1]!;
    const curr = notes[i]!;
    if (prev.startBeats > curr.startBeats || (prev.startBeats === curr.startBeats && prev.pitch > curr.pitch)) return false;
  }
  return true;
}
export function addNote(notes: readonly NoteEvent[], note: NoteEvent): NoteEvent[] {
  const targetStep = Math.round(note.startBeats * STEPS_PER_BEAT);
  const targetPitch = note.pitch;
  if (isSorted(notes)) {
    // Fast O(N) copy + sorted insertion without O(N log N) re-sort
    const out: NoteEvent[] = [];
    let inserted = false;
    for (let i = 0; i < notes.length; i++) {
      const existing = notes[i]!;
      if (existing.pitch === targetPitch && Math.round(existing.startBeats * STEPS_PER_BEAT) === targetStep) continue;
      if (!inserted && (note.startBeats < existing.startBeats || (note.startBeats === existing.startBeats && note.pitch <= existing.pitch))) {
        out.push(note);
        inserted = true;
      }
      out.push(existing);
    }
    if (!inserted) out.push(note);
    return out;
  }
  const kept: NoteEvent[] = [];
  for (let i = 0; i < notes.length; i++) {
    const existing = notes[i]!;
    if (!(existing.pitch === targetPitch && Math.round(existing.startBeats * STEPS_PER_BEAT) === targetStep)) kept.push(existing);
  }
  kept.push(note);
  return kept.sort((a, b) => a.startBeats - b.startBeats || a.pitch - b.pitch);
}
export function removeNote(notes: readonly NoteEvent[], { pitch, startBeats }: { pitch: number; startBeats: number }): NoteEvent[] {
  const targetStep = Math.round(startBeats * STEPS_PER_BEAT);
  const out: NoteEvent[] = [];
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i]!;
    if (!(note.pitch === pitch && Math.round(note.startBeats * STEPS_PER_BEAT) === targetStep)) out.push(note);
  }
  return out;
}
export function moveNote(
  notes: readonly NoteEvent[],
  from: { pitch: number; startBeats: number },
  to: { pitch: number; startBeats: number }
): NoteEvent[] {
  const fromStep = Math.round(from.startBeats * STEPS_PER_BEAT);
  let movingIdx = -1;
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i]!;
    if (note.pitch === from.pitch && Math.round(note.startBeats * STEPS_PER_BEAT) === fromStep) {
      movingIdx = i;
      break;
    }
  }
  if (movingIdx === -1) return [...notes];
  const moving = notes[movingIdx]!;
  const toStep = Math.round(to.startBeats * STEPS_PER_BEAT);
  for (let i = 0; i < notes.length; i++) {
    if (i === movingIdx) continue;
    const note = notes[i]!;
    if (note.pitch === to.pitch && Math.round(note.startBeats * STEPS_PER_BEAT) === toStep) return [...notes];
  }
  const moved: NoteEvent = { ...moving, pitch: to.pitch, startBeats: Math.max(0, to.startBeats) };
  const next = notes.slice();
  next[movingIdx] = moved;
  return next.sort((a, b) => a.startBeats - b.startBeats || a.pitch - b.pitch);
}
export function setNoteVelocity(
  notes: readonly NoteEvent[],
  at: { pitch: number; startBeats: number },
  velocity: number
): NoteEvent[] {
  const clamped = Math.max(1, Math.min(127, Math.round(velocity)));
  const targetStep = Math.round(at.startBeats * STEPS_PER_BEAT);
  const out = new Array<NoteEvent>(notes.length);
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i]!;
    out[i] = note.pitch === at.pitch && Math.round(note.startBeats * STEPS_PER_BEAT) === targetStep
      ? { ...note, velocity: clamped }
      : note;
  }
  return out;
}
export function setNoteSyllable(
  notes: readonly NoteEvent[],
  at: { pitch: number; startBeats: number },
  syllable: string
): NoteEvent[] {
  const trimmed = syllable.trim().slice(0, 8);
  const targetStep = Math.round(at.startBeats * STEPS_PER_BEAT);
  const out = new Array<NoteEvent>(notes.length);
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i]!;
    out[i] = note.pitch === at.pitch && Math.round(note.startBeats * STEPS_PER_BEAT) === targetStep
      ? trimmed === "" ? { ...note, syllable: undefined } : { ...note, syllable: trimmed }
      : note;
  }
  return out;
}
export function setNoteLength(
  notes: readonly NoteEvent[],
  at: { pitch: number; startBeats: number },
  lengthBeats: number
): NoteEvent[] {
  const nextLen = Math.max(STEP_BEATS, lengthBeats);
  const targetStep = Math.round(at.startBeats * STEPS_PER_BEAT);
  const out = new Array<NoteEvent>(notes.length);
  for (let i = 0; i < notes.length; i++) {
    const note = notes[i]!;
    out[i] = note.pitch === at.pitch && Math.round(note.startBeats * STEPS_PER_BEAT) === targetStep
      ? { ...note, lengthBeats: nextLen }
      : note;
  }
  return out;
}
export function snapToStep(beats: number): number {
  return Math.round(beats * STEPS_PER_BEAT) * STEP_BEATS;
}
export function sortNotes(notes: readonly NoteEvent[]): NoteEvent[] {
  return [...notes].sort((a, b) => a.startBeats - b.startBeats || a.pitch - b.pitch);
}
export function stepCountFor(notes: readonly NoteEvent[], bars: number | undefined, stepsPerBar: number = STEPS_PER_BAR): number {
  const perBar = Math.max(1, Math.round(stepsPerBar));
  const stated = Math.max(1, Math.round(bars ?? 0)) * perBar;
  let needed = 0;
  for (let i = 0; i < notes.length; i++) {
    const s = Math.round(notes[i]!.startBeats * STEPS_PER_BEAT) + 1;
    if (s > needed) needed = s;
  }
  const spanned = Math.max(perBar, stated, needed);
  return Math.ceil(spanned / perBar) * perBar;
}
