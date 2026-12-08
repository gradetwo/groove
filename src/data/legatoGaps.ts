import type { ArrangementV2, NoteEvent, TrackV2 } from "../types/arrangementV2";
export interface LegatoGap {
  trackId: string;
  trackName: string;
  gaps: Array<{ fromBeats: number; toBeats: number; gapBeats: number }>;
  missing: number;
  touching: number;
  notes: number;
}
const MAX_REPORTED_GAPS = 5;
const EPSILON = 1e-6;
function looksSustained(notes: readonly NoteEvent[]): boolean {
  if (notes.length < 2) return false;
  const byStart = new Map<number, number>();
  for (const note of notes) {
    const key = Math.round(note.startBeats * 1e6) / 1e6;
    byStart.set(key, (byStart.get(key) ?? 0) + 1);
  }
  const chordal = [...byStart.values()].some((count) => count >= 2);
  const mean = notes.reduce((sum, note) => sum + note.lengthBeats, 0) / notes.length;
  return chordal || mean >= 1;
}
export function legatoGapsFor(arrangement: ArrangementV2): LegatoGap[] {
  const notesByTrack = (arrangement.notesByTrack ?? {}) as Record<string, NoteEvent[] | undefined>;
  const reports: LegatoGap[] = [];
  for (const track of arrangement.tracks as readonly TrackV2[]) {
    const notes = [...(notesByTrack[track.id] ?? [])].sort((a, b) => a.startBeats - b.startBeats || a.pitch - b.pitch);
    if (!looksSustained(notes)) continue;
    let missing = 0;
    let touching = 0;
    const gaps: LegatoGap["gaps"] = [];
    const chords = new Map<number, NoteEvent[]>();
    for (const note of notes) {
      const key = Math.round(note.startBeats * 1e6) / 1e6;
      chords.set(key, [...(chords.get(key) ?? []), note]);
    }
    const onsets = [...chords.keys()].sort((a, b) => a - b);
    for (let index = 0; index < onsets.length - 1; index += 1) {
      const current = chords.get(onsets[index]!)!;
      const next = chords.get(onsets[index + 1]!)!;
      const end = Math.max(...current.map((note) => note.startBeats + note.lengthBeats));
      const nextStart = Math.min(...next.map((note) => note.startBeats));
      const gapBeats = nextStart - end;
      if (gapBeats < -EPSILON) continue;
      if (gapBeats <= EPSILON) touching += 1;
      missing += 1;
      if (gaps.length < MAX_REPORTED_GAPS) {
        gaps.push({ fromBeats: round3(current[0]!.startBeats), toBeats: round3(nextStart), gapBeats: round3(gapBeats) });
      }
    }
    if (missing > 0) reports.push({ trackId: track.id, trackName: track.name, gaps, missing, touching, notes: notes.length });
  }
  return reports;
}
function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
export function legatoGapNote(reports: readonly LegatoGap[]): string | null {
  if (reports.length === 0) return null;
  const parts = reports.map((report) => {
    const touching = report.touching > 0 ? `, ${report.touching} of them ending exactly where the next begins` : "";
    const first = report.gaps[0];
    const where = first ? `; first at beats ${first.fromBeats}→${first.toBeats} (${first.gapBeats} beats of silence)` : "";
    return `${report.trackName} (${report.trackId}): ${report.missing} seam(s) across ${report.notes} note(s)${touching}${where}`;
  });
  return (
    `legatoGaps: ${parts.join(" | ")}. ` +
    "A sustained bed (strings, pads) reads as connected when each note's lengthBeats reaches past the next chord's start, so the releases overlap; " +
    "the notes above release before the next chord sounds. This is reported rather than changed — a plucked or percussive part wants the gap."
  );
}
