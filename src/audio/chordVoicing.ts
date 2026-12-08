import { parseScaleString, SCALES, NOTE_NAMES } from "../utils/scaleTheory";
export type VoicingStyle = | "power" | "triad" | "add9" | "sus" | "shell" | "seventh" | "extended" | "quartal" | "open";
export type VoicingDensity = "triad" | "seventh";
interface StyleDefinition { mode: "degree" | "interval"; steps: readonly number[]; span: number; note: string; }
export const VOICING_STYLES: Record<VoicingStyle, StyleDefinition> = {
  power: {
    mode: "interval",
    steps: [0, 7, 12],
    span: 12,
    note: "Root + perfect fifth + octave, no third: the rock/metal power chord. Fixed intervals, not diatonic — a fifth above the 2nd degree of a minor scale is still a perfect fifth.",
  },
  open: {
    mode: "interval",
    steps: [0, 7, 12, 19],
    span: 24,
    note: "Wide and thirdless (root, 5th, octave, 12th) for ambient/shoegaze walls. Needs the larger span or the fold would collapse it back to a triad.",
  },
  triad: { mode: "degree", steps: [0, 2, 4], span: 16, note: "Plain 1-3-5. The default for functional dance/pop writing." },
  add9: { mode: "degree", steps: [0, 2, 4, 8], span: 16, note: "1-3-5-9: pop, city pop and trance lift without the functional pull of a 7th." },
  sus: { mode: "degree", steps: [0, 3, 4], span: 16, note: "1-4-5, no third: suspended, unresolved, the ambient/dub default." },
  shell: { mode: "degree", steps: [0, 2, 6], span: 12, note: "1-3-7, no fifth: jazz shell voicing. Keeps the guide tones and leaves the midrange clear for the soloist." },
  seventh: { mode: "degree", steps: [0, 2, 4, 6], span: 16, note: "1-3-5-7: blues, soul, disco, funk, boom-bap." },
  extended: { mode: "degree", steps: [0, 2, 6, 8], span: 16, note: "1-3-7-9: bebop/hard-bop/neo-soul. The 5th is dropped so the 9th fits without crowding." },
  quartal: { mode: "degree", steps: [0, 3, 6], span: 16, note: "Stacked fourths (1-4-b7): modal and free jazz, and the modern ambient/cinematic pad." },
};
export interface ChordVoicingOptions { style?: VoicingStyle; density?: VoicingDensity; span?: number; }
export function resolveVoicingStyle(options: ChordVoicingOptions = {}): VoicingStyle {
  if (options.style) return options.style;
  if (options.density === "seventh") return "seventh";
  return "triad";
}
const CHROMATIC_STACK = [0, 7, 12];
export function chordVoicingForStep(
  rootMidi: number,
  scale: string | undefined,
  options: ChordVoicingOptions = {}
): number[] {
  if (!Number.isFinite(rootMidi) || rootMidi <= 0) return [rootMidi];
  const style = resolveVoicingStyle(options);
  const definition = VOICING_STYLES[style];
  const span = options.span ?? definition.span;
  const { root: keyRoot, scaleId } = parseScaleString(scale);
  if (definition.mode === "interval") {
    return definition.steps.map((semi) => rootMidi + semi);
  }
  if (scaleId === "chromatic" || /atonal|chrom/i.test(scale ?? "")) {
    if (style === "quartal") {
      return [0, 5, 10].map((semi) => rootMidi + semi);
    }
    const stack = definition.steps.length > 3 ? [0, 7, 12, 19] : CHROMATIC_STACK;
    return stack.map((semi) => rootMidi + semi);
  }
  const degrees = (SCALES[scaleId] ?? SCALES.minor).intervals;
  if (degrees.length === 0) return [rootMidi];
  const keyRootPc = NOTE_NAMES.indexOf(keyRoot as (typeof NOTE_NAMES)[number]);
  const rootPc = ((rootMidi % 12) + 12) % 12;
  const relInterval = (((rootPc - keyRootPc) % 12) + 12) % 12;
  let degreeIndex = degrees.indexOf(relInterval);
  if (degreeIndex === -1) {
    degreeIndex = 0;
    let best = Infinity;
    for (let i = 0; i < degrees.length; i++) {
      const distance = Math.abs(degrees[i] - relInterval);
      if (distance < best) {
        best = distance;
        degreeIndex = i;
      }
    }
  }
  return definition.steps.map((step) => {
    const idx = degreeIndex + step;
    const octave = Math.floor(idx / degrees.length);
    const semitone = degrees[idx % degrees.length] + octave * 12;
    let offset = semitone - degrees[degreeIndex];
    while (offset > span && offset - 12 > 0) offset -= 12;
    return rootMidi + offset;
  });
}
export function chordVoiceGain(voiceCount: number): number {
  if (!Number.isFinite(voiceCount) || voiceCount <= 0) return 1;
  return 1 / Math.sqrt(voiceCount);
}
export const CHORD_STRUM_SEC = 0.003;
export type ChordArticulation = "block" | "strum" | "roll" | "stab" | "sustain" | "comp";
export interface ArticulationDefinition { gateScale: number; strumSeconds: number; note: string; }
export const CHORD_ARTICULATIONS: Record<ChordArticulation, ArticulationDefinition> = {
  block: {
    gateScale: 1.0,
    strumSeconds: 0.003,
    note: "The historical default: all notes together, held for the step gate. Works for keys/pad comping where the chord is a bed rather than a rhythm.",
  },
  strum: {
    gateScale: 0.8,
    strumSeconds: 0.022,
    note: "Guitar strum — ~22 ms between the lowest and highest note, which is roughly how long a real downward strum takes. Clearly rolled, still heard as one chord.",
  },
  roll: { gateScale: 1.3, strumSeconds: 0.09, note: "Rolled/arpeggiated: ~90 ms across the voicing, the piano-roll or harp gesture. Long enough to read as a ripple rather than a chord." },
  stab: {
    gateScale: 0.3,
    strumSeconds: 0.001,
    note: "Short, tight and together: house/techno organ stabs, funk 'chicken scratch', reggae skank, palm-muted power chords, montuno. Rhythm, not harmony — the silence between stabs is the point.",
  },
  sustain: {
    gateScale: 3.0,
    strumSeconds: 0.012,
    note: "Three times the base length: pads, strings, ambient and shoegaze walls, tremolo-picked black metal. The chord is a continuous texture, so the note length must outlast the step grid.",
  },
  comp: { gateScale: 0.55, strumSeconds: 0.008, note: "Jazz comping: short, slightly spread, leaving space between the hits. Held chords would fight the soloist and destroy the swing." },
};
export const CHORD_BASE_GATE = 1.5;
export const DEFAULT_CHORD_ARTICULATION: ChordArticulation = "block";
export interface ChordTreatment { style: VoicingStyle; articulation: ChordArticulation; gateScale: number; strumSeconds: number; }
export function chordNoteDuration(
  stepDur: number,
  gateVal: number,
  treatment: Pick<ChordTreatment, "gateScale">
): number {
  return stepDur * gateVal * CHORD_BASE_GATE * treatment.gateScale;
}
export function chordVoiceOnset(
  time: number,
  index: number,
  treatment: Pick<ChordTreatment, "strumSeconds">
): number {
  return time + index * treatment.strumSeconds;
}
export function chordNotesForStep(
  track: { pitch?: (number | null)[]; pitches?: (number[] | null)[] } | undefined,
  stepIdx: number,
  midi: number,
  scale: string | undefined,
  options: ChordVoicingOptions = {}
): number[] {
  const stored = track?.pitches?.[stepIdx];
  if (Array.isArray(stored) && stored.length > 0) {
    const notes = [...stored].filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
    if (notes.length > 0) return notes;
  }
  const effectiveMidi = Number.isFinite(midi) && midi > 0 ? midi : 60;
  return chordVoicingForStep(effectiveMidi, scale, options);
}
export const ATTACK_ARRIVAL_MULTIPLE = 2.5;
export function soundingDuration(requested: number, attackSeconds: number): number {
  if (!Number.isFinite(requested) || requested <= 0) return requested;
  if (!Number.isFinite(attackSeconds) || attackSeconds <= 0) return requested;
  return Math.max(requested, attackSeconds * ATTACK_ARRIVAL_MULTIPLE);
}
