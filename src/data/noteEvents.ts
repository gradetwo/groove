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
  for (const note of notes) {
    const index = Math.round(note.startBeats / STEP_BEATS);
    if (index < 0 || index >= stepCount) continue;
    steps[index] = 1;
    pitches[index] = pitches[index] === 0 ? note.pitch : Math.min(pitches[index]!, note.pitch);
  }
  return { steps, pitches };
}
export interface CollapsedNoteColumn { step: number; keptPitch: number; droppedPitches: number[]; notes: number; }
export function stackFromNotes(notes: readonly NoteEvent[], stepCount: number): (number[] | null)[] {
  const stacks = new Map<number, number[]>();
  for (const note of notes) {
    const index = Math.round(note.startBeats / STEP_BEATS);
    if (index < 0 || index >= stepCount) continue;
    const stack = stacks.get(index);
    if (stack) stack.push(note.pitch);
    else stacks.set(index, [note.pitch]);
  }
  return Array.from({ length: stepCount }, (_, step) => {
    const stack = stacks.get(step);
    return stack && stack.length > 0 ? stack : null;
  });
}
export function collapsedNoteColumns(notes: readonly NoteEvent[], stepCount: number): CollapsedNoteColumn[] {
  const stacks = new Map<number, number[]>();
  stackFromNotes(notes, stepCount).forEach((stack, step) => {
    if (stack && stack.length > 0) stacks.set(step, stack);
  });
  const columns: CollapsedNoteColumn[] = [];
  for (const step of [...stacks.keys()].sort((a, b) => a - b)) {
    const stack = stacks.get(step)!;
    if (stack.length < 2) continue;
    let keptPitch = stack[0]!;
    for (const pitch of stack) if (pitch < keptPitch) keptPitch = pitch;
    columns.push({ step, keptPitch, droppedPitches: stack.filter((pitch) => pitch !== keptPitch), notes: stack.length });
  }
  return columns;
}
export function notesFromSteps(
  steps: readonly number[],
  { pitches, velocity = 100, lengthBeats = STEP_BEATS }: { pitches?: readonly number[]; velocity?: number; lengthBeats?: number } = {}
): NoteEvent[] {
  const notes: NoteEvent[] = [];
  steps.forEach((value, index) => {
    if (!value) return;
    notes.push({ pitch: pitches?.[index] ?? 60, startBeats: index * STEP_BEATS, lengthBeats, velocity });
  });
  return notes;
}
export function addNote(notes: readonly NoteEvent[], note: NoteEvent): NoteEvent[] {
  const kept = notes.filter((existing) => !(existing.pitch === note.pitch && sameGridPosition(existing, note)));
  return sortNotes([...kept, note]);
}
export function removeNote(notes: readonly NoteEvent[], { pitch, startBeats }: { pitch: number; startBeats: number }): NoteEvent[] {
  return notes.filter((note) => !(note.pitch === pitch && sameGridPosition(note, { pitch, startBeats } as NoteEvent)));
}
export function moveNote(
  notes: readonly NoteEvent[],
  from: { pitch: number; startBeats: number },
  to: { pitch: number; startBeats: number }
): NoteEvent[] {
  const moving = notes.find((note) => note.pitch === from.pitch && sameGridPosition(note, { pitch: from.pitch, startBeats: from.startBeats } as NoteEvent));
  if (!moving) return [...notes];
  const occupied = notes.some((note) => note !== moving && note.pitch === to.pitch && sameGridPosition(note, { pitch: to.pitch, startBeats: to.startBeats } as NoteEvent));
  if (occupied) return [...notes];
  const moved: NoteEvent = { ...moving, pitch: to.pitch, startBeats: Math.max(0, to.startBeats) };
  return sortNotes(notes.map((note) => (note === moving ? moved : note)));
}
export function setNoteVelocity(
  notes: readonly NoteEvent[],
  at: { pitch: number; startBeats: number },
  velocity: number
): NoteEvent[] {
  const clamped = Math.max(1, Math.min(127, Math.round(velocity)));
  return notes.map((note) =>
    note.pitch === at.pitch && sameGridPosition(note, { pitch: at.pitch, startBeats: at.startBeats } as NoteEvent)
      ? { ...note, velocity: clamped }
      : note
  );
}
export function setNoteSyllable(
  notes: readonly NoteEvent[],
  at: { pitch: number; startBeats: number },
  syllable: string
): NoteEvent[] {
  const trimmed = syllable.trim().slice(0, 8);
  return notes.map((note) =>
    note.pitch === at.pitch && sameGridPosition(note, { pitch: at.pitch, startBeats: at.startBeats } as NoteEvent)
      ? trimmed === "" ? { ...note, syllable: undefined } : { ...note, syllable: trimmed }
      : note
  );
}
export function setNoteLength(
  notes: readonly NoteEvent[],
  at: { pitch: number; startBeats: number },
  lengthBeats: number
): NoteEvent[] {
  return notes.map((note) =>
    note.pitch === at.pitch && sameGridPosition(note, { pitch: at.pitch, startBeats: at.startBeats } as NoteEvent)
      ? { ...note, lengthBeats: Math.max(STEP_BEATS, lengthBeats) }
      : note
  );
}
export function snapToStep(beats: number): number {
  return Math.round(beats / STEP_BEATS) * STEP_BEATS;
}
export function sortNotes(notes: readonly NoteEvent[]): NoteEvent[] {
  return [...notes].sort((a, b) => a.startBeats - b.startBeats || a.pitch - b.pitch);
}
function sameGridPosition(a: NoteEvent, b: NoteEvent): boolean {
  return Math.round(a.startBeats / STEP_BEATS) === Math.round(b.startBeats / STEP_BEATS);
}
export function stepCountFor(notes: readonly NoteEvent[], bars: number | undefined, stepsPerBar: number = STEPS_PER_BAR): number {
    const perBar = Math.max(1, Math.round(stepsPerBar));
    const stated = Math.max(1, Math.round(bars ?? 0)) * perBar;
    const needed = notes.reduce((longest, note) => Math.max(longest, Math.round(note.startBeats * STEPS_PER_BEAT) + 1), 0);
    const spanned = Math.max(perBar, stated, needed);
    return Math.ceil(spanned / perBar) * perBar;
}
