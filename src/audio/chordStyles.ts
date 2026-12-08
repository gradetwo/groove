import type { InstrumentTimbre, PlayingStyle } from "./ChordAudioEngine";
export interface TimbreStyles { default: PlayingStyle; allowed: readonly PlayingStyle[]; reasonKey: string; }
export const TIMBRE_STYLES = {
  piano: { default: "block", allowed: ["block", "ballad", "arpeggio"], reasonKey: "chords_style_note_piano" },
  guitar: { default: "strum", allowed: ["strum", "block", "arpeggio", "ballad"], reasonKey: "chords_style_note_guitar" },
  "power-guitar": { default: "strum", allowed: ["strum", "block"], reasonKey: "chords_style_note_power" },
} satisfies Record<InstrumentTimbre, TimbreStyles>;
export function stylesForTimbre(timbre: InstrumentTimbre): readonly PlayingStyle[] {
  return TIMBRE_STYLES[timbre]?.allowed ?? TIMBRE_STYLES.piano.allowed;
}
export function defaultStyleForTimbre(timbre: InstrumentTimbre): PlayingStyle {
  return TIMBRE_STYLES[timbre]?.default ?? TIMBRE_STYLES.piano.default;
}
export function isStyleAllowed(timbre: InstrumentTimbre, style: PlayingStyle): boolean {
  return stylesForTimbre(timbre).includes(style);
}
export function coerceStyle(timbre: InstrumentTimbre, style: PlayingStyle): PlayingStyle {
  return isStyleAllowed(timbre, style) ? style : defaultStyleForTimbre(timbre);
}
export function styleNoteKeyForTimbre(timbre: InstrumentTimbre): string {
  return TIMBRE_STYLES[timbre]?.reasonKey ?? TIMBRE_STYLES.piano.reasonKey;
}
