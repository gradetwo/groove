import type { SequencerPattern, SequencerTrack } from "../types/genre";
import { resolveTimeline, type ClipSlot, type Song, type SongBar, type SongFill, type SongSection } from "../types/song";
const OPTIONAL_STEP_ARRAYS = ["velocity", "pitch", "pitches", "gate", "ratchet", "probability"] as const;
type OptionalStepArray = (typeof OPTIONAL_STEP_ARRAYS)[number];
export interface FlattenedSong { pattern: SequencerPattern; problems: string[]; totalBars: number; boundaries: number[]; totalSteps: number; }
const clipFor = (song: Song, slot: ClipSlot): SequencerPattern | undefined => song.clips?.[slot];
export function textureLanes(tracks: readonly SequencerTrack[]): string[] {
  const found: string[] = [];
  for (const track of tracks) {
    const id = (track.track_id ?? "").toLowerCase();
    const name = (track.name ?? "").toLowerCase();
    if (!/(^|[^a-z])(fx|riser|texture|sweep|noise)([^a-z]|$)/.test(`${id} ${name}`)) continue;
    if (!found.includes(track.track_id)) found.push(track.track_id);
  }
  return found;
}
function fillTargets(fill: SongFill, track: SequencerTrack): boolean {
  return fill.tracks.includes(track.track_id) || (!!track.name && fill.tracks.includes(track.name));
}
function clipLanes(clip: SequencerPattern): Array<{ key: string; track: SequencerTrack }> {
  const seen = new Map<string, number>();
  return (clip.tracks ?? []).map((track) => {
    const handle = track.laneId ?? track.track_id ?? track.name ?? "";
    const occurrence = seen.get(handle) ?? 0;
    seen.set(handle, occurrence + 1);
    return { key: `${handle}\u0000${occurrence}`, track };
  });
}
function laneIn(clip: SequencerPattern | undefined, key: string): SequencerTrack | undefined {
  return clip ? clipLanes(clip).find((lane) => lane.key === key)?.track : undefined;
}
function overrideSlotFor(bar: SongBar, baseTrack: { track_id?: string }): ClipSlot | undefined {
  const named = baseTrack.track_id ? bar.slots?.[baseTrack.track_id] : undefined;
  return named && named !== bar.slot ? named : undefined;
}
function declaredLaneFor(
  song: Song,
  bar: SongBar,
  key: string,
  baseTrack: { track_id?: string; name?: string }
): SequencerTrack | undefined {
  return laneIn(clipFor(song, overrideSlotFor(bar, baseTrack) ?? bar.slot), key);
}
function laneSourceFor(
  song: Song,
  bar: SongBar,
  key: string,
  baseTrack: { track_id?: string; name?: string }
): { clip: SequencerPattern; track: SequencerTrack } | null {
  const primary = clipFor(song, overrideSlotFor(bar, baseTrack) ?? bar.slot);
  const declared = laneIn(primary, key);
  if (primary && declared) return { clip: primary, track: declared };
  const clip = clipFor(song, bar.slot);
  const track = laneIn(clip, key);
  return clip && track ? { clip, track } : null;
}
export function flattenSong(song: Song): FlattenedSong {
  const timeline = resolveTimeline(song, {
    riserLanesFor: (slot) => textureLanes(song.clips?.[slot]?.tracks ?? []),
    stepsPerPassFor: (slot) => {
      const clip = song.clips?.[slot];
      return clip?.totalSteps || clip?.tracks?.[0]?.steps?.length || 0;
    },
  });
  const problems = [...timeline.problems];
  const bars = timeline.bars;
  if (!bars.length) {
    problems.push("nothing to render: the song has no playable bars");
    return { pattern: skeletonPattern(song), problems, totalBars: 0, totalSteps: 0, boundaries: [] };
  }
  const firstClip = clipFor(song, bars[0].slot);
  if (!firstClip) {
    problems.push(`clip ${bars[0].slot} is missing`);
    return { pattern: skeletonPattern(song), problems, totalBars: bars.length, totalSteps: 0, boundaries: [] };
  }
  const laneKeys: string[] = [];
  const baseTracks: SequencerTrack[] = [];
  {
    const seen = new Set<string>();
    for (const bar of bars) {
      const clip = clipFor(song, bar.slot);
      if (!clip) continue;
      for (const lane of clipLanes(clip)) {
        if (seen.has(lane.key)) continue;
        seen.add(lane.key);
        laneKeys.push(lane.key);
        baseTracks.push(lane.track);
      }
    }
  }
  const mismatched = bars.filter((bar) => {
    if (!clipFor(song, bar.slot)) return false;
    return laneKeys.some((key, index) => !laneSourceFor(song, bar, key, baseTracks[index]!));
  });
  for (const bar of mismatched) {
    const count = clipFor(song, bar.slot)!.tracks?.length ?? 0;
    const first = firstClip.tracks?.length ?? 0;
    problems.push(
      count === first
        ? `clip ${bar.slot} has ${count} tracks, the same count as the song's first clip, but not the same lanes; ` +
            "the bar was padded with silence"
        : `clip ${bar.slot} has ${count} tracks but the song's first clip has ${first}; the bar was padded with silence`
    );
  }
  const playable = bars.filter((bar) => clipFor(song, bar.slot) !== undefined);
  const totalSteps = playable.reduce((sum, bar) => {
    const clip = clipFor(song, bar.slot)!;
    return sum + clipSteps(clip);
  }, 0);
  const boundaries: number[] = [];
  {
    let offset = 0;
    for (const bar of playable) {
      if (bar.barInSection === 0) boundaries.push(offset);
      offset += clipSteps(clipFor(song, bar.slot)!);
    }
  }
  const tracks: SequencerTrack[] = baseTracks.map((baseTrack, trackIdx) => {
    const key = laneKeys[trackIdx]!;
    const filled = playable.some((bar) => bar.fill && fillTargets(bar.fill, baseTrack));
    const arrays = OPTIONAL_STEP_ARRAYS.filter(
      (name) =>
        playable.some((bar) =>
          Array.isArray(declaredLaneFor(song, bar, key, baseTrack)?.[name as OptionalStepArray])
        ) || (name === "velocity" && filled)
    );
    const steps: number[] = [];
    const built: Partial<Record<OptionalStepArray, unknown[]>> = {};
    for (const name of arrays) built[name] = [];
    for (const bar of playable) {
      const source = laneSourceFor(song, bar, key, baseTrack);
      const clip = source?.clip ?? clipFor(song, bar.slot)!;
      const track = source?.track;
      const clipLength = clipSteps(clip);
      const muted = !track || bar.mute.includes(track.track_id) || bar.mute.includes(track.name);
      const scale = Number.isFinite(bar.velocityScale) ? bar.velocityScale : 1;
      const fill = track && bar.fill && fillTargets(bar.fill, track) ? bar.fill : undefined;
      const fillVelocityAt = (step: number) => {
        if (!fill) return 100;
        const base = fill.velocity ?? 100;
        if (!fill.velocityRamp || fill.steps.length < 2) return base;
        const index = fill.steps.indexOf(step);
        if (index < 0) return base;
        const [from, to] = fill.velocityRamp;
        const t = index / (fill.steps.length - 1);
        return from + (to - from) * t;
      };
      const transpose = bar.transpose ?? 0;
      const shifted = (note: unknown): unknown =>
        transpose && typeof note === "number" && note > 0 ? Math.max(0, Math.min(127, note + transpose)) : note;
      for (let step = 0; step < clipLength; step += 1) {
        const on = track?.steps?.[step] ?? 0;
        const fillHit = Boolean(fill?.steps.includes(step));
        steps.push(muted ? 0 : fillHit ? 1 : on);
        for (const name of arrays) {
          const written = track?.[name as OptionalStepArray] as unknown[] | undefined;
          const value = written?.[step];
          if (name === "velocity" && !muted) {
            if (fillHit) {
              (built.velocity as number[]).push(Math.max(1, Math.min(127, Math.round(fillVelocityAt(step) * scale))));
            } else if (typeof value === "number") {
              (built.velocity as number[]).push(Math.max(1, Math.min(127, Math.round(value * scale))));
            } else {
              (built.velocity as unknown[]).push(filled ? 100 : undefined);
            }
          } else if (name === "pitch") {
            (built.pitch as unknown[]).push(shifted(value));
          } else if (name === "pitches") {
            (built.pitches as unknown[]).push(
              Array.isArray(value) ? value.map((note) => shifted(note)) : value
            );
          } else {
            (built[name] as unknown[]).push(value);
          }
        }
      }
    }
    const flattened: SequencerTrack = { ...baseTrack, steps };
    for (const name of OPTIONAL_STEP_ARRAYS) {
      delete (flattened as unknown as Record<string, unknown>)[name];
    }
    for (const name of OPTIONAL_STEP_ARRAYS) {
      const values = built[name];
      if (values) (flattened as unknown as Record<string, unknown>)[name] = values;
    }
    delete (flattened as { trackLength?: number }).trackLength;
    return flattened;
  });
  const pattern: SequencerPattern = { ...firstClip, genre_id: song.genreId || firstClip.genre_id, bpm: song.bpm || firstClip.bpm, swing: Number.isFinite(song.swing) ? song.swing : firstClip.swing, resolution: song.resolution ?? firstClip.resolution, totalSteps, tracks };
  return { pattern: song.tempoTrack?.length ? { ...pattern, tempoTrack: song.tempoTrack } : pattern, problems, totalBars: playable.length, totalSteps, boundaries };
}
export function clipSteps(clip: SequencerPattern): number {
  const declared = Number(clip.totalSteps);
  if (Number.isFinite(declared) && declared > 0) return Math.floor(declared);
  return clip.tracks?.reduce((longest, track) => Math.max(longest, track.steps?.length ?? 0), 0) || 0;
}
function skeletonPattern(song: Song): SequencerPattern {
  return { genre_id: song.genreId, bpm: song.bpm, swing: song.swing, resolution: song.resolution, totalSteps: 0, tracks: [] } as unknown as SequencerPattern;
}
export interface ExportPatternInput {
  songMode: boolean;
  activeSlot: ClipSlot;
  patterns: { A: SequencerPattern; B: SequencerPattern };
  current: SequencerPattern;
  sections: SongSection[];
  genreId: string;
  bpm: number;
  swing: number;
  resolution: "1/8" | "1/16" | "1/32";
  loopRange: [number, number] | null;
}
export interface ExportPattern { pattern: SequencerPattern; isSong: boolean; problems: string[]; }
export function sessionSong(input: ExportPatternInput): Song {
  return { id: "session", name: input.genreId, genreId: input.genreId, bpm: input.bpm, swing: input.swing, resolution: input.resolution, clips: { A: input.activeSlot === "A" ? input.current : input.patterns.A, B: input.activeSlot === "B" ? input.current : input.patterns.B }, sections: input.sections, loopRange: input.loopRange };
}
export interface SongEditorPosition { barIndex: number; sectionId: string; slot: ClipSlot; localStep: number; matchesEditor: boolean; }
export function editorPositionFor(
  input: ExportPatternInput,
  absoluteStep: number
): SongEditorPosition | null {
  if (!input.songMode || !input.sections?.length) return null;
  if (!Number.isFinite(absoluteStep) || absoluteStep < 0) return null;
  const stepsPerPass = input.current.totalSteps || input.current.tracks?.[0]?.steps?.length || 0;
  if (stepsPerPass <= 0) return null;
  const song = sessionSong(input);
  const timeline = resolveTimeline(song, {
    riserLanesFor: (slot) => textureLanes(song.clips?.[slot]?.tracks ?? []),
    stepsPerPassFor: (slot) => {
      const clip = song.clips?.[slot];
      return clip?.totalSteps || clip?.tracks?.[0]?.steps?.length || 0;
    },
  });
  const barIndex = Math.floor(absoluteStep / stepsPerPass);
  const bar = timeline.bars[barIndex];
  if (!bar) return null;
  return { barIndex, sectionId: bar.sectionId, slot: bar.slot, localStep: absoluteStep % stepsPerPass, matchesEditor: bar.slot === input.activeSlot };
}
export function patternForExport(input: ExportPatternInput): ExportPattern {
  if (!input.songMode || !input.sections?.length) {
    return { pattern: input.current, isSong: false, problems: [] };
  }
  const flattened = flattenSong(sessionSong(input));
  return { pattern: flattened.pattern, isSong: true, problems: flattened.problems };
}
