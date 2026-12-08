import { Genre, GenreCategory, GenreRadarMetrics, SequencerPattern, SequencerTrack, RepresentativeTrack, I18nString, I18nStringArray, DrumPatternFeatures } from "./genre";
export interface CustomGenre extends Genre {
  isCustom: true;
  forkedFromId?: string;
  forkedFromName?: string;
  authorName?: string;
  tags?: string[];
  createdAt: number;
  updatedAt: number;
}
export interface ShareableCustomGenrePayload {
  v: 1;
  id: string;
  n: string;
  cat: GenreCategory;
  bpm: number;
  ts: string;
  scale: string;
  r: [number, number, number, number, number, number];
  ctx?: { en: string; zh: string };
  plc?: { en: string; zh: string };
  yr?: string;
  art?: string[];
  author?: string;
  fork?: string;
  forkName?: string;
  tracks: Array<{
    t: 'kick' | 'snare' | 'hihat' | 'percussion' | 'bass' | 'chords' | 'lead' | 'fx' | 'audio';
    s: number[];
    p?: (number | null)[];
    g?: number[];
    v?: number;
    m?: boolean;
    sw?: number;
    l?: string;
    sa?: string;
  }>;
}
export const RADAR_KEYS_ORDER: (keyof GenreRadarMetrics)[] = ["groove", "brightness", "harmonicComplexity", "rhythmDensity", "bassEnergy", "melodicFocus"];
