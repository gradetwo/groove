import { resolveInstrumentNote } from "../../audio/sfz/instrument";
import { stepPitches, stepVelocity } from "../../data/noteLayer";
import type { SampleAsset } from "../../data/sampleCatalogue";
import type { SequencerTrack } from "../../types/genre";
export type CoverageAsset = Pick<SampleAsset, "assetId" | "sfz">;
export interface SampledKeyCoverage { keys: readonly number[]; first: number; last: number; holes: readonly number[]; }
export const MIDI_KEYS = 128;
export function sampledKeyCoverage(
  asset: CoverageAsset,
  sfzText: string,
  options: { velocity?: number } = {}
): SampledKeyCoverage | null {
  const keys: number[] = [];
  for (let note = 0; note < MIDI_KEYS; note += 1) {
    if (resolveInstrumentNote(asset, sfzText, note, options).ok) keys.push(note);
  }
  if (keys.length === 0) return null;
  const first = keys[0]!;
  const last = keys[keys.length - 1]!;
  const holes: number[] = [];
  let cursor = 0;
  for (let note = first; note <= last; note += 1) {
    if (keys[cursor] === note) {
      cursor += 1;
      continue;
    }
    holes.push(note);
  }
  return { keys, first, last, holes };
}
export interface WrittenNote { step: number; pitch: number; velocity: number; }
export function writtenNotesOf(lane: Pick<SequencerTrack, "steps" | "pitches" | "pitch" | "velocity">): WrittenNote[] {
  const notes: WrittenNote[] = [];
  (lane.steps ?? []).forEach((value, step) => {
    if (!value) return;
    const pitches = stepPitches(lane as SequencerTrack, step);
    if (pitches.length === 0) return;
    const velocity = Math.round(stepVelocity(lane as SequencerTrack, step) * 127);
    for (const pitch of pitches) notes.push({ step, pitch, velocity });
  });
  return notes;
}
export function writtenRange(notes: readonly WrittenNote[]): { first: number; last: number } | undefined {
  if (notes.length === 0) return undefined;
  let first = notes[0]!.pitch;
  let last = notes[0]!.pitch;
  for (const note of notes) {
    if (note.pitch < first) first = note.pitch;
    if (note.pitch > last) last = note.pitch;
  }
  return { first, last };
}
export function notesOutsideCoverage(
  asset: CoverageAsset,
  sfzText: string,
  notes: readonly WrittenNote[]
): WrittenNote[] {
  return notes.filter(
    (note) => !resolveInstrumentNote(asset, sfzText, note.pitch, { velocity: note.velocity }).ok
  );
}
export function keyRuns(keys: readonly number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (const key of keys) {
    const open = runs[runs.length - 1];
    if (open && key === open[1] + 1) {
      open[1] = key;
      continue;
    }
    runs.push([key, key]);
  }
  return runs;
}
