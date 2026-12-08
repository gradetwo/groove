import type { ArrangementV2, NoteEvent, TrackKindV2 } from "../types/arrangementV2";
import { beatsPerBar } from "./noteEvents";
export const ARRANGEMENT_MIDI_DIVISION = 480;
const CONDUCTOR_TRACK_NAME = "Conductor";
const MELODIC_CHANNELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];
export interface ArrangementToMidiOptions { division?: number; conductorName?: string; transposeSemitones?: number; }
export interface ArrangementMidiTempoEvent { tick: number; atBar: number; bpm: number; }
export interface ArrangementMidiTrack { id: string; name: string; kind: TrackKindV2; channel: number; notes: number; }
export interface ArrangementMidiFile {
  bytes: Uint8Array;
  format: 1;
  division: number;
  tracks: ArrangementMidiTrack[];
  notes: number;
  bpm: number;
  timeSignature: string;
  tempoEvents: ArrangementMidiTempoEvent[];
  problems: string[];
}
interface WriteEvent { tick: number; order: number; bytes: number[]; serial?: number; }
function writeVLQ(value: number): number[] {
  const bytes: number[] = [];
  let buffer = value & 0x7f;
  let rest = value >> 7;
  while (rest > 0) {
    buffer <<= 8;
    buffer |= 0x80;
    buffer += rest & 0x7f;
    rest >>= 7;
  }
  for (;;) {
    bytes.push(buffer & 0xff);
    if (buffer & 0x80) buffer >>= 8;
    else break;
  }
  return bytes;
}
function trackNameBytes(name: string): number[] {
  const text = [...new TextEncoder().encode(name)];
  return [0xff, 0x03, ...writeVLQ(text.length), ...text];
}
function lyricBytes(text: string): number[] {
  const bytes = [...new TextEncoder().encode(text)];
  return [0xff, 0x05, ...writeVLQ(bytes.length), ...bytes];
}
function tempoBytes(bpm: number): number[] {
  const microsecondsPerQuarter = Math.round(60_000_000 / bpm);
  return [0xff, 0x51, 0x03, (microsecondsPerQuarter >> 16) & 0xff, (microsecondsPerQuarter >> 8) & 0xff, microsecondsPerQuarter & 0xff];
}
function timeSignatureBytes(numerator: number, denominator: number): { bytes: number[]; exact: boolean } {
  const power = Math.max(0, Math.min(7, Math.round(Math.log2(denominator))));
  const exact = 2 ** power === denominator;
  const clocksPerClick = Math.max(1, Math.min(255, Math.round((24 * 4) / denominator)));
  return { bytes: [0xff, 0x58, 0x04, numerator & 0xff, power, clocksPerClick, 8], exact };
}
function trackChunk(events: WriteEvent[]): number[] {
  const sorted = [...events].sort((a, b) => a.tick - b.tick || a.order - b.order || (a.serial ?? 0) - (b.serial ?? 0));
  const body: number[] = [];
  let previous = 0;
  for (const event of sorted) {
    body.push(...writeVLQ(Math.max(0, event.tick - previous)), ...event.bytes);
    previous = event.tick;
  }
  body.push(0x00, 0xff, 0x2f, 0x00);
  const length = body.length;
  return [
    0x4d, 0x54, 0x72, 0x6b, // "MTrk"
    (length >>> 24) & 0xff,
    (length >>> 16) & 0xff,
    (length >>> 8) & 0xff,
    length & 0xff,
    ...body,
  ];
}
function readTimeSignature(signature: string | [number, number] | undefined): { numerator: number; denominator: number; text: string } {
  const sigStr = Array.isArray(signature) ? `${signature[0]}/${signature[1]}` : typeof signature === "string" ? signature : "";
  const match = /^(\d+)\s*\/\s*(\d+)$/.exec(sigStr.trim());
  const numerator = match ? Number(match[1]) : 4;
  const denominator = match ? Number(match[2]) : 4;
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || numerator <= 0 || denominator <= 0) {
    return { numerator: 4, denominator: 4, text: "4/4" };
  }
  return { numerator, denominator, text: `${numerator}/${denominator}` };
}
export function arrangementToMidi(arrangement: ArrangementV2, options: ArrangementToMidiOptions = {}): ArrangementMidiFile {
  const division = Math.max(1, Math.round(options.division ?? ARRANGEMENT_MIDI_DIVISION));
  const transposeSemitones = Math.round(options.transposeSemitones ?? 0);
  const bpm = Math.max(20, Math.min(300, Math.round(arrangement.bpm ?? 120)));
  const signature = readTimeSignature(arrangement.timeSignature);
  const meter = timeSignatureBytes(signature.numerator, signature.denominator);
  const beatsInBar = beatsPerBar(signature.text);
  const problems: string[] = [];
  if (!meter.exact) {
    const writtenPower = Math.max(0, Math.min(7, Math.round(Math.log2(signature.denominator))));
    problems.push(
      `the time signature ${signature.text} has a denominator that is not a power of two, which MIDI cannot write; the file states ${signature.numerator}/${2 ** writtenPower}`
    );
  }
  const byTick = new Map<number, ArrangementMidiTempoEvent>();
  const tempoEventFor = (atBar: number, value: number): ArrangementMidiTempoEvent => ({ tick: Math.round(atBar * beatsInBar * division), atBar, bpm: Math.max(20, Math.min(300, Math.round(value))) });
  const base = tempoEventFor(0, bpm);
  byTick.set(base.tick, base);
  for (const point of arrangement.tempoTrack ?? []) {
    const event = tempoEventFor(Math.max(0, Math.round(point.atBar)), point.bpm);
    byTick.set(event.tick, event);
  }
  const tempoEvents = [...byTick.values()].sort((a, b) => a.tick - b.tick || a.atBar - b.atBar);
  const conductorEvents: WriteEvent[] = [
    { tick: 0, order: -1, bytes: trackNameBytes(options.conductorName ?? CONDUCTOR_TRACK_NAME) },
    { tick: 0, order: -1, bytes: meter.bytes },
    ...tempoEvents.map((event) => ({ tick: event.tick, order: -1, bytes: tempoBytes(event.bpm) })),
  ];
  let roundedStarts = 0;
  let roundedLengths = 0;
  let clampedVelocities = 0;
  let clampedPitches = 0;
  let overlaps = 0;
  let notes = 0;
  const tracks: ArrangementMidiTrack[] = [];
  const chunks: number[][] = [trackChunk(conductorEvents)];
  let melodicIndex = 0;
  for (const track of arrangement.tracks) {
    if (track.kind === "folder") continue;
    const channel = track.kind === "drumkit" ? 9 : MELODIC_CHANNELS[melodicIndex++ % MELODIC_CHANNELS.length]!;
    const laneNotes = arrangement.notesByTrack?.[track.id] ?? [];
    const events: WriteEvent[] = [{ tick: 0, order: -1, bytes: trackNameBytes(track.name) }];
    const byPitch = new Map<number, NoteEvent[]>();
    for (const note of laneNotes) {
      const list = byPitch.get(note.pitch) ?? [];
      list.push(note);
      byPitch.set(note.pitch, list);
    }
    for (const list of byPitch.values()) {
      const sorted = [...list].sort((a, b) => a.startBeats - b.startBeats);
      for (let i = 1; i < sorted.length; i += 1) {
        if (sorted[i]!.startBeats < sorted[i - 1]!.startBeats + sorted[i - 1]!.lengthBeats - 1e-9) overlaps += 1;
      }
    }
    let serial = 0;
    for (const note of [...laneNotes].sort((a, b) => a.startBeats - b.startBeats || a.pitch - b.pitch)) {
      const rawStart = Math.max(0, note.startBeats) * division;
      const rawLength = Math.max(0, note.lengthBeats) * division;
      const startTick = Math.round(rawStart);
      const durationTicks = Math.max(1, Math.round(rawLength));
      if (Math.abs(rawStart - startTick) > 1e-9) roundedStarts += 1;
      if (Math.abs(rawLength - durationTicks) > 1e-9) roundedLengths += 1;
      const pitch = Math.round(note.pitch) + transposeSemitones;
      const velocity = Math.round(note.velocity);
      if (pitch < 0 || pitch > 127) clampedPitches += 1;
      if (velocity < 1 || velocity > 127) clampedVelocities += 1;
      const safePitch = Math.max(0, Math.min(127, pitch));
      const safeVelocity = Math.max(1, Math.min(127, velocity));
      const syllable = note.syllable?.trim();
      if (syllable) events.push({ tick: startTick, order: 1, serial: serial++, bytes: lyricBytes(syllable) });
      events.push({ tick: startTick, order: 1, serial: serial++, bytes: [0x90 | channel, safePitch, safeVelocity] });
      events.push({ tick: startTick + durationTicks, order: 0, serial: serial++, bytes: [0x80 | channel, safePitch, 0x40] });
      notes += 1;
    }
    chunks.push(trackChunk(events));
    tracks.push({ id: track.id, name: track.name, kind: track.kind, channel, notes: laneNotes.length });
  }
  if (roundedStarts > 0) {
    problems.push(`${roundedStarts} note(s) start between ticks at a division of ${division} and were rounded to the nearest one`);
  }
  if (roundedLengths > 0) {
    problems.push(`${roundedLengths} note(s) are not a whole number of ticks long at a division of ${division} and were rounded`);
  }
  if (clampedPitches > 0) problems.push(`${clampedPitches} note(s) had a pitch outside 0–127 and were clamped`);
  if (clampedVelocities > 0) {
    problems.push(`${clampedVelocities} note(s) had a velocity outside 1–127 and were clamped (a velocity of 0 is a note-off in MIDI)`);
  }
  if (overlaps > 0) {
    problems.push(
      `${overlaps} note(s) overlap another of the same pitch on one lane; MIDI cannot tell those apart, so a re-import pairs the note-offs first-in-first-out`
    );
  }
  const header = [
    0x4d, 0x54, 0x68, 0x64, // "MThd"
    0x00, 0x00, 0x00, 0x06, // header length
    0x00, 0x01, // format 1: several tracks, one part each
    (chunks.length >> 8) & 0xff,
    chunks.length & 0xff,
    (division >> 8) & 0xff,
    division & 0xff,
  ];
  return { bytes: new Uint8Array([...header, ...chunks.flat()]), format: 1, division, tracks, notes, bpm, timeSignature: signature.text, tempoEvents, problems };
}
