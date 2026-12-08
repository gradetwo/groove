import type { TrackInsertParams } from "../data/trackInsert";
export type GenreCategory = | 'Electronic' | 'Rock/Metal' | 'Hip Hop' | 'Jazz/Blues' | 'Pop/R&B' | 'Latin/World';
export interface I18nString { en: string; zh: string; }
export interface I18nStringArray { en: string[]; zh: string[]; }
export interface RepresentativeTrack { title: string; artist: string; year: number; link?: string; previewUrl?: string; }
export interface DrumPatternFeatures { kick: I18nString; snare_clap: I18nString; hihats: I18nString; percussion: I18nString; swing: I18nString; tempo: string; }
export const MAX_NOTE_GATE_STEPS = 16;
export interface SequencerTrack {
  track_id: 'kick' | 'snare' | 'hihat' | 'percussion' | 'bass' | 'chords' | 'lead' | 'fx' | 'audio';
  laneId?: string;
  sample?: { assetId: string };
  name: string;
  instrument: string;
  gs1Patch?: string;
  gs1PatchOverrides?: { parameters?: Record<string, number>; routes?: Array<{ index?: number; src: number | string; dst: number | string; amount: number; enabled?: boolean; }>; };
  steps: number[];
  velocity?: number[];
  pitch?: (number | null)[];
  syllables?: (string | null)[];
  pitches?: (number[] | null)[];
  gate?: number[];
  ratchet?: number[];
  probability?: number[];
  trackLength?: number;
  mute?: boolean;
  solo?: boolean;
  volume?: number;
  volumeByStep?: number[];
  panByStep?: number[];
  sendAByStep?: number[];
  sendBByStep?: number[];
  insertByStep?: Record<string, number[]>;
  pan?: number;
  swing?: number;
  sendA?: number;
  sendB?: number;
  phaseInvert?: boolean;
  insert?: TrackInsertParams;
}
export interface SequencerPattern {
  tempoTrack?: Array<{ atBar: number; bpm: number; curve?: "jump" | "linear" }>;
  genre_id: string;
  bpm: number;
  scale: string;
  swing?: number;
  timeSignature?: string;
  resolution?: "1/8" | "1/16" | "1/32";
  totalSteps?: number;
  tracks: SequencerTrack[];
}
export type RelationType = | 'origin_from' | 'influenced_by' | 'derived_to' | 'fusion_with' | 'regional_variant';
export interface GenreRelation { source: string; target: string; type: RelationType; weight: number; description?: I18nString; }
export interface GenreRadarMetrics {
  groove: number;
  brightness: number;
  harmonicComplexity: number;
  rhythmDensity: number;
  bassEnergy: number;
  melodicFocus: number;
}
export interface Genre {
  id: string;
  name: string;
  aliases: string[];
  category: GenreCategory;
  parent_genres: string[];
  subgenres: string[];
  related_genres: string[];
  origin_year: string;
  origin_decade: number;
  origin_place: I18nString;
  cultural_context: I18nString;
  bpm_range: string;
  default_bpm: number;
  time_signature: string;
  default_drum_kit?: string;
  key_characteristics: I18nString;
  common_chords: string[];
  chord_inversions: I18nString;
  instrumentation: string[];
  sound_design: I18nString;
  rhythm_features: I18nString;
  drum_pattern: DrumPatternFeatures;
  bass_pattern: I18nString;
  structure: string[];
  production_tips: I18nStringArray;
  representative_tracks: RepresentativeTrack[];
  representative_artists: string[];
  sources: string[];
  radar_metrics: GenreRadarMetrics;
  sequencer_pattern: SequencerPattern;
  isCustom?: boolean;
  forkedFromId?: string;
}
export type DrumPattern = SequencerPattern;
export type Track = SequencerTrack;
