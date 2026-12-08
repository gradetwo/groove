import type { ArrangementV2, NoteEvent, TrackRegion } from "../types/arrangementV2";
export const DEFAULT_REGION_BARS = 8;
export const MIN_REGION_BARS = 1;
export function normaliseTrackRegion(region: TrackRegion | undefined, bars: number): TrackRegion | undefined {
  if (region === undefined) return undefined;
  if (!Number.isFinite(region.startBar) || !Number.isFinite(region.endBar)) return undefined;
  const total = Math.max(MIN_REGION_BARS, bars);
  const start = Math.max(0, Math.min(total - MIN_REGION_BARS, region.startBar));
  const end = Math.max(start + MIN_REGION_BARS, Math.min(total, region.endBar));
  if (start === 0 && end === total) return undefined;
  return { startBar: start, endBar: end };
}
export function sameTrackRegion(a: TrackRegion | undefined, b: TrackRegion | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.startBar === b.startBar && a.endBar === b.endBar;
}
export interface NoteMiniature { x: number; y: number; width: number; alpha: number; pitch: number; }
export interface ArrangementRegion {
  trackId: string;
  startBar: number;
  endBar: number;
  startBeats: number;
  endBeats: number;
  notes: readonly NoteEvent[];
  miniatures: NoteMiniature[];
}
export const BEATS_PER_BAR = 4;
export function regionBars(arrangement: ArrangementV2): number {
  return arrangement.bars ?? DEFAULT_REGION_BARS;
}
export function deriveNoteMiniatures(notes: readonly NoteEvent[], startBeats: number, endBeats: number): NoteMiniature[] {
  const span = endBeats - startBeats;
  if (!(span > 0) || notes.length === 0) return [];
  let lowest = notes[0]!.pitch;
  let highest = notes[0]!.pitch;
  for (const note of notes) {
    if (note.pitch < lowest) lowest = note.pitch;
    if (note.pitch > highest) highest = note.pitch;
  }
  const pitchRange = highest - lowest;
  return notes.map((note) => {
    const rawStart = Math.max(startBeats, Math.min(endBeats, note.startBeats));
    const rawEnd = Math.max(startBeats, Math.min(endBeats, note.startBeats + Math.max(0, note.lengthBeats)));
    return { x: (rawStart - startBeats) / span, y: pitchRange === 0 ? 0.5 : (highest - note.pitch) / pitchRange, width: Math.max(rawEnd - rawStart, span / 400) / span, alpha: Math.min(1, Math.max(0.15, (Number.isFinite(note.velocity) ? note.velocity : 100) / 127)), pitch: note.pitch };
  });
}
export function deriveArrangementRegions(arrangement: ArrangementV2): ArrangementRegion[] {
  const bars = regionBars(arrangement);
  const fallback: TrackRegion = { startBar: 0, endBar: bars };
  return arrangement.tracks.map((track) => {
    const range = normaliseTrackRegion(track.region, bars) ?? fallback;
    const startBeats = range.startBar * BEATS_PER_BAR;
    const endBeats = range.endBar * BEATS_PER_BAR;
    const notes = arrangement.notesByTrack?.[track.id] ?? [];
    return { trackId: track.id, startBar: range.startBar, endBar: range.endBar, startBeats, endBeats, notes, miniatures: deriveNoteMiniatures(notes, startBeats, endBeats) };
  });
}
export function miniaturesFor(arrangement: ArrangementV2, trackId: string): NoteMiniature[] {
  const notes = arrangement.notesByTrack?.[trackId] ?? [];
  const bars = regionBars(arrangement);
  const range = normaliseTrackRegion(arrangement.tracks.find((track) => track.id === trackId)?.region, bars) ?? { startBar: 0, endBar: bars };
  return deriveNoteMiniatures(notes, range.startBar * BEATS_PER_BAR, range.endBar * BEATS_PER_BAR);
}
