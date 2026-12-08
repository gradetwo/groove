import type { SequencerPattern } from "./genre";
export const CLIP_SLOTS = ["A", "B", "C", "D", "E", "F", "G", "H"] as const;
export type ClipSlot = (typeof CLIP_SLOTS)[number];
export const RISER_STEPS = 8;
export const RISER_VELOCITY_RAMP: [number, number] = [48, 120];
export interface SongFill { tracks: string[]; steps: number[]; velocity?: number; velocityRamp?: [number, number]; }
export const DEFAULT_FILL_VELOCITY = 112;
export interface SectionOverrides { velocityRamp?: [number, number]; fill?: SongFill; riser?: boolean; transpose?: number; }
export interface SongSection {
  id: string;
  slot: ClipSlot;
  bars: number;
  mute?: string[];
  slots?: Partial<Record<string, ClipSlot>>;
  velocityScale?: number;
  label?: string;
  overrides?: SectionOverrides;
}
export interface Song {
  id: string;
  name: string;
  genreId: string;
  tempoTrack?: Array<{ atBar: number; bpm: number; curve?: "jump" | "linear" }>;
  bpm: number;
  swing: number;
  resolution: "1/8" | "1/16" | "1/32";
  clips: Partial<Record<ClipSlot, SequencerPattern>>;
  sections: SongSection[];
  loopRange: [number, number] | null;
  noteConvention?: "C4" | "C3" | "C5";
}
export const MAX_SECTION_BARS = 256;
export const MAX_SONG_BARS = 2048;
export interface SongBar {
  sectionId: string;
  slot: ClipSlot;
  slots?: Partial<Record<string, ClipSlot>>;
  barInSection: number;
  barIndex: number;
  mute: string[];
  velocityScale: number;
  fill?: SongFill;
  transpose?: number;
}
export interface SongTimeline { bars: SongBar[]; totalBars: number; sections: SongSection[]; problems: string[]; }
const clampBars = (bars: number): number => {
  if (!Number.isFinite(bars)) return 1;
  return Math.max(1, Math.min(MAX_SECTION_BARS, Math.floor(bars)));
};
const clampRamp = (value: number): number => (Number.isFinite(value) ? Math.max(0, Math.min(4, value)) : 1);
export const MAX_SECTION_TRANSPOSE = 24;
export function sectionTranspose(section: Pick<SongSection, "overrides">): number {
  const value = section.overrides?.transpose;
  if (!Number.isFinite(value)) return 0;
  return Math.max(-MAX_SECTION_TRANSPOSE, Math.min(MAX_SECTION_TRANSPOSE, Math.round(value as number)));
}
function rampAt(ramp: [number, number] | undefined, barInSection: number, count: number): number {
  if (!ramp) return 1;
  const [from, to] = [clampRamp(ramp[0]), clampRamp(ramp[1])];
  if (count <= 1) return to;
  return from + ((to - from) * barInSection) / (count - 1);
}
export interface TimelineOptions { riserLanesFor?: (slot: ClipSlot) => readonly string[]; stepsPerPassFor?: (slot: ClipSlot) => number; }
function mergeFillAndRiser(fill: SongFill | undefined, riser: SongFill | undefined): SongFill {
  if (!fill) return riser as SongFill;
  if (!riser) return fill;
  return {
    tracks: [...new Set([...fill.tracks, ...riser.tracks])],
    steps: [...new Set([...fill.steps, ...riser.steps])].sort((a, b) => a - b),
    velocity: Math.max(fill.velocity ?? DEFAULT_FILL_VELOCITY, riser.velocity ?? DEFAULT_FILL_VELOCITY),
    ...(riser.velocityRamp ? { velocityRamp: riser.velocityRamp } : {}),
  };
}
export function resolveTimeline(song: Song, options: TimelineOptions = {}): SongTimeline {
  const problems: string[] = [];
  const bars: SongBar[] = [];
  const known = new Set(Object.keys(song.clips ?? {}) as ClipSlot[]);
  for (const section of song.sections ?? []) {
    if (!known.has(section.slot)) {
      problems.push(`section "${section.label ?? section.id}" points at clip ${section.slot}, which is empty`);
      continue;
    }
    const count = clampBars(section.bars);
    if (count !== section.bars) {
      problems.push(`section "${section.label ?? section.id}" has ${section.bars} bars, clamped to ${count}`);
    }
    const scale = Number.isFinite(section.velocityScale) ? (section.velocityScale as number) : 1;
    const fill = normaliseFill(section.overrides?.fill);
    const riserLanes = section.overrides?.riser ? (options.riserLanesFor?.(section.slot) ?? []) : [];
    const riserPass = Number(options.stepsPerPassFor?.(section.slot));
    const riser =
      riserLanes.length && Number.isFinite(riserPass) && riserPass > 0
        ? (() => {
            const pass = Math.floor(riserPass);
            const first = Math.max(0, pass - RISER_STEPS);
            const steps: number[] = [];
            for (let step = first; step < pass; step += 1) steps.push(step);
            return steps.length ? { tracks: [...riserLanes], steps, velocity: RISER_VELOCITY_RAMP[1], velocityRamp: [...RISER_VELOCITY_RAMP] as [number, number] } : undefined;
          })()
        : undefined;
    const transpose = sectionTranspose(section);
    for (let bar = 0; bar < count; bar += 1) {
      bars.push({
        sectionId: section.id,
        slot: section.slot,
        ...(section.slots ? { slots: section.slots } : {}),
        barInSection: bar,
        barIndex: bars.length,
        mute: section.mute ?? [],
        velocityScale: scale * rampAt(section.overrides?.velocityRamp, bar, count),
        ...(bar === count - 1 && (fill || riser) ? { fill: mergeFillAndRiser(fill, riser) } : {}),
        ...(transpose ? { transpose } : {}),
      });
    }
  }
  if (!bars.length) problems.push("the song has no playable sections");
  if (bars.length > MAX_SONG_BARS) {
    problems.push(`the song is ${bars.length} bars, above the ${MAX_SONG_BARS}-bar limit`);
  }
  return { bars, totalBars: bars.length, sections: song.sections ?? [], problems };
}
export function normaliseFill(fill: SongFill | undefined): SongFill | undefined {
  if (!fill || !Array.isArray(fill.tracks) || !Array.isArray(fill.steps)) return undefined;
  const tracks = [...new Set(fill.tracks.filter((track): track is string => typeof track === "string" && track.length > 0))];
  const steps = [...new Set(fill.steps.filter((step) => Number.isFinite(step)).map((step) => Math.floor(step)))]
    .filter((step) => step >= 0)
    .sort((a, b) => a - b);
  if (!tracks.length || !steps.length) return undefined;
  const velocity = Number.isFinite(fill.velocity)
    ? Math.max(1, Math.min(127, Math.round(fill.velocity as number)))
    : DEFAULT_FILL_VELOCITY;
  let velocityRamp: [number, number] | undefined;
  if (Array.isArray(fill.velocityRamp) && fill.velocityRamp.length === 2) {
    const [from, to] = fill.velocityRamp;
    if (Number.isFinite(from) && Number.isFinite(to)) {
      const clamp = (value: number) => Math.max(1, Math.min(127, Math.round(value)));
      const low = clamp(Math.min(from, to));
      const high = clamp(Math.max(from, to));
      velocityRamp = [low, high];
    }
  }
  return { tracks, steps, velocity, ...(velocityRamp ? { velocityRamp } : {}) };
}
export interface CreateSongInput {
  id: string;
  name?: string;
  genreId: string;
  bpm: number;
  swing?: number;
  resolution?: "1/8" | "1/16" | "1/32";
  clip: SequencerPattern;
}
export function createSong(input: CreateSongInput): Song {
  return {
    id: input.id,
    name: input.name ?? input.genreId,
    genreId: input.genreId,
    bpm: input.bpm,
    swing: input.swing ?? 0,
    resolution: input.resolution ?? "1/16",
    clips: { A: input.clip },
    sections: [{ id: `${input.id}-s1`, slot: "A", bars: 1 }],
    loopRange: null,
  };
}
function migrateSongChain(song: Omit<Song, "sections"> & { sections?: SongSection[] }, songChain: Array<ClipSlot>): Song {
  if (song.sections?.length) return { ...song, sections: song.sections };
  return { ...song, sections: sectionsFromSongChain(song.id, songChain) };
}
export function sectionsFromSongChain(songId: string, songChain: Array<ClipSlot>): SongSection[] {
  const chain = songChain?.length ? songChain : (["A"] as Array<ClipSlot>);
  return chain.map((slot, index) => ({ id: `${songId}-s${index + 1}`, slot, bars: 1 }));
}
export function sectionsToSongChain(sections: readonly SongSection[]): Array<ClipSlot> {
  const chain: Array<ClipSlot> = [];
  for (const section of sections) {
    const slot: ClipSlot = section.slot === "B" ? "B" : "A";
    for (let bar = 0; bar < clampBars(section.bars); bar += 1) chain.push(slot);
  }
  return chain;
}
