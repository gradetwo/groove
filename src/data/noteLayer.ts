import type { SequencerTrack } from "../types/genre";
export type NoteTrackId = SequencerTrack["track_id"];
export interface LaneNote { trackId: NoteTrackId; pitch: number; startStep: number; durationSteps: number; velocity: number; pan?: number; cents?: number; }
export function laneLength(track: SequencerTrack, patternSteps: number): number {
  const own = Number(track.trackLength);
  return Number.isFinite(own) && own > 0 ? Math.floor(own) : Math.max(1, Math.floor(patternSteps));
}
export function stepVelocity(track: SequencerTrack, step: number): number {
  const value = track.velocity?.[step];
  return (Number.isFinite(value) ? (value as number) : 100) / 127;
}
export function stepDuration(track: SequencerTrack, step: number): number {
  const value = track.gate?.[step];
  return Number.isFinite(value) && (value as number) > 0 ? (value as number) : 0.8;
}
export function stepPitches(track: SequencerTrack, step: number): number[] {
  const stack = track.pitches?.[step];
  if (Array.isArray(stack) && stack.length > 0) {
    return stack.filter((note): note is number => Number.isFinite(note) && note > 0);
  }
  const root = track.pitch?.[step];
  return Number.isFinite(root) && (root as number) > 0 ? [root as number] : [];
}
export function notesFromLane(track: SequencerTrack, patternSteps: number): LaneNote[] {
  const length = laneLength(track, patternSteps);
  const notes: LaneNote[] = [];
  for (let step = 0; step < length; step += 1) {
    if (!(track.steps?.[step] > 0)) continue;
    const velocity = stepVelocity(track, step);
    const duration = stepDuration(track, step);
    const pitches = stepPitches(track, step);
    const subdivisions = ratchetSubdivisions(track, step);
    const span = duration / subdivisions;
    for (let hit = 0; hit < subdivisions; hit += 1) {
      const startStep = step + (hit * duration) / subdivisions;
      for (const pitch of pitches.length ? pitches : [0]) {
        notes.push({ trackId: track.track_id, pitch, startStep, durationSteps: span, velocity });
      }
    }
  }
  return notes;
}
function ratchetSubdivisions(track: SequencerTrack, step: number): number {
  const value = Math.round(Number(track.ratchet?.[step] ?? 1));
  return [1, 2, 3, 4, 8].includes(value) ? value : 1;
}
interface LaneArrays { steps: number[]; pitch: (number | null)[]; velocity: number[]; gate?: number[]; pitches?: (number[] | null)[]; }
const EPSILON = 1e-6;
const isWholeStep = (value: number): boolean => Math.abs(value - Math.round(value)) < EPSILON;
export function laneFromNotes(notes: readonly LaneNote[], length: number): LaneArrays | null {
  if (!Number.isFinite(length) || length <= 0) return null;
  const size = Math.max(1, Math.floor(length));
  const steps: number[] = new Array(size).fill(0);
  const pitch: (number | null)[] = new Array(size).fill(null);
  const velocity: number[] = new Array(size).fill(0);
  const gate: number[] = new Array(size).fill(0.8);
  const stacks: Array<Map<number, LaneNote>> = Array.from({ length: size }, () => new Map());
  for (const note of notes) {
    if (!isWholeStep(note.startStep)) return null;
    if (!(note.durationSteps > 0)) return null;
    const step = Math.round(note.startStep);
    if (step < 0 || step >= size) return null;
    const stack = stacks[step];
    if (stack.has(note.pitch)) return null;
    for (const other of stack.values()) {
      if (Math.abs(other.velocity - note.velocity) > EPSILON) return null;
      if (Math.abs(other.durationSteps - note.durationSteps) > EPSILON) return null;
    }
    stack.set(note.pitch, note);
  }
  const stacksOut: (number[] | null)[] = new Array(size).fill(null);
  for (let step = 0; step < size; step += 1) {
    const stack = stacks[step];
    if (stack.size === 0) continue;
    const [first] = stack.values();
    const pitches = [...stack.keys()].sort((a, b) => a - b);
    const isDrum = pitches[0] === 0;
    if (isDrum && pitches.length > 1) return null;
    steps[step] = 1;
    velocity[step] = Math.round(first.velocity * 127);
    gate[step] = first.durationSteps;
    pitch[step] = isDrum ? null : pitches[0];
    if (pitches.length > 1) stacksOut[step] = pitches;
  }
  const hasStack = stacksOut.some((entry) => entry !== null);
  const hasGate = gate.some((value) => Math.abs(value - 0.8) > EPSILON);
  return { steps, pitch, velocity, ...(hasGate ? { gate } : {}), ...(hasStack ? { pitches: stacksOut } : {}) };
}
export function laneStaysOnGrid(notes: readonly LaneNote[], length: number): boolean {
  return laneFromNotes(notes, length) !== null;
}
export interface TimedNote { note: number; time: number; duration: number; velocity: number; pan?: number; cents?: number; }
export function laneNotesToTimed(
  notes: readonly LaneNote[],
  options: { bpm: number;  stepsPerBeat?: number }
): TimedNote[] {
  const bpm = Number(options.bpm);
  const stepsPerBeat = Number(options.stepsPerBeat ?? 4);
  if (!(bpm > 0) || !(stepsPerBeat > 0)) return [];
  const secondsPerStep = 60 / bpm / stepsPerBeat;
  return notes.map((note) => ({ note: note.pitch, time: note.startStep * secondsPerStep, duration: Math.max(secondsPerStep / 32, note.durationSteps * secondsPerStep), velocity: note.velocity, ...(note.pan === undefined ? {} : { pan: note.pan }), ...(note.cents === undefined ? {} : { cents: note.cents }) }));
}
export function isOnGrid(notes: readonly LaneNote[]): boolean {
  return notes.every((note) => Math.abs(note.startStep - Math.round(note.startStep)) < EPSILON);
}
