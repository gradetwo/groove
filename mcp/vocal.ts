import { generateMelody } from "./melody";
import { validateProsody } from "./prosody";
import type { SequencerPattern, SequencerTrack } from "../src/types/genre";
export interface SetVocalMelodyInput {
  pattern: SequencerPattern;
  track?: string;
  syllables: string[];
  tones: number[];
  pitches?: number[];
  seed?: number;
  tonic?: number;
  mode?: "major" | "minor";
}
export interface SetVocalMelodyResult {
  pattern: SequencerPattern;
  trackId: string;
  notes: Array<{ index: number; syllable: string; tone: number; pitch: number; step: number }>;
  prosody: ReturnType<typeof validateProsody>;
  warnings: string[];
}
export function setVocalMelody(input: SetVocalMelodyInput): SetVocalMelodyResult {
  const trackId = input.track ?? "lead";
  const lane = input.pattern.tracks?.find((track) => track.track_id === trackId);
  if (!lane) {
    throw new Error(
      `no "${trackId}" lane on this pattern (it has ${(input.pattern.tracks ?? []).map((track) => track.track_id).join(", ") || "none"})`
    );
  }
  if (!input.syllables.length) throw new Error("provide at least one syllable");
  if (input.tones.length !== input.syllables.length) {
    throw new Error(`got ${input.syllables.length} syllable(s) and ${input.tones.length} tone(s) — one tone per syllable`);
  }
  let pitches = input.pitches;
  if (!pitches) {
    const stepsPerNote = Math.max(2, Math.floor((lane.steps?.length ?? 16) / Math.max(1, input.syllables.length)));
    const bars = Math.max(1, Math.ceil((input.syllables.length * stepsPerNote) / 16));
    const generated = generateMelody({ tonic: input.tonic ?? 60, mode: input.mode ?? "major", bars, seed: input.seed ?? 1, density: 1, form: "AABA" });
    const sounding = generated.pitch.filter((_, index) => generated.steps[index] > 0);
    if (sounding.length < input.syllables.length) {
      throw new Error(
        `the generated melody has ${sounding.length} note(s) but there are ${input.syllables.length} syllable(s) — pass explicit \`pitches\``
      );
    }
    pitches = sounding.slice(0, input.syllables.length);
  }
  if (pitches.length !== input.syllables.length) {
    throw new Error(`got ${input.syllables.length} syllable(s) and ${pitches.length} pitch(es) — one note per syllable`);
  }
  const slots = lane.steps?.length ?? 16;
  const stepsPerNote = Math.max(1, Math.floor(slots / pitches.length));
  const steps = new Array(slots).fill(0);
  const velocity = new Array(slots).fill(0);
  const gate = new Array(slots).fill(1);
  const nextPitch = new Array(slots).fill(null) as (number | null)[];
  const syllables = new Array(slots).fill(null) as (string | null)[];
  const notes: SetVocalMelodyResult["notes"] = [];
  const warnings: string[] = [];
  pitches.forEach((pitch, index) => {
    const step = Math.min(slots - 1, index * stepsPerNote);
    if (steps[step]) {
      warnings.push(`syllable ${index} ("${input.syllables[index]}") landed on step ${step}, which is already sung — the lane is too short`);
      return;
    }
    steps[step] = 1;
    velocity[step] = 100;
    nextPitch[step] = pitch;
    syllables[step] = input.syllables[index] ?? null;
    notes.push({ index, syllable: input.syllables[index]!, tone: input.tones[index]!, pitch, step });
  });
  const sung: SequencerTrack = { ...lane, steps, velocity, gate, pitch: nextPitch, syllables };
  const pattern: SequencerPattern = {
    ...input.pattern,
    tracks: (input.pattern.tracks ?? []).map((track) => (track.track_id === trackId ? sung : track)),
  };
  const prosody = validateProsody({
    tones: input.tones,
    pitches: notes.map((note) => note.pitch),
    syllables: notes.map((note) => note.syllable),
  });
  return { pattern, trackId, notes, prosody, warnings };
}
