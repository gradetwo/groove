import type { NoteEvent } from "../types/arrangementV2";
export const DIVISIONS_PER_QUARTER = 4;
const STEP_NAMES = ["C", "C", "D", "D", "E", "F", "F", "G", "G", "A", "A", "B"] as const;
const SHARP = [false, true, false, true, false, false, true, false, true, false, true, false];
export interface MusicXmlOptions { title?: string; beatsPerMeasure?: number; beatType?: number; tempoBpm?: number; partName?: string; }
export function pitchToMusicXml(pitch: number): { step: string; alter?: number; octave: number } {
  const octave = Math.floor(pitch / 12) - 1;
  const step = STEP_NAMES[pitch % 12]!;
  return SHARP[pitch % 12] ? { step, alter: 1, octave } : { step, octave };
}
export function noteTypeFor(durationInQuarters: number): string | null {
  const table: [number, string][] = [[4, "whole"], [2, "half"], [1, "quarter"], [0.5, "eighth"], [0.25, "sixteenth"]];
  const found = table.find(([quarters]) => Math.abs(quarters - durationInQuarters) < 1e-9);
  return found ? found[1] : null;
}
interface Written { pitches: number[]; startDivision: number; duration: number; tiedFrom?: boolean; tiedTo?: boolean; rest?: boolean; }
function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function lyricTextOf(note: NoteEvent): string | undefined {
  const trimmed = note.syllable?.trim();
  return trimmed ? trimmed : undefined;
}
function splitAtBarlines(startBeats: number, lengthBeats: number, beatsPerMeasure: number): { startBeats: number; lengthBeats: number; tiedFrom: boolean; tiedTo: boolean }[] {
  const pieces: { startBeats: number; lengthBeats: number; tiedFrom: boolean; tiedTo: boolean }[] = [];
  let remaining = Math.max(0, lengthBeats);
  let at = Math.max(0, startBeats);
  for (let guard = 0; guard < 512 && remaining > 1e-9; guard += 1) {
    const measureEnd = (Math.floor(at / beatsPerMeasure) + 1) * beatsPerMeasure;
    const piece = Math.min(remaining, measureEnd - at);
    pieces.push({ startBeats: at, lengthBeats: piece, tiedFrom: pieces.length > 0, tiedTo: piece < remaining - 1e-9 });
    at += piece;
    remaining -= piece;
  }
  return pieces;
}
export function notesToMeasures(notes: readonly NoteEvent[], bars: number, options: MusicXmlOptions = {}): string[] {
  const beatsPerMeasure = options.beatsPerMeasure ?? 4;
  const measureCount = Math.max(1, Math.round(bars));
  const divisionsPerBeat = divisionsFor(notes);
  const ordered = [...notes].filter((note) => note.pitch >= 0 && note.pitch <= 127).sort((a, b) => a.startBeats - b.startBeats || a.pitch - b.pitch);
  const groups = new Map<string, { startBeats: number; lengthBeats: number; pitches: number[]; syllable?: string }>();
  for (const note of ordered) {
    const startBeats = Math.max(0, note.startBeats);
    const lengthBeats = Math.max(note.lengthBeats, 0.25);
    const key = `${Math.round(startBeats * 1e6)}:${Math.round(lengthBeats * 1e6)}`;
    const syllable = lyricTextOf(note);
    const existing = groups.get(key);
    if (existing) {
      existing.pitches.push(note.pitch);
      if (existing.syllable === undefined && syllable !== undefined) existing.syllable = syllable;
    } else groups.set(key, { startBeats, lengthBeats, pitches: [note.pitch], ...(syllable === undefined ? {} : { syllable }) });
  }
  const groupList = [...groups.entries()].map(([key, group]) => ({ key, ...group })).sort((a, b) => a.startBeats - b.startBeats || a.lengthBeats - b.lengthBeats);
  const measures: string[] = [];
  const voiceOf = new Map<string, number>();
  const pieces = groupList
    .flatMap((group) =>
      splitAtBarlines(group.startBeats, group.lengthBeats, beatsPerMeasure).map((piece) => ({ group, startBeats: piece.startBeats, lengthBeats: piece.lengthBeats, measureIndex: Math.floor(piece.startBeats / beatsPerMeasure), tiedFrom: piece.tiedFrom, tiedTo: piece.tiedTo, voice: -1 }))
    )
    .sort((a, b) => a.startBeats - b.startBeats || a.group.lengthBeats - b.group.lengthBeats);
  const voiceEnds: number[] = [];
  const heldByContinuation = new Map<number, number>();
  for (let index = 0; index < measureCount; index += 1) {
    for (const piece of pieces) {
      if (piece.measureIndex !== index) continue;
      if (piece.voice !== -1) {
        voiceOf.set(piece.group.key, piece.voice);
        continue;
      }
      if (voiceOf.has(piece.group.key)) continue;
      let voice = -1;
      for (let candidate = 0; candidate < voiceEnds.length; candidate += 1) {
        if ((heldByContinuation.get(candidate) ?? -1) >= index) continue;
        const end = voiceEnds[candidate] ?? 0;
        const endsAtABarline = Math.abs(end / beatsPerMeasure - Math.floor(end / beatsPerMeasure)) < 1e-9;
        const reusable = endsAtABarline ? end <= piece.startBeats + 1e-9 : Math.floor(end / beatsPerMeasure) < index && end <= piece.startBeats + 1e-9;
        if (reusable) {
          voice = candidate;
          break;
        }
      }
      if (voice === -1) {
        voice = voiceEnds.length;
        voiceEnds.push(0);
      }
      voiceOf.set(piece.group.key, voice);
      voiceEnds[voice] = piece.startBeats + piece.lengthBeats;
      for (const later of pieces) {
        if (later.voice !== -1 || later.group !== piece.group) continue;
        later.voice = voice;
        if (later.tiedFrom) {
          heldByContinuation.set(voice, Math.max(heldByContinuation.get(voice) ?? -1, later.measureIndex));
        }
      }
    }
    const measureStart = index * beatsPerMeasure * divisionsPerBeat;
    const measureEnd = measureStart + beatsPerMeasure * divisionsPerBeat;
    const eventsByVoice = new Map<number, { startDivision: number; duration: number; pitches: number[]; tiedFrom?: boolean; tiedTo?: boolean; syllable?: string }[]>();
    for (const piece of pieces) {
      if (piece.measureIndex !== index || piece.voice < 0) continue;
      const startDivision = Math.round(piece.startBeats * divisionsPerBeat);
      if (startDivision < measureStart || startDivision >= measureEnd) continue;
      const duration = Math.max(1, Math.round(piece.lengthBeats * divisionsPerBeat));
      const events = eventsByVoice.get(piece.voice) ?? [];
      const chord = events.find((event) => event.startDivision === startDivision && event.duration === duration && event.tiedFrom === piece.tiedFrom);
      if (chord) {
        chord.pitches.push(...piece.group.pitches);
        if (chord.syllable === undefined && piece.group.syllable !== undefined) chord.syllable = piece.group.syllable;
      } else {
        events.push({ startDivision, duration, pitches: [...piece.group.pitches], tiedFrom: piece.tiedFrom, tiedTo: piece.tiedTo, ...(piece.group.syllable === undefined ? {} : { syllable: piece.group.syllable }) });
      }
      eventsByVoice.set(piece.voice, events);
    }
    for (const events of eventsByVoice.values()) events.sort((a, b) => a.startDivision - b.startDivision);
    const body: string[] = [];
    if (index === 0) {
      body.push(
        `      <attributes>\n` +
          `        <divisions>${divisionsPerBeat}</divisions>\n` +
          `        <key><fifths>0</fifths></key>\n` +
          `        <time><beats>${beatsPerMeasure}</beats><beat-type>${options.beatType ?? 4}</beat-type></time>\n` +
          `        <clef><sign>G</sign><line>2</line></clef>\n` +
          `      </attributes>`
      );
      if (options.tempoBpm !== undefined) {
        const perMinute = Math.round(options.tempoBpm);
        body.push(
          `      <direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${perMinute}</per-minute></metronome></direction-type><sound tempo="${perMinute}"/></direction>`
        );
      }
    }
    const soundingVoices = [...eventsByVoice.keys()].sort((a, b) => a - b);
    const voices = soundingVoices.length > 0 ? soundingVoices : [0];
    voices.forEach((voice, position) => {
      if (position > 0) body.push(`      <backup><duration>${measureEnd - measureStart}</duration></backup>`);
      const voiceNumber = voice + 1;
      const events = eventsByVoice.get(voice) ?? [];
      let cursor = measureStart;
      for (const event of events) {
        let gap = event.startDivision - cursor;
        while (gap > 0) {
          const piece = Math.min(gap, 4 * divisionsPerBeat);
          body.push(`      <note><rest/><duration>${piece}</duration><voice>${voiceNumber}</voice>${typeElement(piece, divisionsPerBeat)}</note>`);
          gap -= piece;
        }
        const [first, ...rest] = event.pitches;
        body.push(noteElement(first!, event, voiceNumber, false, divisionsPerBeat));
        for (const pitch of rest) body.push(noteElement(pitch, event, voiceNumber, true, divisionsPerBeat));
        cursor = event.startDivision + event.duration;
      }
      if (events.length > 0 || position === 0) {
        let tail = measureEnd - cursor;
        while (tail > 0) {
          const piece = Math.min(tail, 4 * divisionsPerBeat);
          body.push(`      <note><rest/><duration>${piece}</duration><voice>${voiceNumber}</voice>${typeElement(piece, divisionsPerBeat)}</note>`);
          tail -= piece;
        }
      }
    });
    measures.push(`    <measure number="${index + 1}">\n${body.join("\n")}\n    </measure>`);
  }
  return measures;
}
function typeElement(duration: number, divisionsPerBeat: number): string {
  const type = noteTypeFor(duration / divisionsPerBeat);
  return type ? `<type>${type}</type>` : "";
}
function noteElement(
  pitch: number,
  event: { duration: number; tiedFrom?: boolean; tiedTo?: boolean; syllable?: string },
  voice: number,
  isChordMember: boolean,
  divisionsPerBeat: number
): string {
  const { step, alter, octave } = pitchToMusicXml(pitch);
  const lyric =
    !isChordMember && !event.tiedFrom && event.syllable
      ? `        <lyric number="1"><syllabic>single</syllabic><text>${escapeXml(event.syllable)}</text></lyric>`
      : "";
  const parts = [
    `      <note>`,
    isChordMember ? `        <chord/>` : "",
    `        <pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ""}<octave>${octave}</octave></pitch>`,
    `        <duration>${event.duration}</duration>`,
    event.tiedTo ? `        <tie type="start"/>` : "",
    event.tiedFrom ? `        <tie type="stop"/>` : "",
    `        <voice>${voice}</voice>`,
    typeElement(event.duration, divisionsPerBeat) ? `        ${typeElement(event.duration, divisionsPerBeat)}` : "",
    event.tiedTo || event.tiedFrom
      ? `        <notations>${event.tiedTo ? `<tied type="start"/>` : ""}${event.tiedFrom ? `<tied type="stop"/>` : ""}</notations>`
      : "",
    lyric,
    `      </note>`,
  ];
  return parts.filter((line) => line !== "").join("\n");
}
function divisionsFor(notes: readonly NoteEvent[], cap = 960): number {
  const closeEnough = (value: number, divisions: number): boolean => Math.abs(value - Math.round(value * divisions) / divisions) < 5e-4;
  const values = [...notes.map((note) => note.startBeats), ...notes.map((note) => note.lengthBeats)];
  for (const candidate of [4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 240, 320, 480, 960]) {
    if (candidate > cap) break;
    if (values.every((value) => closeEnough(value, candidate))) return candidate;
  }
  return cap;
}
export function toMusicXmlScore(
  parts: ReadonlyArray<{ notes: readonly NoteEvent[]; options?: MusicXmlOptions }>,
  bars: number,
  options: { title?: string } = {}
): string {
  const bodies = parts.map((part, index) => {
    const partOptions = { ...options, ...(part.options ?? {}) };
    const measures = notesToMeasures(part.notes, bars, partOptions);
    return { id: `P${index + 1}`, name: escapeXml(part.options?.partName ?? `Part ${index + 1}`), measures };
  });
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">\n` +
    `<score-partwise version="4.0">\n` +
    `  <work><work-title>${escapeXml(options.title ?? "Untitled")}</work-title></work>\n` +
    `  <part-list>\n` +
    bodies.map((body) => `    <score-part id="${body.id}"><part-name>${body.name}</part-name></score-part>`).join("\n") +
    `\n  </part-list>\n` +
    bodies.map((body) => `  <part id="${body.id}">\n${body.measures.join("\n")}\n  </part>`).join("\n") +
    `\n</score-partwise>\n`
  );
}
export function toMusicXml(notes: readonly NoteEvent[], bars: number, options: MusicXmlOptions = {}): string {
  return toMusicXmlScore([{ notes, options }], bars, options);
}
