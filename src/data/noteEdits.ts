import type { LaneNote, NoteTrackId } from "./noteLayer";
const EPSILON = 1e-6;
function nearestGrid(startStep: number, grid: number): { line: number; distance: number } {
  const line = Math.round(startStep / grid) * grid;
  return { line, distance: Math.abs(startStep - line) };
}
export function quantiseNotes(notes: readonly LaneNote[], grid: number, strength = 1): LaneNote[] {
  if (!(grid > 0) || !Number.isFinite(grid)) return [...notes];
  const amount = Math.min(1, Math.max(0, Number.isFinite(strength) ? strength : 1));
  return notes.map((note) => {
    const { line } = nearestGrid(note.startStep, grid);
    if (Math.abs(note.startStep - line) < EPSILON || amount === 0) return { ...note };
    return { ...note, startStep: note.startStep + (line - note.startStep) * amount };
  });
}
export function swingNotes(notes: readonly LaneNote[], amount: number, stepsPerBeat = 4): LaneNote[] {
  if (!(stepsPerBeat > 0) || !Number.isFinite(stepsPerBeat)) return [...notes];
  const halfBeat = stepsPerBeat / 2;
  const requested = Number.isFinite(amount) ? amount : 0;
  if (requested === 0) return notes.map((note) => ({ ...note }));
  const delay = Math.min(1, Math.abs(requested)) * (stepsPerBeat / 6);
  return notes.map((note) => {
    const withinBeat = ((note.startStep % stepsPerBeat) + stepsPerBeat) % stepsPerBeat;
    const isOffBeat = Math.abs(withinBeat - halfBeat) < EPSILON;
    if (!isOffBeat) return { ...note };
    return { ...note, startStep: note.startStep + delay };
  });
}
export type ScaleDegrees = readonly number[];
export function snapNotesToScale(notes: readonly LaneNote[], degrees: ScaleDegrees): LaneNote[] {
  const set = [...new Set(degrees.filter((degree) => Number.isFinite(degree)).map((degree) => ((degree % 12) + 12) % 12))];
  if (set.length === 0) return [...notes];
  return notes.map((note) => {
    if (note.pitch <= 0) return { ...note };
    const pitchClass = ((note.pitch % 12) + 12) % 12;
    if (set.includes(pitchClass)) return { ...note };
    let best = note.pitch;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let delta = -6; delta <= 6; delta += 1) {
      const candidate = note.pitch + delta;
      const candidateClass = ((candidate % 12) + 12) % 12;
      if (!set.includes(candidateClass)) continue;
      const distance = Math.abs(delta);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = candidate;
      }
    }
    return { ...note, pitch: best };
  });
}
export function transposeNotes(notes: readonly LaneNote[], semitones: number): LaneNote[] {
  const delta = Math.round(Number.isFinite(semitones) ? semitones : 0);
  if (delta === 0) return notes.map((note) => ({ ...note }));
  return notes.map((note) => {
    if (note.pitch <= 0) return { ...note };
    return { ...note, pitch: Math.min(127, Math.max(1, note.pitch + delta)) };
  });
}
export function setNoteLength(notes: readonly LaneNote[], durationSteps: number, minimum = 1 / 32): LaneNote[] {
  const length = Number.isFinite(durationSteps) ? Math.max(minimum, durationSteps) : minimum;
  return notes.map((note) => ({ ...note, durationSteps: length }));
}
export function notesForTrack(notes: readonly LaneNote[], trackId: NoteTrackId): LaneNote[] {
  return notes.filter((note) => note.trackId === trackId);
}
