import { Genre, GenreCategory, SequencerPattern, SequencerTrack } from "../types/genre";
import { expandGenrePattern, resolveGenreExpression } from "./genreExpression";
import { GENRE_INDEX_MAP } from "./index/genresIndex";
import { humaniseVelocity, patternSeed } from "../audio/noteEvents";
import { applyGrooveTexture } from "./genreGroove";
import { applyMidRangeFill } from "./genreMid";
import { GENRE_INSERT, resolveTrackInsertForGenre } from "./genreInsert";
export const MIX_TRACK_IDS = ["kick", "snare", "hihat", "percussion", "bass", "chords", "lead", "fx"] as const;
export type MixTrackId = (typeof MIX_TRACK_IDS)[number];
export interface TrackMix { volume: number; pan: number; sendA: number; sendB: number; }
export type ResolvedGenreMix = Record<MixTrackId, TrackMix>;
export type CategoryMixProfile = ResolvedGenreMix;
export const CATEGORY_MIX_PROFILES: Record<GenreCategory, CategoryMixProfile> = {
  Electronic: { kick: { volume: 0.95, pan: 0.0, sendA: 0.02, sendB: 0.0 }, snare: { volume: 0.82, pan: 0.0, sendA: 0.1, sendB: 0.06 }, hihat: { volume: 0.72, pan: -0.3, sendA: 0.06, sendB: 0.14 }, percussion: { volume: 0.7, pan: 0.42, sendA: 0.12, sendB: 0.22 }, bass: { volume: 0.92, pan: 0.0, sendA: 0.0, sendB: 0.0 }, chords: { volume: 0.72, pan: -0.12, sendA: 0.14, sendB: 0.08 }, lead: { volume: 0.78, pan: 0.2, sendA: 0.16, sendB: 0.18 }, fx: { volume: 0.68, pan: 0.1, sendA: 0.22, sendB: 0.15 } },
  "Hip Hop": { kick: { volume: 0.97, pan: 0.0, sendA: 0.0, sendB: 0.0 }, snare: { volume: 0.88, pan: 0.0, sendA: 0.04, sendB: 0.04 }, hihat: { volume: 0.78, pan: -0.35, sendA: 0.05, sendB: 0.1 }, percussion: { volume: 0.62, pan: 0.36, sendA: 0.08, sendB: 0.14 }, bass: { volume: 0.95, pan: 0.0, sendA: 0.0, sendB: 0.0 }, chords: { volume: 0.68, pan: -0.08, sendA: 0.1, sendB: 0.05 }, lead: { volume: 0.7, pan: 0.18, sendA: 0.12, sendB: 0.08 }, fx: { volume: 0.56, pan: 0.0, sendA: 0.14, sendB: 0.12 } },
  "Jazz/Blues": { kick: { volume: 0.72, pan: 0.0, sendA: 0.1, sendB: 0.0 }, snare: { volume: 0.74, pan: 0.05, sendA: 0.12, sendB: 0.0 }, hihat: { volume: 0.62, pan: -0.22, sendA: 0.1, sendB: 0.0 }, percussion: { volume: 0.52, pan: 0.2, sendA: 0.14, sendB: 0.04 }, bass: { volume: 0.95, pan: 0.0, sendA: 0.03, sendB: 0.0 }, chords: { volume: 0.8, pan: -0.15, sendA: 0.16, sendB: 0.03 }, lead: { volume: 0.76, pan: 0.15, sendA: 0.18, sendB: 0.05 }, fx: { volume: 0.3, pan: 0.0, sendA: 0.1, sendB: 0.05 } },
  "Latin/World": { kick: { volume: 0.8, pan: 0.0, sendA: 0.04, sendB: 0.0 }, snare: { volume: 0.72, pan: 0.08, sendA: 0.1, sendB: 0.05 }, hihat: { volume: 0.62, pan: -0.25, sendA: 0.08, sendB: 0.1 }, percussion: { volume: 0.92, pan: -0.4, sendA: 0.14, sendB: 0.16 }, bass: { volume: 0.88, pan: 0.0, sendA: 0.02, sendB: 0.0 }, chords: { volume: 0.7, pan: 0.15, sendA: 0.14, sendB: 0.06 }, lead: { volume: 0.72, pan: -0.1, sendA: 0.16, sendB: 0.1 }, fx: { volume: 0.48, pan: 0.25, sendA: 0.16, sendB: 0.12 } },
  "Pop/R&B": { kick: { volume: 0.86, pan: 0.0, sendA: 0.02, sendB: 0.0 }, snare: { volume: 0.84, pan: 0.0, sendA: 0.1, sendB: 0.05 }, hihat: { volume: 0.66, pan: -0.22, sendA: 0.08, sendB: 0.1 }, percussion: { volume: 0.6, pan: 0.3, sendA: 0.12, sendB: 0.14 }, bass: { volume: 0.86, pan: 0.0, sendA: 0.0, sendB: 0.0 }, chords: { volume: 0.74, pan: -0.1, sendA: 0.14, sendB: 0.06 }, lead: { volume: 0.9, pan: 0.05, sendA: 0.2, sendB: 0.12 }, fx: { volume: 0.52, pan: 0.0, sendA: 0.14, sendB: 0.1 } },
  "Rock/Metal": { kick: { volume: 0.95, pan: 0.0, sendA: 0.04, sendB: 0.0 }, snare: { volume: 0.92, pan: 0.0, sendA: 0.14, sendB: 0.03 }, hihat: { volume: 0.68, pan: -0.3, sendA: 0.1, sendB: 0.06 }, percussion: { volume: 0.55, pan: 0.28, sendA: 0.1, sendB: 0.08 }, bass: { volume: 0.88, pan: 0.0, sendA: 0.0, sendB: 0.0 }, chords: { volume: 0.86, pan: -0.45, sendA: 0.1, sendB: 0.04 }, lead: { volume: 0.84, pan: 0.45, sendA: 0.14, sendB: 0.08 }, fx: { volume: 0.42, pan: 0.0, sendA: 0.1, sendB: 0.08 } },
};
export const HUMANISE_BY_CATEGORY: Record<GenreCategory, number> = { Electronic: 0.18, "Hip Hop": 0.24, "Jazz/Blues": 0.34, "Latin/World": 0.3, "Pop/R&B": 0.2, "Rock/Metal": 0.26 };
export const HUMANISE_TRACK_SCALE: Record<MixTrackId, number> = { kick: 0.35, snare: 0.95, hihat: 1.1, percussion: 1.15, bass: 0.5, chords: 0.85, lead: 1.0, fx: 0.7 };
export interface DuckSetting { duckDb: number; releaseMs: number; }
export const DUCK_DB_MIN = 0;
export const DUCK_DB_MAX = 12;
export const DUCK_RELEASE_MIN_MS = 20;
export const DUCK_RELEASE_MAX_MS = 600;
export const DUCK_BY_CATEGORY: Record<GenreCategory, DuckSetting> = { Electronic: { duckDb: 6, releaseMs: 130 }, "Hip Hop": { duckDb: 6.5, releaseMs: 140 }, "Jazz/Blues": { duckDb: 5, releaseMs: 105 }, "Latin/World": { duckDb: 5, releaseMs: 120 }, "Pop/R&B": { duckDb: 5.5, releaseMs: 125 }, "Rock/Metal": { duckDb: 6, releaseMs: 130 } };
export const DEFAULT_DUCK: DuckSetting = { duckDb: 5, releaseMs: 120 };
export interface GenreMix {
  category: GenreCategory;
  overrides?: Partial<Record<MixTrackId, Partial<TrackMix>>>;
  loudnessTrimDb: number;
  humanise?: number;
  duck?: Partial<DuckSetting>;
}
export const LOUDNESS_TRIM_MIN_DB = -9;
export const LOUDNESS_TRIM_MAX_DB = 9;
export const GENRE_MIX: Record<string, GenreMix> = {
  "2-step-garage": { category: "Electronic", loudnessTrimDb: 0 },
  "acid-house": { category: "Electronic", loudnessTrimDb: -2.38 },
  "acid-techno": { category: "Electronic", loudnessTrimDb: -1.12 },
  "afro-house": { category: "Electronic", loudnessTrimDb: 0, overrides: { percussion: { volume: 0.8, pan: -0.45, sendB: 0.26 } } },
  "ambient": { humanise: 0.45, category: "Electronic", loudnessTrimDb: -0.75, overrides: { kick: { volume: 0.45, sendA: 0.25 }, snare: { volume: 0.38, sendA: 0.25 }, hihat: { volume: 0.32, pan: -0.34 }, percussion: { volume: 0.30 }, bass: { volume: 0.72 }, chords: { volume: 0.88, sendA: 0.50 }, lead: { volume: 0.72, sendA: 0.48 }, fx: { volume: 0.24, sendA: 0.45 } }, duck: { duckDb: 4, releaseMs: 280 } }, // almost nothing here is on the grid; the pads are played and breathe · there is no pumping here — a slow swell under a rare kick
  "ambient-dub": { humanise: 0.42, category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.62 }, snare: { volume: 0.5, sendA: 0.2 }, hihat: { volume: 0.44, sendB: 0.24 }, bass: { volume: 0.9, sendA: 0.04 }, chords: { volume: 0.86, sendA: 0.36 }, lead: { volume: 0.6, sendA: 0.34 }, fx: { volume: 0.3, sendA: 0.26 } }  }, // dub mixing and hand-played keys over a slow pulse
  "ambient-techno": { humanise: 0.3, category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.58 }, snare: { volume: 0.5 }, hihat: { volume: 0.46 }, percussion: { volume: 0.44 }, chords: { volume: 0.88, sendA: 0.32 }, lead: { volume: 0.66, sendA: 0.3 }, fx: { volume: 0.32, sendA: 0.24 } }, duck: { duckDb: 5, releaseMs: 240 } }, // the ambient side dominates: sparse, patient playing · sparse kicks, so the duck can breathe for longer
  "bass-house": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.97 }, bass: { volume: 0.97 } } },
  "bassline": { category: "Electronic", loudnessTrimDb: 0, overrides: { bass: { volume: 0.96 } } },
  "big-beat": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.97 }, snare: { volume: 0.9, sendA: 0.16 }, chords: { volume: 0.8, pan: -0.4 } } },
  "breakbeat": { category: "Electronic", loudnessTrimDb: 0, overrides: { snare: { volume: 0.9, sendA: 0.14 }, percussion: { volume: 0.78, pan: 0.45 } } },
  "breakcore": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, snare: { volume: 0.95 }, hihat: { volume: 0.82 }, percussion: { volume: 0.8 } } },
  "brooklyn-drill": { humanise: 0.12, category: "Electronic", loudnessTrimDb: 0, overrides: { hihat: { volume: 0.8, pan: -0.4, sendB: 0.18 }, bass: { volume: 0.97 }, lead: { volume: 0.62 } }  }, // drill hats are hyper-programmed; variation reads as sloppiness
  "brostep": { humanise: 0.12, category: "Electronic", loudnessTrimDb: -2.67, overrides: { kick: { volume: 0.98 }, bass: { volume: 0.98, sendA: 0.0 } }  }, // see dubstep
  "chicago-drill": { category: "Electronic", loudnessTrimDb: 0, overrides: { hihat: { volume: 0.8, pan: -0.38 }, bass: { volume: 0.97 }, chords: { volume: 0.6 } } },
  "chicago-house": { category: "Electronic", loudnessTrimDb: -8.9, overrides: { kick: { volume: 0.92 }, snare: { volume: 0.84, sendA: 0.16 }, hihat: { volume: 0.70, pan: -0.35, sendB: 0.18 }, percussion: { volume: 0.68, pan: 0.40, sendA: 0.16 }, bass: { volume: 0.92 }, chords: { volume: 0.78, pan: -0.22, sendA: 0.20 } } },
  "chillstep": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.78 }, snare: { volume: 0.6, sendA: 0.22 }, hihat: { volume: 0.6 }, bass: { volume: 0.92 }, chords: { volume: 0.84, sendA: 0.3 }, lead: { volume: 0.72, sendA: 0.28 } } },
  "chillwave": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.62 }, snare: { volume: 0.5 }, hihat: { volume: 0.5, pan: -0.28 }, bass: { volume: 0.84 }, chords: { volume: 0.9, sendA: 0.34 }, lead: { volume: 0.74, sendA: 0.3 }, fx: { volume: 0.3 } } },
  "chiptune": { humanise: 0.07, category: "Electronic", loudnessTrimDb: 0, overrides: { hihat: { volume: 0.8 }, lead: { volume: 0.88, pan: 0.1 }, chords: { volume: 0.78 }, fx: { volume: 0.5 } }  }, // trackers are grid-locked and the chips have no velocity to speak of
  "deathstep": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, bass: { volume: 0.98 }, snare: { volume: 0.7 } } },
  "deep-house": { category: "Electronic", loudnessTrimDb: 0, overrides: { hihat: { volume: 0.62, sendB: 0.2 }, bass: { volume: 0.94 }, chords: { volume: 0.82, sendA: 0.2 }, lead: { volume: 0.68 } } },
  "detroit-techno": { category: "Electronic", loudnessTrimDb: 0, overrides: { chords: { volume: 0.8, pan: -0.18, sendA: 0.2 }, lead: { volume: 0.74 } } },
  "downtempo": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.78 }, snare: { volume: 0.66, sendA: 0.18 }, hihat: { volume: 0.6 }, bass: { volume: 0.9 }, chords: { volume: 0.84, sendA: 0.26 }, lead: { volume: 0.72, sendA: 0.24 }, fx: { volume: 0.36 } } },
  "dream-trance": { category: "Electronic", loudnessTrimDb: -0.03, overrides: { lead: { volume: 0.88, sendA: 0.3 }, chords: { volume: 0.84, sendA: 0.3 } } },
  "drift-phonk": { humanise: 0.08, category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 1.0 }, bass: { volume: 0.98 } }  }, // phonk is deliberately flat and loud — that is the aesthetic
  "dub": { humanise: 0.4, category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.8 }, snare: { volume: 0.56, sendA: 0.24 }, hihat: { volume: 0.46, sendB: 0.26 }, bass: { volume: 0.98 }, chords: { volume: 0.82, sendA: 0.34 }, lead: { volume: 0.6, sendA: 0.34 }, fx: { volume: 0.34, sendA: 0.3 } }, duck: { duckDb: 7, releaseMs: 200 } }, // a real drummer, and the mix is the instrument · dub is built on a deep, slow sidechain; the swell is the genre
  "dubstep": { humanise: 0.12, category: "Electronic", loudnessTrimDb: 0.49, overrides: { kick: { volume: 0.98 }, snare: { volume: 0.72 }, bass: { volume: 0.99 }, chords: { volume: 0.6 }, lead: { volume: 0.64 }, fx: { volume: 0.6 } }  }, // the dynamics live in the sound design, not in the lane levels
  "dub-techno": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.72 }, snare: { volume: 0.6, sendA: 0.24 }, hihat: { volume: 0.5, sendB: 0.24 }, bass: { volume: 0.96 }, chords: { volume: 0.86, sendA: 0.34 }, fx: { volume: 0.36, sendA: 0.28 } } },
  "edm-trap": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, bass: { volume: 0.98 }, hihat: { volume: 0.82, pan: -0.38 }, lead: { volume: 0.8, sendA: 0.22 } } },
  "electro": { category: "Electronic", loudnessTrimDb: 0, overrides: { snare: { volume: 0.9 }, bass: { volume: 0.94 }, chords: { volume: 0.64 } } },
  "electro-house": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, lead: { volume: 0.86, pan: 0.18 } } },
  "euro-trance": { category: "Electronic", loudnessTrimDb: -2.6, overrides: { lead: { volume: 0.9, sendA: 0.26 }, chords: { volume: 0.8, sendA: 0.28 }, fx: { volume: 0.72 } } },
  "footwork": { humanise: 0.12, category: "Electronic", loudnessTrimDb: -2.66, overrides: { kick: { volume: 0.98 }, snare: { volume: 0.8 }, hihat: { volume: 0.84, pan: -0.38 }, percussion: { volume: 0.8 } }, duck: { duckDb: 6.5, releaseMs: 80 } }, // at 160 BPM any humanisation reads as a mistake, not as feel · 160 BPM footwork: punch, not a swell
  "frenchcore": { humanise: 0.07, category: "Electronic", loudnessTrimDb: -0.07, overrides: { kick: { volume: 1.0 }, lead: { volume: 0.72 }, fx: { volume: 0.5 } }, duck: { duckDb: 7, releaseMs: 70 } }, // same as gabber: the kick is the genre, and it does not move · see hardcore-gabber — the tempo sets the release
  "french-house": { category: "Electronic", loudnessTrimDb: -0.03, overrides: { bass: { volume: 0.94 }, chords: { volume: 0.8, sendA: 0.18 }, lead: { volume: 0.76, sendB: 0.22 } } },
  "future-bass": { category: "Electronic", loudnessTrimDb: 0, overrides: { bass: { volume: 0.96 }, lead: { volume: 0.86, sendA: 0.24 }, chords: { volume: 0.78, sendA: 0.24 } } },
  "future-garage": { category: "Electronic", loudnessTrimDb: 0, overrides: { hihat: { volume: 0.7, pan: -0.34, sendB: 0.22 }, bass: { volume: 0.94 }, chords: { volume: 0.8, sendA: 0.22 } } },
  "future-house": { category: "Electronic", loudnessTrimDb: 0, overrides: { bass: { volume: 0.94 }, lead: { volume: 0.82, sendA: 0.2 } } },
  "ghetto-house": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, percussion: { volume: 0.8, pan: 0.45 }, bass: { volume: 0.96 } } },
  "glitch-hop": { category: "Electronic", loudnessTrimDb: 0, overrides: { percussion: { volume: 0.82, pan: 0.38 }, chords: { volume: 0.62 }, bass: { volume: 0.92 } } },
  "goa-trance": { category: "Electronic", loudnessTrimDb: 0, overrides: { bass: { volume: 0.86 }, lead: { volume: 0.88, pan: 0.16, sendA: 0.24 }, chords: { volume: 0.82, sendA: 0.24 }, fx: { volume: 0.76 } } },
  "grime": { category: "Electronic", loudnessTrimDb: 0, overrides: { bass: { volume: 0.96 }, lead: { volume: 0.82 }, chords: { volume: 0.6 } } },
  "halftime": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, snare: { volume: 0.94 }, bass: { volume: 0.97 }, hihat: { volume: 0.62 } } },
  "happy-hardcore": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, lead: { volume: 0.86 }, chords: { volume: 0.78, sendA: 0.2 } } },
  "hardcore-gabber": { humanise: 0.07, category: "Electronic", loudnessTrimDb: -2.66, overrides: { kick: { volume: 1.0 }, snare: { volume: 0.7 }, bass: { volume: 0.94 } }, duck: { duckDb: 7, releaseMs: 70 } }, // the genre is defined by its machine-straight kick · a 170+ BPM kick arrives every ~170 ms, so the duck must clear before the next one
  "hardstyle": { humanise: 0.09, category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 1.0 }, bass: { volume: 0.98 }, lead: { volume: 0.82 }, fx: { volume: 0.6 } }, duck: { duckDb: 7, releaseMs: 80 } }, // the reverse bass and kick are programmed, not played · the reverse bass is re-triggered on every kick, so the duck clears fast
  "hard-techno": { humanise: 0.1, category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 1.0 }, bass: { volume: 0.95 }, snare: { volume: 0.86 } }, duck: { duckDb: 6.5, releaseMs: 110 } }, // industrial-weight techno: a flat kick is the point · harder and faster than the category base
  "hard-trance": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, lead: { volume: 0.88, sendA: 0.22 } } },
  "hard-trap": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, bass: { volume: 0.99 }, hihat: { volume: 0.8, pan: -0.4 } } },
  "hybrid-trap": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.97 }, bass: { volume: 0.96 }, hihat: { volume: 0.8, pan: -0.36 }, lead: { volume: 0.78 } } },
  "idm": { category: "Electronic", loudnessTrimDb: 0, overrides: { percussion: { volume: 0.8, pan: 0.36 }, chords: { volume: 0.8, sendA: 0.24 }, bass: { volume: 0.88 } } },
  "industrial-techno": { humanise: 0.1, category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 1.0 }, bass: { volume: 0.95 }, snare: { volume: 0.88 } }, duck: { duckDb: 6.5, releaseMs: 110 } }, // see hard-techno — the machine aesthetic is the genre · see hard-techno
  "jersey-club": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.99 }, percussion: { volume: 0.88, pan: 0.42 }, bass: { volume: 0.96 } } },
  "jersey-drill": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, bass: { volume: 0.98 }, hihat: { volume: 0.82, pan: -0.4 }, percussion: { volume: 0.78 } } },
  "jump-up": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, snare: { volume: 0.92 }, bass: { volume: 0.98 } } },
  "jungle": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.9 }, snare: { volume: 0.95 }, percussion: { volume: 0.82, pan: 0.44 }, bass: { volume: 0.96 } } },
  "kawaii-future-bass": { category: "Electronic", loudnessTrimDb: 0, overrides: { lead: { volume: 0.9, sendA: 0.22 }, chords: { volume: 0.8, sendA: 0.22 }, bass: { volume: 0.94 } } },
  "liquid-dnb": { category: "Electronic", loudnessTrimDb: 0, overrides: { snare: { volume: 0.9, sendA: 0.16 }, bass: { volume: 0.94 }, chords: { volume: 0.8, sendA: 0.24 }, lead: { volume: 0.76, sendA: 0.22 } } },
  "lofi-house": { category: "Electronic", loudnessTrimDb: -4.46, overrides: { hihat: { volume: 0.58 }, chords: { volume: 0.84, sendA: 0.24 }, lead: { volume: 0.66, sendA: 0.22 }, fx: { volume: 0.34 } } },
  "melodic-dubstep": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.9 }, bass: { volume: 0.97 }, chords: { volume: 0.86, sendA: 0.28 }, lead: { volume: 0.82, sendA: 0.26 } } },
  "melodic-house": { category: "Electronic", loudnessTrimDb: 0, overrides: { hihat: { volume: 0.62, sendB: 0.2 }, chords: { volume: 0.86, sendA: 0.22 }, lead: { volume: 0.76, sendA: 0.22 } } },
  "microhouse": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.88 }, snare: { volume: 0.66, sendA: 0.16 }, hihat: { volume: 0.54, sendB: 0.22 }, percussion: { volume: 0.68, sendB: 0.26 }, chords: { volume: 0.76, sendA: 0.22 }, fx: { volume: 0.46 } } },
  "minimal-techno": { category: "Electronic", loudnessTrimDb: 0, overrides: { hihat: { volume: 0.6, sendB: 0.2 }, chords: { volume: 0.8, sendA: 0.22 }, lead: { volume: 0.56 }, fx: { volume: 0.44 } } },
  "moombahton": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.96 }, bass: { volume: 0.94 }, percussion: { volume: 0.82, pan: 0.42 } } },
  "neurofunk": { category: "Electronic", loudnessTrimDb: -0.34, overrides: { kick: { volume: 0.96 }, snare: { volume: 0.92 }, bass: { volume: 1.0 } } },
  "nu-disco-house": { category: "Electronic", loudnessTrimDb: 0, overrides: { bass: { volume: 0.92 }, chords: { volume: 0.8, pan: -0.2, sendA: 0.18 }, lead: { volume: 0.78 } } },
  "peak-time-techno": { category: "Electronic", loudnessTrimDb: -0.06, overrides: { kick: { volume: 0.99 }, bass: { volume: 0.96 }, fx: { volume: 0.78 } } },
  "phonk": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.97 }, bass: { volume: 0.98 }, lead: { volume: 0.72 }, chords: { volume: 0.6 } } },
  "post-dubstep": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.66 }, snare: { volume: 0.58, sendA: 0.22 }, hihat: { volume: 0.5 }, bass: { volume: 0.96 }, chords: { volume: 0.88, sendA: 0.32 }, lead: { volume: 0.7, sendA: 0.3 } } },
  "progressive-house": { category: "Electronic", loudnessTrimDb: 0, overrides: { lead: { volume: 0.8, sendA: 0.22 }, chords: { volume: 0.8, sendA: 0.22 } } },
  "progressive-trance": { category: "Electronic", loudnessTrimDb: 0, overrides: { lead: { volume: 0.84, sendA: 0.26 }, chords: { volume: 0.82, sendA: 0.26 } } },
  "psytrance": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, bass: { volume: 0.97 }, lead: { volume: 0.86, pan: 0.22 }, fx: { volume: 0.8 } } },
  "ragga-jungle": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.88 }, snare: { volume: 0.92, sendA: 0.16 }, bass: { volume: 0.98 }, chords: { volume: 0.72 } } },
  "raw-techno": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 1.0 }, snare: { volume: 0.9 }, percussion: { volume: 0.8 } } },
  "riddim": { category: "Electronic", loudnessTrimDb: 0.92, overrides: { kick: { volume: 0.97 }, bass: { volume: 0.99 }, lead: { volume: 0.6 } } },
  "sambass": { category: "Electronic", loudnessTrimDb: 0, overrides: { snare: { volume: 0.9 }, percussion: { volume: 0.92, pan: -0.42 }, bass: { volume: 0.92 } } },
  "schranz": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 1.0 }, bass: { volume: 0.96 }, percussion: { volume: 0.82 } } },
  "speedbass": { category: "Electronic", loudnessTrimDb: 0, overrides: { bass: { volume: 0.98 }, kick: { volume: 0.97 } } },
  "speed-garage": { category: "Electronic", loudnessTrimDb: 0, overrides: { hihat: { volume: 0.74, pan: -0.34, sendB: 0.2 }, bass: { volume: 0.94 } } },
  "synthwave": { category: "Electronic", loudnessTrimDb: 0, overrides: { snare: { volume: 0.88, sendA: 0.22 }, chords: { volume: 0.86, pan: -0.3, sendA: 0.2 }, lead: { volume: 0.84, pan: 0.3, sendA: 0.22 }, bass: { volume: 0.92 } }, duck: { duckDb: 5, releaseMs: 150 } }, // slow tempo and a sustained bass: a longer release keeps it from chopping
  "tearout-dubstep": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, bass: { volume: 1.0 }, snare: { volume: 0.72 } } },
  "tech-house": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.97 }, bass: { volume: 0.94 }, percussion: { volume: 0.76, sendB: 0.26 } } },
  "techstep": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.94 }, snare: { volume: 0.92 }, bass: { volume: 0.98 } } },
  "tech-trance": { category: "Electronic", loudnessTrimDb: -4.32, overrides: { kick: { volume: 0.99 }, bass: { volume: 0.96 }, lead: { volume: 0.84, sendA: 0.24 } } },
  "trip-hop": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.8 }, snare: { volume: 0.68, sendA: 0.2 }, hihat: { volume: 0.52, pan: -0.28 }, bass: { volume: 0.95 }, chords: { volume: 0.84, sendA: 0.28 }, lead: { volume: 0.6, sendA: 0.26 }, fx: { volume: 0.36 } } },
  "tropical-house": { category: "Electronic", loudnessTrimDb: 0, overrides: { percussion: { volume: 0.82, pan: 0.42 }, chords: { volume: 0.78, sendA: 0.2 }, lead: { volume: 0.74, sendA: 0.2 } } },
  "uk-drill": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, bass: { volume: 0.99 }, hihat: { volume: 0.84, pan: -0.4, sendB: 0.2 } } },
  "uk-funky": { category: "Electronic", loudnessTrimDb: 0, overrides: { bass: { volume: 0.94 }, percussion: { volume: 0.82, pan: 0.4 } } },
  "uk-garage": { category: "Electronic", loudnessTrimDb: 0, overrides: { hihat: { volume: 0.72, pan: -0.36, sendB: 0.22 }, bass: { volume: 0.95 }, chords: { volume: 0.78, sendA: 0.22 } } },
  "uplifting-trance": { category: "Electronic", loudnessTrimDb: -3.65, overrides: { lead: { volume: 0.9, pan: 0.16, sendA: 0.28 }, chords: { volume: 0.84, pan: -0.16, sendA: 0.28 }, bass: { volume: 0.9 } } },
  "vaporwave": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.6 }, snare: { volume: 0.5, sendA: 0.24 }, hihat: { volume: 0.46 }, bass: { volume: 0.86 }, chords: { volume: 0.92, sendA: 0.36 }, lead: { volume: 0.66, sendA: 0.32 }, fx: { volume: 0.34 } } },
  "vocal-trance": { category: "Electronic", loudnessTrimDb: -2.62, overrides: { lead: { volume: 0.92, sendA: 0.28 }, chords: { volume: 0.82, sendA: 0.26 } } },
  "wave": { category: "Electronic", loudnessTrimDb: 0, overrides: { kick: { volume: 0.76 }, hihat: { volume: 0.56 }, bass: { volume: 0.96 }, chords: { volume: 0.88, sendA: 0.32 }, lead: { volume: 0.78, sendA: 0.3 } } },
  "boom-bap": { humanise: 0.34, category: "Hip Hop", loudnessTrimDb: 0, overrides: { kick: { volume: 0.94, sendA: 0.04 }, snare: { volume: 0.92, sendA: 0.12 }, hihat: { volume: 0.66 }, percussion: { volume: 0.58 }, bass: { volume: 0.94 }, chords: { volume: 0.74, sendA: 0.16 }, lead: { volume: 0.62 } }, duck: { duckDb: 6.5, releaseMs: 120 } }, // sampled and MPC-swung: velocities are part of the sample chop · sampled kick and upright-ish bass share a band
  "cloud-rap": { category: "Hip Hop", loudnessTrimDb: 0, overrides: { kick: { volume: 0.92 }, snare: { volume: 0.66, sendA: 0.24 }, hihat: { volume: 0.6, sendB: 0.2 }, bass: { volume: 0.97 }, chords: { volume: 0.86, sendA: 0.34 }, lead: { volume: 0.76, sendA: 0.3 } } },
  "conscious-hip-hop": { category: "Hip Hop", loudnessTrimDb: 0, overrides: { kick: { volume: 0.86 }, snare: { volume: 0.84 }, hihat: { volume: 0.6 }, bass: { volume: 0.95 }, chords: { volume: 0.78, sendA: 0.18 }, lead: { volume: 0.72, sendA: 0.18 } } },
  "east-coast-hip-hop": { category: "Hip Hop", loudnessTrimDb: 0, overrides: { kick: { volume: 0.95 }, snare: { volume: 0.9 }, hihat: { volume: 0.64 }, bass: { volume: 0.95 }, chords: { volume: 0.74, sendA: 0.14 } } },
  "emo-rap": { category: "Hip Hop", loudnessTrimDb: 0, overrides: { kick: { volume: 0.92 }, snare: { volume: 0.7, sendA: 0.2 }, hihat: { volume: 0.7, pan: -0.34 }, bass: { volume: 0.96 }, chords: { volume: 0.82, sendA: 0.3 }, lead: { volume: 0.84, sendA: 0.28 } } },
  "g-funk": { category: "Hip Hop", loudnessTrimDb: 0, overrides: { kick: { volume: 0.94 }, snare: { volume: 0.82 }, bass: { volume: 0.98 }, chords: { volume: 0.7, sendA: 0.14 }, lead: { volume: 0.88, pan: 0.24, sendA: 0.22 } } },
  "lofi-hip-hop": { category: "Hip Hop", loudnessTrimDb: -7.0, overrides: { kick: { volume: 0.82 }, snare: { volume: 0.64, sendA: 0.22 }, hihat: { volume: 0.52, pan: -0.3 }, bass: { volume: 0.90 }, chords: { volume: 0.82, pan: -0.20, sendA: 0.32 }, lead: { volume: 0.70, pan: 0.20, sendA: 0.28 }, fx: { volume: 0.36 } } },
  "old-school-hip-hop": { category: "Hip Hop", loudnessTrimDb: 0, overrides: { kick: { volume: 0.95 }, snare: { volume: 0.92, sendA: 0.1 }, hihat: { volume: 0.68 }, percussion: { volume: 0.7, pan: 0.4 }, bass: { volume: 0.94 } } },
  "southern-hip-hop": { category: "Hip Hop", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, snare: { volume: 0.8 }, hihat: { volume: 0.74 }, bass: { volume: 0.99 }, chords: { volume: 0.72, sendA: 0.2 }, lead: { volume: 0.7, sendA: 0.2 } } },
  "trap-rap": { category: "Hip Hop", loudnessTrimDb: 0, overrides: { kick: { volume: 0.98 }, snare: { volume: 0.8 }, hihat: { volume: 0.84, pan: -0.42, sendB: 0.18 }, bass: { volume: 0.99 } }, duck: { duckDb: 7, releaseMs: 90 } }, // the 808 *is* the bass and the kick at once — producers duck it hard and quickly
  "west-coast-hip-hop": { category: "Hip Hop", loudnessTrimDb: 0, overrides: { kick: { volume: 0.94 }, snare: { volume: 0.86 }, hihat: { volume: 0.68 }, bass: { volume: 0.95 }, lead: { volume: 0.78, pan: 0.22 } } },
  "acid-jazz": { category: "Jazz/Blues", loudnessTrimDb: 0, overrides: { kick: { volume: 0.86 }, snare: { volume: 0.84, sendA: 0.12 }, bass: { volume: 0.96 }, chords: { volume: 0.82, pan: -0.2 }, lead: { volume: 0.8, pan: 0.2 }, fx: { volume: 0.36, sendA: 0.12 } } },
  "bebop": { humanise: 0.4, category: "Jazz/Blues", loudnessTrimDb: 0, overrides: { kick: { volume: 0.62, sendA: 0.08 }, snare: { volume: 0.66, sendA: 0.1 }, hihat: { volume: 0.56 }, percussion: { volume: 0.46 }, bass: { volume: 0.98 }, chords: { volume: 0.76, sendA: 0.14 }, lead: { volume: 0.84, sendA: 0.16 } }  }, // bebop comping is defined by accent, not by grid position
  "chicago-blues": { humanise: 0.42, category: "Jazz/Blues", loudnessTrimDb: 0, overrides: { kick: { volume: 0.78 }, snare: { volume: 0.8, sendA: 0.14 }, bass: { volume: 0.92 }, chords: { volume: 0.84, pan: -0.22 }, lead: { volume: 0.86, pan: 0.22, sendA: 0.2 } }, duck: { duckDb: 5.5, releaseMs: 110 } }, // a live band — the whole idiom is dynamics · an acoustic bass and a played kick: gentle and quick
  "cool-jazz": { category: "Jazz/Blues", loudnessTrimDb: 0, overrides: { kick: { volume: 0.56 }, snare: { volume: 0.6, sendA: 0.14 }, hihat: { volume: 0.52 }, percussion: { volume: 0.44 }, bass: { volume: 0.92 }, chords: { volume: 0.82, sendA: 0.18 }, lead: { volume: 0.7, sendA: 0.18 } } },
  "delta-blues": { humanise: 0.44, category: "Jazz/Blues", loudnessTrimDb: 0, overrides: { kick: { volume: 0.6 }, snare: { volume: 0.62, sendA: 0.16 }, hihat: { volume: 0.44 }, percussion: { volume: 0.4 }, bass: { volume: 0.86 }, chords: { volume: 0.88, pan: -0.2, sendA: 0.2 }, lead: { volume: 0.84, pan: 0.2, sendA: 0.2 } }, duck: { duckDb: 5.5, releaseMs: 110 } }, // solo guitar and voice; the quietest licks carry the feel · see chicago-blues
  "electric-blues": { category: "Jazz/Blues", loudnessTrimDb: 0, overrides: { kick: { volume: 0.8 }, snare: { volume: 0.82, sendA: 0.14 }, bass: { volume: 0.92 }, chords: { volume: 0.84, pan: -0.24 }, lead: { volume: 0.88, pan: 0.24, sendA: 0.2 } } },
  "free-jazz": { category: "Jazz/Blues", loudnessTrimDb: 0, overrides: { kick: { volume: 0.68, sendA: 0.14 }, snare: { volume: 0.74, sendA: 0.16 }, hihat: { volume: 0.6, sendA: 0.14 }, percussion: { volume: 0.68, pan: 0.26 }, bass: { volume: 0.96 }, chords: { volume: 0.74, sendA: 0.2 }, lead: { volume: 0.84, sendA: 0.2 } } },
  "gypsy-jazz": { category: "Jazz/Blues", loudnessTrimDb: 0, overrides: { kick: { volume: 0.58 }, snare: { volume: 0.6, sendA: 0.12 }, hihat: { volume: 0.5 }, percussion: { volume: 0.44 }, bass: { volume: 0.94 }, chords: { volume: 0.9, pan: -0.24, sendA: 0.18 }, lead: { volume: 0.88, pan: 0.24, sendA: 0.18 } } },
  "hard-bop": { category: "Jazz/Blues", loudnessTrimDb: 0, overrides: { kick: { volume: 0.7, sendA: 0.1 }, snare: { volume: 0.78, sendA: 0.12 }, hihat: { volume: 0.6 }, bass: { volume: 0.96 }, chords: { volume: 0.8, sendA: 0.16 }, lead: { volume: 0.85, sendA: 0.18 } } },
  "jazz-fusion": { category: "Jazz/Blues", loudnessTrimDb: 0, overrides: { kick: { volume: 0.86 }, snare: { volume: 0.84, sendA: 0.12 }, bass: { volume: 0.97 }, chords: { volume: 0.84, pan: -0.22, sendA: 0.14 }, lead: { volume: 0.82, pan: 0.22, sendA: 0.16 } } },
  "modal-jazz": { category: "Jazz/Blues", loudnessTrimDb: 0, overrides: { kick: { volume: 0.6 }, snare: { volume: 0.64, sendA: 0.12 }, hihat: { volume: 0.58 }, bass: { volume: 0.96 }, chords: { volume: 0.84, sendA: 0.18 }, lead: { volume: 0.78, sendA: 0.18 } } },
  "smooth-jazz": { category: "Jazz/Blues", loudnessTrimDb: 0, overrides: { kick: { volume: 0.6 }, snare: { volume: 0.56, sendA: 0.16 }, hihat: { volume: 0.5 }, percussion: { volume: 0.5, pan: 0.3 }, bass: { volume: 0.9 }, chords: { volume: 0.84, sendA: 0.24 }, lead: { volume: 0.8, sendA: 0.24 } } },
  "texas-blues": { category: "Jazz/Blues", loudnessTrimDb: 0, overrides: { kick: { volume: 0.8 }, snare: { volume: 0.8, sendA: 0.14 }, bass: { volume: 0.92 }, chords: { volume: 0.8, pan: -0.22 }, lead: { volume: 0.9, pan: 0.22, sendA: 0.2 } } },
  "traditional-jazz": { category: "Jazz/Blues", loudnessTrimDb: -7.9, overrides: { kick: { volume: 0.58, sendA: 0.12 }, snare: { volume: 0.68, sendA: 0.22 }, hihat: { volume: 0.48 }, percussion: { volume: 0.54, pan: 0.28 }, bass: { volume: 0.78 }, chords: { volume: 0.80, pan: -0.28, sendA: 0.24 }, lead: { volume: 0.78, pan: 0.28, sendA: 0.26 } } },
  "afrobeat": { humanise: 0.36, category: "Latin/World", loudnessTrimDb: 0, overrides: { snare: { volume: 0.7 }, percussion: { volume: 0.96, pan: -0.44, sendB: 0.2 }, bass: { volume: 0.9 }, chords: { volume: 0.76, pan: 0.18 }, lead: { volume: 0.74 } }  }, // a live percussion ensemble is the lead voice
  "amapiano": { category: "Latin/World", loudnessTrimDb: 0, overrides: { kick: { volume: 0.86 }, percussion: { volume: 0.88, pan: -0.36 }, bass: { volume: 0.94 }, chords: { volume: 0.82, sendA: 0.2 }, lead: { volume: 0.74, sendA: 0.2 } } },
  "bachata": { category: "Latin/World", loudnessTrimDb: 0, overrides: { kick: { volume: 0.78 }, snare: { volume: 0.68 }, percussion: { volume: 0.9, pan: -0.4 }, bass: { volume: 0.86 }, chords: { volume: 0.68 }, lead: { volume: 0.82, pan: 0.18, sendA: 0.2 } } },
  "bossa-nova": { category: "Latin/World", loudnessTrimDb: -8.1, overrides: { kick: { volume: 0.45 }, snare: { volume: 0.40, sendA: 0.16 }, hihat: { volume: 0.42 }, percussion: { volume: 0.65, pan: -0.35, sendA: 0.18 }, bass: { volume: 0.76 }, chords: { volume: 0.82, pan: 0.28, sendA: 0.28 }, lead: { volume: 0.82, sendA: 0.32 }, fx: { volume: 0.15 } } },
  "cumbia": { category: "Latin/World", loudnessTrimDb: 0, overrides: { percussion: { volume: 0.94, pan: -0.42 }, bass: { volume: 0.88 }, chords: { volume: 0.76, pan: 0.18 }, lead: { volume: 0.74 } } },
  "dancehall": { category: "Latin/World", loudnessTrimDb: 0, overrides: { kick: { volume: 0.9 }, bass: { volume: 0.97 }, percussion: { volume: 0.84, pan: -0.38, sendB: 0.2 }, chords: { volume: 0.68, sendA: 0.16 } } },
  "kuduro": { category: "Latin/World", loudnessTrimDb: 0, overrides: { kick: { volume: 0.92 }, percussion: { volume: 0.98, pan: -0.44, sendB: 0.22 }, bass: { volume: 0.94 } } },
  "reggae": { category: "Latin/World", loudnessTrimDb: -5.8, overrides: { kick: { volume: 0.74 }, snare: { volume: 0.55, sendA: 0.24, sendB: 0.28 }, hihat: { volume: 0.44 }, percussion: { volume: 0.6 }, bass: { volume: 0.98 }, chords: { volume: 0.82, pan: 0.28, sendA: 0.38, sendB: 0.32 }, lead: { volume: 0.64, pan: -0.24, sendA: 0.28, sendB: 0.25 }, fx: { volume: 0.3, sendA: 0.24 } } },
  "reggaeton": { category: "Latin/World", loudnessTrimDb: 0, overrides: { kick: { volume: 0.94 }, snare: { volume: 0.68 }, percussion: { volume: 0.9, pan: -0.42 }, bass: { volume: 0.96 }, lead: { volume: 0.74 } } },
  "salsa": { category: "Latin/World", loudnessTrimDb: 0, overrides: { kick: { volume: 0.7 }, snare: { volume: 0.66 }, percussion: { volume: 1.0, pan: -0.42, sendA: 0.16, sendB: 0.18 }, bass: { volume: 0.94 }, chords: { volume: 0.76, pan: 0.2 }, lead: { volume: 0.8, sendA: 0.18 } } },
  "samba": { category: "Latin/World", loudnessTrimDb: 0, overrides: { percussion: { volume: 1.0, pan: -0.44, sendB: 0.2 }, bass: { volume: 0.9 }, chords: { volume: 0.74, pan: 0.2 }, lead: { volume: 0.78 } } },
  "alternative-rnb": { category: "Pop/R&B", loudnessTrimDb: 0, overrides: { kick: { volume: 0.8 }, hihat: { volume: 0.52, pan: -0.3 }, bass: { volume: 0.95 }, chords: { volume: 0.86, sendA: 0.3 }, lead: { volume: 0.88, sendA: 0.3 } } },
  "city-pop": { category: "Pop/R&B", loudnessTrimDb: -8.3, overrides: { kick: { volume: 0.84 }, snare: { volume: 0.80, sendA: 0.22 }, hihat: { volume: 0.62 }, bass: { volume: 0.88 }, chords: { volume: 0.80, pan: -0.32, sendA: 0.28, sendB: 0.12 }, lead: { volume: 0.85, pan: 0.28, sendA: 0.28, sendB: 0.15 } } },
  "contemporary-rnb": { category: "Pop/R&B", loudnessTrimDb: 0, overrides: { kick: { volume: 0.92 }, snare: { volume: 0.7 }, hihat: { volume: 0.7, pan: -0.34 }, bass: { volume: 0.97 }, lead: { volume: 0.92, sendA: 0.22 } } },
  "disco": { category: "Pop/R&B", loudnessTrimDb: 0, overrides: { snare: { volume: 0.86, sendA: 0.16 }, hihat: { volume: 0.7, pan: -0.28, sendB: 0.16 }, percussion: { volume: 0.8, pan: 0.4, sendB: 0.22 }, bass: { volume: 0.94 }, chords: { volume: 0.8, pan: -0.24, sendA: 0.2 }, lead: { volume: 0.82, pan: 0.24, sendA: 0.2 } }, duck: { duckDb: 5.5, releaseMs: 140 } }, // four-on-the-floor with a melodic bass line that has to come back between kicks
  "eurodance": { category: "Pop/R&B", loudnessTrimDb: 0, overrides: { kick: { volume: 0.96 }, bass: { volume: 0.94 }, chords: { volume: 0.82, sendA: 0.22 }, lead: { volume: 0.92, sendA: 0.24 }, fx: { volume: 0.72 } } },
  "funk": { humanise: 0.38, category: "Pop/R&B", loudnessTrimDb: -8.2, overrides: { kick: { volume: 0.86 }, snare: { volume: 0.84, sendA: 0.14 }, hihat: { volume: 0.68, pan: -0.26 }, percussion: { volume: 0.74, pan: 0.36 }, bass: { volume: 0.88 }, chords: { volume: 0.80, pan: -0.32, sendA: 0.16 }, lead: { volume: 0.82, pan: 0.32, sendA: 0.18 } } },
  "j-pop": { category: "Pop/R&B", loudnessTrimDb: 0, overrides: { kick: { volume: 0.92 }, snare: { volume: 0.86 }, hihat: { volume: 0.72 }, bass: { volume: 0.92 }, chords: { volume: 0.8, sendA: 0.18 }, lead: { volume: 0.94, sendA: 0.2 }, fx: { volume: 0.7 } } },
  "k-pop": { category: "Pop/R&B", loudnessTrimDb: -3.79, overrides: { kick: { volume: 0.94 }, snare: { volume: 0.88 }, bass: { volume: 0.94 }, lead: { volume: 0.94, sendA: 0.2 }, fx: { volume: 0.74 } } },
  "motown": { humanise: 0.36, category: "Pop/R&B", loudnessTrimDb: 0, overrides: { kick: { volume: 0.76 }, snare: { volume: 0.78, sendA: 0.16 }, hihat: { volume: 0.56 }, percussion: { volume: 0.72, pan: 0.36 }, bass: { volume: 0.94 }, chords: { volume: 0.76, sendA: 0.16 }, lead: { volume: 0.92, pan: 0.1, sendA: 0.22 } }  }, // see soul — same rooms, same players
  "neo-soul": { category: "Pop/R&B", loudnessTrimDb: 0, overrides: { kick: { volume: 0.78 }, snare: { volume: 0.72, sendA: 0.14 }, hihat: { volume: 0.54, pan: -0.26 }, bass: { volume: 0.95 }, chords: { volume: 0.88, pan: -0.18, sendA: 0.24 }, lead: { volume: 0.9, sendA: 0.26 } } },
  "soul": { humanise: 0.36, category: "Pop/R&B", loudnessTrimDb: 0, overrides: { kick: { volume: 0.78 }, snare: { volume: 0.78, sendA: 0.16 }, hihat: { volume: 0.58 }, percussion: { volume: 0.7, pan: 0.36 }, bass: { volume: 0.94 }, chords: { volume: 0.78, sendA: 0.16 }, lead: { volume: 0.94, sendA: 0.24 } }  }, // session players: Motown's own kit is famously dynamic
  "synth-pop": { category: "Pop/R&B", loudnessTrimDb: -2.0, overrides: { kick: { volume: 0.86 }, snare: { volume: 0.82, sendA: 0.24 }, bass: { volume: 0.88 }, chords: { volume: 0.80, pan: -0.25, sendA: 0.28 }, lead: { volume: 0.86, pan: 0.25, sendA: 0.30 } } },
  "traditional-pop": { category: "Pop/R&B", loudnessTrimDb: 0, overrides: { kick: { volume: 0.66 }, snare: { volume: 0.62, sendA: 0.16 }, hihat: { volume: 0.48 }, percussion: { volume: 0.5 }, bass: { volume: 0.86 }, chords: { volume: 0.78, sendA: 0.2 }, lead: { volume: 0.94, sendA: 0.26 }, fx: { volume: 0.24 } } },
  "alternative-rock": { category: "Rock/Metal", loudnessTrimDb: 0, overrides: { snare: { volume: 0.88, sendA: 0.18 }, chords: { volume: 0.88 }, lead: { volume: 0.8 } } },
  "black-metal": { category: "Rock/Metal", loudnessTrimDb: 2.78, overrides: { kick: { volume: 0.96 }, snare: { volume: 0.94 }, hihat: { volume: 0.72 }, chords: { volume: 0.84, sendA: 0.14 }, lead: { volume: 0.78 } } },
  "blues-rock": { category: "Rock/Metal", loudnessTrimDb: -1.18, overrides: { kick: { volume: 0.88 }, snare: { volume: 0.88, sendA: 0.16 }, bass: { volume: 0.9 }, chords: { volume: 0.84 }, lead: { volume: 0.9, sendA: 0.18 } } },
  "death-metal": { category: "Rock/Metal", loudnessTrimDb: 2.52, overrides: { kick: { volume: 1.0 }, snare: { volume: 0.95 }, chords: { volume: 0.88, pan: -0.5 }, lead: { volume: 0.8, pan: 0.5 } } },
  "doom-metal": { category: "Rock/Metal", loudnessTrimDb: -2.43, overrides: { kick: { volume: 0.92 }, snare: { volume: 0.84, sendA: 0.26 }, bass: { volume: 0.98 }, chords: { volume: 0.9, sendA: 0.2 }, lead: { volume: 0.76, sendA: 0.22 } } },
  "grunge": { category: "Rock/Metal", loudnessTrimDb: -0.94, overrides: { kick: { volume: 0.88 }, snare: { volume: 0.9, sendA: 0.18 }, chords: { volume: 0.88 }, lead: { volume: 0.78 } } },
  "hard-rock": { category: "Rock/Metal", loudnessTrimDb: -7.1, overrides: { kick: { volume: 0.90 }, snare: { volume: 0.88, sendA: 0.18 }, bass: { volume: 0.86 }, chords: { volume: 0.86, pan: -0.42, sendA: 0.14 }, lead: { volume: 0.86, pan: 0.40, sendA: 0.20 } } },
  "heavy-metal": { category: "Rock/Metal", loudnessTrimDb: 1.29, overrides: { kick: { volume: 0.96 }, snare: { volume: 0.93 }, chords: { volume: 0.9, pan: -0.5 }, lead: { volume: 0.84, pan: 0.5 } } },
  "math-rock": { category: "Rock/Metal", loudnessTrimDb: 0.11, overrides: { snare: { volume: 0.86, sendA: 0.12 }, chords: { volume: 0.88, pan: -0.4 }, lead: { volume: 0.86, pan: 0.4 }, fx: { volume: 0.36 } } },
  "metalcore": { category: "Rock/Metal", loudnessTrimDb: 2.07, overrides: { kick: { volume: 1.0 }, snare: { volume: 0.94 }, bass: { volume: 0.94 }, chords: { volume: 0.9, pan: -0.5 }, lead: { volume: 0.82, pan: 0.5 } } },
  "new-wave": { category: "Rock/Metal", loudnessTrimDb: 0.64, overrides: { kick: { volume: 0.86 }, snare: { volume: 0.84, sendA: 0.2 }, bass: { volume: 0.92 }, chords: { volume: 0.82, sendA: 0.16 }, lead: { volume: 0.84, sendA: 0.18 } } },
  "post-punk": { category: "Rock/Metal", loudnessTrimDb: -0.16, overrides: { kick: { volume: 0.88 }, snare: { volume: 0.86, sendA: 0.2 }, bass: { volume: 0.96 }, chords: { volume: 0.82, sendA: 0.18 }, lead: { volume: 0.76, sendA: 0.2 } } },
  "progressive-rock": { category: "Rock/Metal", loudnessTrimDb: 0, overrides: { snare: { volume: 0.84, sendA: 0.16 }, bass: { volume: 0.9 }, chords: { volume: 0.84, pan: -0.38 }, lead: { volume: 0.82, pan: 0.38 }, fx: { volume: 0.44 } } },
  "punk-rock": { category: "Rock/Metal", loudnessTrimDb: 0.04, overrides: { kick: { volume: 0.94 }, snare: { volume: 0.96 }, bass: { volume: 0.9 }, chords: { volume: 0.9, pan: -0.42 }, lead: { volume: 0.8, pan: 0.42 } } },
  "rock-and-roll": { category: "Rock/Metal", loudnessTrimDb: 0, overrides: { kick: { volume: 0.8 }, snare: { volume: 0.86, sendA: 0.18 }, hihat: { volume: 0.56 }, bass: { volume: 0.9 }, chords: { volume: 0.84, pan: -0.35 }, lead: { volume: 0.86, pan: 0.35, sendA: 0.18 } } },
  "shoe-gaze": { category: "Rock/Metal", loudnessTrimDb: 0, overrides: { kick: { volume: 0.78 }, snare: { volume: 0.74, sendA: 0.28 }, bass: { volume: 0.94 }, chords: { volume: 0.94, sendA: 0.3 }, lead: { volume: 0.82, sendA: 0.32 }, fx: { volume: 0.46, sendA: 0.28 } } },
  "thrash-metal": { category: "Rock/Metal", loudnessTrimDb: 1.56, overrides: { kick: { volume: 0.98 }, snare: { volume: 0.96 }, hihat: { volume: 0.76 }, chords: { volume: 0.88, pan: -0.48 }, lead: { volume: 0.82, pan: 0.48 } } },
};
const DEFAULT_TRACK_MIX: TrackMix = { volume: 0.8, pan: 0, sendA: 0, sendB: 0 };
export const MIX_WIDTH_SCALE = 3;
const WIDTH_MONO_TRACKS: ReadonlySet<MixTrackId> = new Set(["kick", "bass", "snare"]);
export function widenPan(trackId: MixTrackId, pan: number): number {
  if (!Number.isFinite(pan)) return 0;
  const scaled = WIDTH_MONO_TRACKS.has(trackId) ? pan : pan * MIX_WIDTH_SCALE;
  return Math.max(-1, Math.min(1, scaled));
}
function resolveTrackMix(genreMix: GenreMix, trackId: MixTrackId): TrackMix {
  const base = CATEGORY_MIX_PROFILES[genreMix.category] ?? CATEGORY_MIX_PROFILES.Electronic;
  const baseTrack = base[trackId] ?? DEFAULT_TRACK_MIX;
  const override = genreMix.overrides?.[trackId];
  if (!override) return { ...baseTrack, pan: widenPan(trackId, baseTrack.pan) };
  return { volume: override.volume ?? baseTrack.volume, pan: widenPan(trackId, override.pan ?? baseTrack.pan), sendA: override.sendA ?? baseTrack.sendA, sendB: override.sendB ?? baseTrack.sendB };
}
export const GENRE_MIX_RESOLVED: Record<string, ResolvedGenreMix> = Object.fromEntries(
  Object.entries(GENRE_MIX).map(([genreId, genreMix]) => [
    genreId,
    Object.fromEntries(
      MIX_TRACK_IDS.map((trackId) => [trackId, resolveTrackMix(genreMix, trackId)])
    ) as ResolvedGenreMix,
  ])
);
export function resolveGenreMix(genreId: string | undefined | null): ResolvedGenreMix | null {
  if (!genreId) return null;
  return GENRE_MIX_RESOLVED[genreId] ?? null;
}
export function getGenreLoudnessTrimDb(genreId: string | undefined | null): number {
  if (!genreId) return 0;
  const entry = GENRE_MIX[genreId];
  if (!entry || !Number.isFinite(entry.loudnessTrimDb)) return 0;
  return Math.max(LOUDNESS_TRIM_MIN_DB, Math.min(LOUDNESS_TRIM_MAX_DB, entry.loudnessTrimDb));
}
export function resolveMixTrackId(track: Pick<SequencerTrack, "track_id" | "name">): MixTrackId | null {
  const id = (track.track_id || "").toLowerCase();
  if ((MIX_TRACK_IDS as readonly string[]).includes(id)) return id as MixTrackId;
  if (id === "audio") return "fx";
  const name = (track.name || "").toLowerCase();
  if (name.includes("kick")) return "kick";
  if (name.includes("snare") || name.includes("clap")) return "snare";
  if (name.includes("hat")) return "hihat";
  if (name.includes("perc") || name.includes("shaker") || name.includes("rim")) return "percussion";
  if (name.includes("bass")) return "bass";
  if (name.includes("chord") || name.includes("pad") || name.includes("organ")) return "chords";
  if (name.includes("lead") || name.includes("melod")) return "lead";
  if (name.includes("fx") || name.includes("sweep") || name.includes("riser")) return "fx";
  return null;
}
export function getGenreHumaniseAmount(
  genreId: string | undefined | null,
  track: Pick<SequencerTrack, "track_id" | "name">
): number {
  if (!genreId) return 0;
  const entry = GENRE_MIX[genreId];
  if (!entry) return 0;
  const role = resolveMixTrackId(track);
  if (!role) return 0;
  const base = entry.humanise ?? HUMANISE_BY_CATEGORY[entry.category] ?? 0;
  if (!(base > 0)) return 0;
  return base * HUMANISE_TRACK_SCALE[role];
}
export function getGenreDuck(genreId: string | undefined | null): DuckSetting {
  const entry = genreId ? GENRE_MIX[genreId] : undefined;
  const base = entry ? DUCK_BY_CATEGORY[entry.category] ?? DEFAULT_DUCK : DEFAULT_DUCK;
  const duckDb = entry?.duck?.duckDb ?? base.duckDb;
  const releaseMs = entry?.duck?.releaseMs ?? base.releaseMs;
  return { duckDb: Math.max(DUCK_DB_MIN, Math.min(DUCK_DB_MAX, Number.isFinite(duckDb) ? duckDb : DEFAULT_DUCK.duckDb)), releaseMs: Math.max( DUCK_RELEASE_MIN_MS, Math.min(DUCK_RELEASE_MAX_MS, Number.isFinite(releaseMs) ? releaseMs : DEFAULT_DUCK.releaseMs) ) };
}
function copyPatternTracks(pattern: SequencerPattern): SequencerPattern {
  return {
    ...pattern,
    tracks: pattern.tracks.map((track) => ({ ...track, steps: [...track.steps], velocity: track.velocity ? [...track.velocity] : undefined, pitch: track.pitch ? [...track.pitch] : undefined, gate: track.gate ? [...track.gate] : undefined, ratchet: track.ratchet ? [...track.ratchet] : undefined, probability: track.probability ? [...track.probability] : undefined })),
  };
}
export function applyGenreMixDefaults(pattern: SequencerPattern, genreId?: string): SequencerPattern {
  const id = genreId ?? pattern.genre_id;
  const resolved = resolveGenreMix(id);
  const copy = copyPatternTracks(pattern);
  if (!resolved) return copy;
  return {
    ...copy,
    tracks: copy.tracks.map((track) => {
      const role = resolveMixTrackId(track);
      if (!role) return track;
      const mix = resolved[role];
      const insert = resolveTrackInsertForGenre(role, id);
      return { ...track, volume: mix.volume, pan: mix.pan, sendA: mix.sendA, sendB: mix.sendB, insert };
    }),
  };
}
export function humanisePatternVelocities(pattern: SequencerPattern, genreId?: string): SequencerPattern {
  const id = genreId ?? pattern.genre_id;
  const copy = copyPatternTracks(pattern);
  if (!id || !GENRE_MIX[id]) return copy;
  const seed = patternSeed(copy as unknown as { genre_id?: string; bpm?: number; totalSteps?: number });
  return {
    ...copy,
    tracks: copy.tracks.map((track, trackIdx) => {
      const amount = getGenreHumaniseAmount(id, track);
      if (amount <= 0) return track;
      const base = track.velocity ? [...track.velocity] : [];
      const velocity = track.steps.map((step, stepIdx) => {
        const value = base[stepIdx] ?? 100;
        return step > 0 ? humaniseVelocity(value, seed, trackIdx, stepIdx, amount) : value;
      });
      return { ...track, velocity };
    }),
  };
}
export function patternFromGenre(genre: Pick<Genre, "id" | "sequencer_pattern"> & { common_chords?: string[] }): SequencerPattern {
  const mixed = applyGenreMixDefaults(genre.sequencer_pattern, genre.id);
  const category = (GENRE_INDEX_MAP[genre.id]?.category ?? undefined) as GenreCategory | undefined;
  const expanded = expandGenrePattern(mixed, resolveGenreExpression(genre.id, category), { commonChords: genre.common_chords });
  const humanised = humanisePatternVelocities(expanded, genre.id);
  const textured = applyGrooveTexture(humanised, genre.id, category);
  return applyMidRangeFill(textured, genre.id, category);
}
export const LEGACY_PLACEHOLDER_MIX: ResolvedGenreMix = { kick: { volume: 0.9, pan: 0.0, sendA: 0, sendB: 0 }, snare: { volume: 0.85, pan: 0.0, sendA: 0, sendB: 0 }, hihat: { volume: 0.7, pan: -0.2, sendA: 0, sendB: 0 }, percussion: { volume: 0.65, pan: 0.25, sendA: 0, sendB: 0 }, bass: { volume: 0.9, pan: 0.0, sendA: 0, sendB: 0 }, chords: { volume: 0.75, pan: 0.0, sendA: 0, sendB: 0 }, lead: { volume: 0.8, pan: 0.1, sendA: 0, sendB: 0 }, fx: { volume: 0.6, pan: 0.0, sendA: 0, sendB: 0 } };
export function isLegacyPlaceholderTrackMix(
  track: Pick<SequencerTrack, "track_id" | "name" | "volume" | "pan" | "sendA" | "sendB">
): boolean {
  const role = resolveMixTrackId(track);
  if (!role) return false;
  const legacy = LEGACY_PLACEHOLDER_MIX[role];
  return (track.volume === legacy.volume && track.pan === legacy.pan && (track.sendA ?? 0) === 0 && (track.sendB ?? 0) === 0);
}
export function migrateLegacyPlaceholderMix(
  pattern: SequencerPattern,
  genreId?: string
): SequencerPattern {
  const resolved = resolveGenreMix(genreId ?? pattern.genre_id);
  const copy = copyPatternTracks(pattern);
  if (!resolved) return copy;
  return {
    ...copy,
    tracks: copy.tracks.map((track) => {
      const role = resolveMixTrackId(track);
      if (!role || !isLegacyPlaceholderTrackMix(track)) return track;
      const mix = resolved[role];
      return { ...track, volume: mix.volume, pan: mix.pan, sendA: mix.sendA, sendB: mix.sendB };
    }),
  };
}
