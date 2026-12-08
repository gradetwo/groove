import type { SequencerPattern, SequencerTrack } from "../src/types/genre";
import { findTrack } from "./pattern";
import { romanToChords } from "./library";
import { POPULAR_PROGRESSIONS } from "../src/data/popularProgressions";
export interface ApplyChordProgressionArgs {
  progressionId?: string;
  roman?: string;
  tonic?: number;
  mode?: "major" | "minor";
  chordBeats?: number;
  track?: string;
  velocity?: number;
}
export interface ApplyChordProgressionResult {
  pattern: SequencerPattern;
  track: string;
  written: number;
  cleared: number;
  skipped: string[];
  numerals: string[];
  chords: number[][];
  key: { tonic: number; mode: "major" | "minor" };
  problems: string[];
}
export function applyChordProgression(pattern: SequencerPattern, args: ApplyChordProgressionArgs): ApplyChordProgressionResult {
  const problems: string[] = [];
  const tonic = args.tonic ?? 60;
  const mode = args.mode ?? "major";
  let roman = args.roman?.trim() ?? "";
  if (!roman && args.progressionId) {
    const found = POPULAR_PROGRESSIONS.find((entry) => entry.id === args.progressionId);
    if (!found) {
      const known = POPULAR_PROGRESSIONS.slice(0, 8).map((entry) => entry.id).join(", ");
      return {
        pattern,
        track: args.track ?? "chords",
        written: 0,
        cleared: 0,
        skipped: [],
        numerals: [],
        chords: [],
        key: { tonic, mode },
        problems: [`no progression "${args.progressionId}" — the library has ${POPULAR_PROGRESSIONS.length}, among them: ${known}`],
      };
    }
    roman = Array.isArray(found.roman) ? found.roman.join("-") : String(found.roman);
  }
  if (!roman) {
    return {
      pattern,
      track: args.track ?? "chords",
      written: 0,
      cleared: 0,
      skipped: [],
      numerals: [],
      chords: [],
      key: { tonic, mode },
      problems: ["give either progressionId or roman — there is nothing to apply otherwise"],
    };
  }
  const { chords, numerals, warnings } = romanToChords(roman, { tonic, mode });
  problems.push(...warnings);
  const totalSteps = pattern.totalSteps ?? pattern.tracks[0]?.steps.length ?? 16;
  const chordBeats = Math.max(1, Math.round(args.chordBeats ?? 4));
  const velocity = Math.max(1, Math.min(127, Math.round(args.velocity ?? 100)));
  const wanted = (args.track ?? "chords").trim();
  const existing = findTrack(pattern, wanted);
  const tracks = [...pattern.tracks];
  const track: SequencerTrack = existing ?? {
    name: "Chords",
    instrument: "synth",
    track_id: "chords",
    steps: new Array<number>(totalSteps).fill(0),
    velocity: new Array<number>(totalSteps).fill(0),
    pitch: new Array<number | null>(totalSteps).fill(null),
    gate: new Array<number>(totalSteps).fill(1),
  };
  const steps = [...(track.steps ?? new Array<number>(totalSteps).fill(0))];
  const velocities = [...(track.velocity ?? new Array<number>(totalSteps).fill(0))];
  const pitches = [...(track.pitch ?? new Array<number | null>(totalSteps).fill(null))];
  const gates = [...(track.gate ?? new Array<number>(totalSteps).fill(1))];
  const skipped: string[] = [];
  let written = 0;
  let cleared = 0;
  const span = Math.min(totalSteps, chords.length * chordBeats);
  for (let step = 0; step < span; step += 1) {
    if (steps[step] === 1) cleared += 1;
    steps[step] = 0;
    velocities[step] = 0;
    pitches[step] = null;
    gates[step] = 1;
  }
  chords.forEach((chord, index) => {
    const start = index * chordBeats;
    if (start >= totalSteps) {
      skipped.push(`${numerals[index] ?? `chord ${index + 1}`} starts at step ${start}, past the pattern's ${totalSteps}`);
      return;
    }
    const length = Math.min(chordBeats, totalSteps - start);
    steps[start] = 1;
    velocities[start] = velocity;
    pitches[start] = chord[0] ?? null;
    gates[start] = length;
    written += 1;
  });
  const updated: SequencerTrack = { ...track, steps, velocity: velocities, pitch: pitches, gate: gates };
  const index = pattern.tracks.indexOf(existing as SequencerTrack);
  if (index >= 0) tracks[index] = updated;
  else tracks.push(updated);
  return { pattern: { ...pattern, tracks }, track: existing?.laneId ?? existing?.track_id ?? "chords", written, cleared, skipped, numerals, chords, key: { tonic, mode }, problems };
}
