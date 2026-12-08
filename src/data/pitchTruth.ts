export type NoteConvention = "C4" | "C3" | "C5";
export const DEFAULT_NOTE_CONVENTION: NoteConvention = "C4";
const SHARP_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
const OCTAVE_OFFSET: Record<NoteConvention, number> = { C4: -1, C3: -2, C5: 0 };
export function isMidiNote(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 127;
}
export function noteFrequency(midi: number, cents = 0): number {
  return 440 * Math.pow(2, (midi - 69) / 12 + cents / 1200);
}
export function noteName(midi: number, convention: NoteConvention = DEFAULT_NOTE_CONVENTION): string {
  const name = SHARP_NAMES[((midi % 12) + 12) % 12]!;
  const octave = Math.floor(midi / 12) + OCTAVE_OFFSET[convention];
  return `${name}${octave}`;
}
export interface PitchTransposition { source: string; semitones: number; reversible: boolean; detail?: string; }
export interface PitchReport {
  midi: number;
  name: string;
  convention: NoteConvention;
  frequencyHz: number;
  soundingMidi: number;
  soundingFrequencyHz: number;
  totalSemitones: number;
  transposed: boolean;
  transpositions: PitchTransposition[];
  source?: { samplePath: string; rootKey: number; ratio: number; rootFrequencyHz: number; ratioCents: number; };
}
export interface DescribePitchInput {
  midi: number;
  convention?: NoteConvention;
  cents?: number;
  transpositions?: readonly PitchTransposition[];
  source?: { samplePath: string; rootKey: number; ratio: number };
}
export function centsBetween(fromHz: number, toHz: number): number {
  return 1200 * Math.log2(toHz / fromHz);
}
export function describePitch(input: DescribePitchInput): PitchReport {
  const convention = input.convention ?? DEFAULT_NOTE_CONVENTION;
  const cents = input.cents ?? 0;
  const transpositions = [...(input.transpositions ?? [])];
  const totalSemitones = transpositions.reduce((sum, item) => sum + item.semitones, 0);
  const soundingMidi = input.midi + totalSemitones;
  const report: PitchReport = { midi: input.midi, name: noteName(input.midi, convention), convention, frequencyHz: noteFrequency(input.midi, cents), soundingMidi, soundingFrequencyHz: noteFrequency(soundingMidi, cents), totalSemitones, transposed: totalSemitones !== 0, transpositions };
  if (input.source) {
    const { samplePath, rootKey, ratio } = input.source;
    report.source = { samplePath, rootKey, ratio, rootFrequencyHz: noteFrequency(rootKey, cents), ratioCents: 1200 * Math.log2(ratio) };
  }
  return report;
}
export const GS1_PITCH_PARAMETERS: ReadonlyArray<{ id: number; name: string; unit: "semitones" | "cents"; note: string; }> = [{ id: 3, name: "OSC1_PITCH", unit: "semitones", note: "oscillator 1, ±24 semitones" }, { id: 4, name: "OSC1_DETUNE", unit: "cents", note: "oscillator 1, ±50 cents" }, { id: 9, name: "OSC2_PITCH", unit: "semitones", note: "oscillator 2, ±24 semitones" }, { id: 10, name: "OSC2_DETUNE", unit: "cents", note: "oscillator 2, ±50 cents" }, { id: 41, name: "MASTER_TUNE", unit: "cents", note: "the whole instrument, in the engine's own unit" }];
export interface TranspositionInputs {
  overridesTranspose?: number;
  gs1Parameters?: Record<string, number | string> | undefined;
  sfz?: { tuneCents?: number; rootKey?: number };
}
export function collectTranspositions(inputs: TranspositionInputs): PitchTransposition[] {
  const out: PitchTransposition[] = [];
  if (typeof inputs.overridesTranspose === "number" && inputs.overridesTranspose !== 0) {
    out.push({ source: "section transpose", semitones: inputs.overridesTranspose, reversible: true, detail: "SectionOverrides.transpose — set it back to 0 (src/types/song.ts:65, field at :90; read via sectionTranspose at :209)" });
  }
  const parameters = inputs.gs1Parameters ?? {};
  for (const parameter of GS1_PITCH_PARAMETERS) {
    const raw = parameters[parameter.name] ?? parameters[String(parameter.id)];
    const value = typeof raw === "string" ? Number(raw) : raw;
    if (typeof value !== "number" || !Number.isFinite(value) || value === 0) continue;
    out.push({
      source: `GS-1 ${parameter.name}`,
      semitones: parameter.unit === "cents" ? value / 100 : value,
      reversible: true,
      detail: `${parameter.note}; drop the override to go back to the code's own value (${value} ${parameter.unit})`,
    });
  }
  if (typeof inputs.sfz?.tuneCents === "number" && inputs.sfz.tuneCents !== 0) {
    out.push({
      source: "SFZ tune",
      semitones: inputs.sfz.tuneCents / 100,
      reversible: false,
      detail: `${inputs.sfz.tuneCents} cents from the library's own SFZ (src/audio/sfz/parse.ts:320) — we do not edit the library, so this one cannot be undone from here`,
    });
  }
  return out;
}
