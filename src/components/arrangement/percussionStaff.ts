export type PercussionVoiceIndex = 1 | 2;
export interface PercussionVoice {
  note: number;
  role?: string;
  piece: string;
  key: string;
  notehead?: string;
  display: { step: string; octave: number };
  line: number;
  voice: PercussionVoiceIndex;
  source: string;
  because: string;
}
const PERCUSSION_TUTORIAL = "MusicXML 4.0 — Percussion (W3C), https://www.w3.org/2021/06/musicxml40/tutorial/percussion/";
export const PERCUSSION_VOICES: readonly PercussionVoice[] = [
  {
    note: 36,
    role: "kick",
    piece: "Bass Drum 1",
    key: "f/4",
    display: { step: "F", octave: 4 },
    line: 1.5,
    voice: 2,
    source: `${PERCUSSION_TUTORIAL}: "the bottom A space is used for the bass drum" (bass clef), read under a percussion clef.`,
    because:
      "The kick is the lowest drum in the kit, so it takes the lowest position the tutorial names — " +
      "the bottom space (F4 under a percussion clef). The tutorial's own A2-in-bass-clef→F4-in-percussion-clef " +
      "arithmetic is what 'bottom space' means here.",
  },
  {
    note: 38,
    role: "snare",
    piece: "Acoustic Snare",
    key: "c/5",
    display: { step: "C", octave: 5 },
    line: 3.5,
    voice: 2,
    source: `${PERCUSSION_TUTORIAL}: "The E space is used for the snare drum" (bass clef), read under a percussion clef.`,
    because:
      "The snare is the kit's central voice and the tutorial puts it on the middle space; under a percussion clef " +
      "that space is C5, and the two drum noteheads therefore sit a third apart rather than on one line, which is " +
      "what keeps a kick-snare figure readable.",
  },
  {
    note: 42,
    role: "hihat",
    piece: "Closed Hi-Hat",
    key: "g/5/x2",
    notehead: "x2",
    display: { step: "G", octave: 5 },
    line: 5.5,
    voice: 1,
    source: `${PERCUSSION_TUTORIAL}: "the top space (B in bass clef) is used for … hi-hat (x notehead)", converted as B3 (bass clef) → G5 (percussion clef) — the tutorial's own worked conversion of that row.`,
    because:
      "A hat is a cymbal, and cymbals go above the kit's drums so the busy voice does not collide with the snare. " +
      "The tutorial's own conversion puts that B3 row at G5 under a percussion clef, i.e. **just above the top " +
      "line**, and it gets the **x notehead**, because that is how the tutorial spells a cymbal and it is what " +
      "tells a reader 'metal, not a drum head' at a glance.",
  },
  {
    note: 82,
    role: "percussion",
    piece: "Shaker",
    key: "a/5/x2",
    notehead: "x2",
    display: { step: "A", octave: 5 },
    line: 6,
    voice: 1,
    source:
      `${PERCUSSION_TUTORIAL}: the same "top space … (x notehead)" row as the hat, one position higher, which is ` +
      "the spacing the tutorial's own cymbal/hi-hat pair uses — two instruments of one kind on adjacent positions.",
    because:
      "`percussion` is the lane the data puts `rim_shaker` on (GM 82, see `DRUM_ROLE_NOTES`), and a shaker is the " +
      "kit's highest, shortest voice; the tutorial's own solution for two metal/shaker voices in one staff is to " +
      "give them adjacent positions and the x notehead, so this row does exactly that rather than inventing a " +
      "different spelling.",
  },
];
const PERCUSSION_NOTE_NUMBERS: readonly number[] = PERCUSSION_VOICES.map((voice) => voice.note);
const BY_NOTE = new Map(PERCUSSION_VOICES.map((voice) => [voice.note, voice]));
const BY_KEY = new Map(PERCUSSION_VOICES.map((voice) => [voice.key, voice]));
export const PERCUSSION_FALLBACK = "c/5";
const FALLBACK_VOICE: PercussionVoice = BY_KEY.get(PERCUSSION_FALLBACK) as PercussionVoice;
export function percussionVoiceFor(note: number): PercussionVoice | undefined {
  return BY_NOTE.get(note);
}
export function percussionVoiceAtKey(key: string): PercussionVoice | undefined {
  return BY_KEY.get(key);
}
export function percussionPlacementFor(note: number): { key: string; position: string; notehead?: string; mapped: boolean; voice?: PercussionVoice; voiceIndex: PercussionVoiceIndex; } {
  const voice = percussionVoiceFor(note);
  if (voice) {
    return { key: voice.key, position: voice.key.split("/").slice(0, 2).join("/"), ...(voice.notehead ? { notehead: voice.notehead } : {}), mapped: true, voice, voiceIndex: voice.voice };
  }
  return {
    key: FALLBACK_VOICE.key,
    position: PERCUSSION_FALLBACK,
    ...(FALLBACK_VOICE.notehead ? { notehead: FALLBACK_VOICE.notehead } : {}),
    mapped: false,
    voiceIndex: FALLBACK_VOICE.voice,
  };
}
export function percussionPlanNotices(notes: readonly { pitch: number }[]): string[] {
  const unlisted = [...new Set(notes.filter((note) => !percussionVoiceFor(note.pitch)).map((note) => note.pitch))].sort(
    (a, b) => a - b
  );
  return unlisted.map(
    (note) =>
      `GM percussion note ${note} is not in the table in src/components/arrangement/percussionStaff.ts, so it is ` +
      `written at ${PERCUSSION_FALLBACK} (${FALLBACK_VOICE.piece}) and is not lost — add a row to PERCUSSION_VOICES ` +
      `with this note's line, notehead and its reason to place it as its own instrument.`
  );
}
export const PERCUSSION_VOICE_ORDER: readonly { voice: PercussionVoiceIndex; stems: "up" | "down" }[] = [{ voice: 1, stems: "up" }, { voice: 2, stems: "down" }];
const PERCUSSION_STEM_FOR_VOICE: Record<PercussionVoiceIndex, "up" | "down"> = {
  1: PERCUSSION_VOICE_ORDER.find((order) => order.voice === 1)!.stems,
  2: PERCUSSION_VOICE_ORDER.find((order) => order.voice === 2)!.stems,
};
export interface PercussionMeasureEntry {
  kind: "note" | "rest";
  duration: string;
  dots: number;
  positions: string[];
  keys: string[];
  notes: number[];
  noteheads: Array<string | undefined>;
  mapped: boolean;
}
export interface PercussionVoicePlan { voice: PercussionVoiceIndex; stems: "up" | "down"; entries: PercussionMeasureEntry[]; complete: boolean; }
export function planPercussionVoiceMeasure(
  notes: readonly { pitch: number; startBeats: number; lengthBeats: number }[],
  measureIndex: number,
  voice: PercussionVoiceIndex,
  beatsPerBar: number,
  rhythm: {
    durationName: (lengthBeats: number) => { name: string; dots: number };
    writtenBeats: (name: string, dots: number) => number;
    restsFor: (beats: number) => Array<{ duration: string; dots: number }>;
  },
  stepBeats = 0.25
): PercussionVoicePlan {
  const measureStart = measureIndex * beatsPerBar;
  const measureEnd = measureStart + beatsPerBar;
  const stems = PERCUSSION_STEM_FOR_VOICE[voice];
  const groups = new Map<number, { pitches: number[]; lengthBeats: number }>();
  for (const note of notes) {
    if (note.startBeats < measureStart || note.startBeats >= measureEnd) continue;
    if (percussionPlacementFor(note.pitch).voiceIndex !== voice) continue;
    const group = groups.get(note.startBeats);
    if (group) group.pitches.push(note.pitch);
    else groups.set(note.startBeats, { pitches: [note.pitch], lengthBeats: note.lengthBeats });
  }
  const empty = (): PercussionMeasureEntry => ({ kind: "rest", duration: "wr", dots: 0, positions: [], keys: [], notes: [], noteheads: [], mapped: true });
  if (groups.size === 0) return { voice, stems, entries: [empty()], complete: true };
  const scored = [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([start, group]) => {
      const { name, dots } = rhythm.durationName(group.lengthBeats);
      const placements = group.pitches.map((pitch) => ({ pitch, ...percussionPlacementFor(pitch) }));
      return { start, name, dots, placements };
    });
  const written: Array<{ at: number; name: string; dots: number; placements: Array<ReturnType<typeof percussionPlacementFor> & { pitch: number }>; }> = [];
  let cursor = measureStart;
  for (const chord of scored) {
    const snapped = Math.round(chord.start / stepBeats) * stepBeats;
    const at = Math.max(cursor, Math.min(snapped, measureEnd - stepBeats));
    written.push({ at, name: chord.name, dots: chord.dots, placements: chord.placements });
    cursor = at + rhythm.writtenBeats(chord.name, chord.dots);
  }
  const entryFor = (chord: (typeof written)[number]): PercussionMeasureEntry => ({
    kind: "note",
    duration: chord.name,
    dots: chord.dots,
    positions: chord.placements.map((placement) => placement.position),
    keys: chord.placements.map((placement) => placement.key),
    notes: chord.placements.map((placement) => placement.pitch),
    noteheads: chord.placements.map((placement) => placement.notehead),
    mapped: chord.placements.every((placement) => placement.mapped),
  });
  if (cursor > measureEnd + 1e-9) {
    return { voice, stems, entries: written.map(entryFor), complete: false };
  }
  const entries: PercussionMeasureEntry[] = [];
  let at = measureStart;
  for (const chord of written) {
    for (const rest of rhythm.restsFor(chord.at - at)) {
      entries.push({ kind: "rest", duration: rest.duration, dots: rest.dots, positions: [], keys: [], notes: [], noteheads: [], mapped: true });
    }
    entries.push(entryFor(chord));
    at = chord.at + rhythm.writtenBeats(chord.name, chord.dots);
  }
  for (const rest of rhythm.restsFor(measureEnd - at)) {
    entries.push({ kind: "rest", duration: rest.duration, dots: rest.dots, positions: [], keys: [], notes: [], noteheads: [], mapped: true });
  }
  return { voice, stems, entries, complete: true };
}
export function planPercussionMeasure(
  notes: readonly { pitch: number; startBeats: number; lengthBeats: number }[],
  measureIndex: number,
  beatsPerBar = 4,
  rhythm: {
    durationName: (lengthBeats: number) => { name: string; dots: number };
    writtenBeats: (name: string, dots: number) => number;
    restsFor: (beats: number) => Array<{ duration: string; dots: number }>;
  },
  stepBeats = 0.25
): PercussionVoicePlan[] {
  return PERCUSSION_VOICE_ORDER.map((order) =>
    planPercussionVoiceMeasure(notes, measureIndex, order.voice, beatsPerBar, rhythm, stepBeats)
  );
}
