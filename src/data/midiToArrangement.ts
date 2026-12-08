import { parseMidiFile } from "../audio/MidiImporter";
import type { NoteEvent } from "../types/arrangementV2";
import type { ImportedPart } from "./musicxmlImport";
export interface MidiArrangementImport {
  parts: ImportedPart[];
  tempoBpm?: number;
  timeSignature?: string;
  division: number;
  format: number;
  problems: string[];
}
const UNRELEASED_NOTE_BEATS = 0.25;
export const DEFAULT_UNRELEASED_LENGTH_BEATS = UNRELEASED_NOTE_BEATS;
export function fromMidi(bytes: Uint8Array): MidiArrangementImport {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBufferLike;
  const parsed = parseMidiFile(buffer);
  const problems: string[] = [];
  const division = parsed.division > 0 ? parsed.division : 480;
  const byPart = new Map<string, { name: string; notes: NoteEvent[] }>();
  const format = parsed.format;
  const channelsPerTrack = new Map<number, Set<number>>();
  for (const note of parsed.notes) {
    const channels = channelsPerTrack.get(note.track) ?? new Set<number>();
    channels.add(note.channel);
    channelsPerTrack.set(note.track, channels);
  }
  let withoutLength = 0;
  for (const note of parsed.notes) {
    const splitByChannel = format === 0 && (channelsPerTrack.get(note.track)?.size ?? 0) > 1;
    const key = splitByChannel ? `${note.track}:${note.channel}` : String(note.track);
    const name = partName(parsed.trackNames[note.track], note, splitByChannel);
    const part = byPart.get(key) ?? { name, notes: [] };
    if (note.durationTicks === undefined) withoutLength += 1;
    part.notes.push({ pitch: note.note, startBeats: note.tick / division, lengthBeats: (note.durationTicks ?? division * UNRELEASED_NOTE_BEATS) / division, velocity: note.velocity, ...(note.syllable ? { syllable: note.syllable } : {}) });
    byPart.set(key, part);
  }
  const parts = [...byPart.values()]
    .filter((part) => part.notes.length > 0)
    // Sorted by start, then pitch, so two imports of the same file produce the same order and a criterion can compare them.
    .map((part) => ({
      ...part,
      notes: [...part.notes].sort((a, b) => a.startBeats - b.startBeats || a.pitch - b.pitch),
    }));
  const emptyTracks = [...byPart.values()].filter((part) => part.notes.length === 0).map((part) => part.name);
  if (parts.length === 0) problems.push("the file holds no notes");
  else if (emptyTracks.length > 0) {
    problems.push(`${emptyTracks.length} track(s) held no notes and are not parts: ${emptyTracks.join(", ")}`);
  }
  if (!parsed.tempoStated) {
    problems.push("the file states no tempo, so the arrangement's own default applies rather than a number read from the file");
  }
  if (withoutLength > 0) {
    problems.push(
      `${withoutLength} note(s) were never released by the file, so they were given the default length of ${UNRELEASED_NOTE_BEATS} beats`
    );
  }
  return { parts, ...(parsed.tempoStated ? { tempoBpm: parsed.bpm } : {}), ...(parsed.timeSignature === undefined ? {} : { timeSignature: parsed.timeSignature }), division, format: parsed.format, problems };
}
function partName(trackName: string | undefined, note: { track: number; channel: number }, splitByChannel: boolean): string {
  const named = trackName?.trim();
  if (named) return splitByChannel ? `${named} (channel ${note.channel + 1})` : named;
  return splitByChannel ? `Track ${note.track + 1} (channel ${note.channel + 1})` : `Track ${note.track + 1}`;
}
