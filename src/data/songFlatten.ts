import type { SequencerPattern, SequencerTrack } from "../types/genre";
import { resolveTimeline, type ClipSlot, type Song, type SongBar, type SongFill, type SongSection } from "../types/song";
const OPTIONAL_STEP_ARRAYS = ["velocity", "pitch", "pitches", "gate", "ratchet", "probability"] as const;
type OptionalStepArray = (typeof OPTIONAL_STEP_ARRAYS)[number];
export interface FlattenedSong { pattern: SequencerPattern; problems: string[]; totalBars: number; boundaries: number[]; totalSteps: number; }
const clipFor = (song: Song, slot: ClipSlot): SequencerPattern | undefined => song.clips?.[slot];
export function textureLanes(tracks: readonly SequencerTrack[]): string[] {
  const found: string[] = [];
  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i]!;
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
function buildClipLaneMap(clip: SequencerPattern): { list: Array<{ key: string; track: SequencerTrack }>; byKey: Map<string, SequencerTrack> } {
  const tracks = clip.tracks ?? [];
  const seen = new Map<string, number>();
  const list: Array<{ key: string; track: SequencerTrack }> = new Array(tracks.length);
  const byKey = new Map<string, SequencerTrack>();
  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i]!;
    const handle = track.laneId ?? track.track_id ?? track.name ?? "";
    const occ = seen.get(handle) ?? 0;
    seen.set(handle, occ + 1);
    const key = `${handle}\u0000${occ}`;
    list[i] = { key, track };
    byKey.set(key, track);
  }
  return { list, byKey };
}
function overrideSlotFor(bar: SongBar, baseTrack: { track_id?: string }): ClipSlot | undefined {
  const named = baseTrack.track_id ? bar.slots?.[baseTrack.track_id] : undefined;
  return named && named !== bar.slot ? named : undefined;
}
function shiftPitch(note: unknown, transpose: number): unknown {
  return transpose && typeof note === "number" && note > 0 ? Math.max(0, Math.min(127, note + transpose)) : note;
}
function fillVelForStep(fill: SongFill, step: number): number {
  const base = fill.velocity ?? 100;
  if (!fill.velocityRamp || fill.steps.length < 2) return base;
  const idx = fill.steps.indexOf(step);
  if (idx < 0) return base;
  const [from, to] = fill.velocityRamp;
  return from + (to - from) * (idx / (fill.steps.length - 1));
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
  const firstClip = clipFor(song, bars[0]!.slot);
  if (!firstClip) {
    problems.push(`clip ${bars[0]!.slot} is missing`);
    return { pattern: skeletonPattern(song), problems, totalBars: bars.length, totalSteps: 0, boundaries: [] };
  }
  // Pre-index every unique clip ONCE: O(unique_clips * T) instead of O(B * T^2)
  const clipIndex = new Map<SequencerPattern, { list: Array<{ key: string; track: SequencerTrack }>; byKey: Map<string, SequencerTrack> }>();
  const getIndex = (clip: SequencerPattern) => {
    let idx = clipIndex.get(clip);
    if (!idx) {
      idx = buildClipLaneMap(clip);
      clipIndex.set(clip, idx);
    }
    return idx;
  };
  const laneIn = (clip: SequencerPattern | undefined, key: string): SequencerTrack | undefined =>
    clip ? getIndex(clip).byKey.get(key) : undefined;
  const laneSourceFor = (bar: SongBar, key: string, baseTrack: { track_id?: string }): { clip: SequencerPattern; track: SequencerTrack } | null => {
    const ov = overrideSlotFor(bar, baseTrack);
    if (ov) {
      const primary = clipFor(song, ov);
      const declared = laneIn(primary, key);
      if (primary && declared) return { clip: primary, track: declared };
    }
    const clip = clipFor(song, bar.slot);
    const track = laneIn(clip, key);
    return clip && track ? { clip, track } : null;
  };

  const laneKeys: string[] = [];
  const baseTracks: SequencerTrack[] = [];
  const seenKeys = new Set<string>();
  const playable: SongBar[] = [];
  const playableClips: SequencerPattern[] = [];
  const playableLengths: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i]!;
    const clip = clipFor(song, bar.slot);
    if (!clip) continue;
    playable.push(bar);
    playableClips.push(clip);
    playableLengths.push(clipSteps(clip));
    const list = getIndex(clip).list;
    for (let j = 0; j < list.length; j++) {
      const lane = list[j]!;
      if (seenKeys.has(lane.key)) continue;
      seenKeys.add(lane.key);
      laneKeys.push(lane.key);
      baseTracks.push(lane.track);
    }
  }

  const firstCount = firstClip.tracks?.length ?? 0;
  for (let i = 0; i < playable.length; i++) {
    const bar = playable[i]!;
    let missing = false;
    for (let j = 0; j < laneKeys.length; j++) {
      if (!laneSourceFor(bar, laneKeys[j]!, baseTracks[j]!)) {
        missing = true;
        break;
      }
    }
    if (missing) {
      const count = playableClips[i]!.tracks?.length ?? 0;
      problems.push(
        count === firstCount
          ? `clip ${bar.slot} has ${count} tracks, the same count as the song's first clip, but not the same lanes; the bar was padded with silence`
          : `clip ${bar.slot} has ${count} tracks but the song's first clip has ${firstCount}; the bar was padded with silence`
      );
    }
  }

  let totalSteps = 0;
  const boundaries: number[] = [];
  for (let i = 0; i < playable.length; i++) {
    if (playable[i]!.barInSection === 0) boundaries.push(totalSteps);
    totalSteps += playableLengths[i]!;
  }

  const numBars = playable.length;
  const tracks: SequencerTrack[] = new Array(baseTracks.length);
  for (let trackIdx = 0; trackIdx < baseTracks.length; trackIdx++) {
    const baseTrack = baseTracks[trackIdx]!;
    const key = laneKeys[trackIdx]!;
    let filled = false;
    let hasVel = false, hasPitch = false, hasPitches = false, hasGate = false, hasRatchet = false, hasProb = false;
    // Resolve per-bar source once per track
    const barClips = new Array<SequencerPattern>(numBars);
    const barTracks = new Array<SequencerTrack | undefined>(numBars);
    const barLens = new Array<number>(numBars);
    for (let b = 0; b < numBars; b++) {
      const bar = playable[b]!;
      if (!filled && bar.fill && fillTargets(bar.fill, baseTrack)) filled = true;
      const ov = overrideSlotFor(bar, baseTrack);
      const declared = laneIn(clipFor(song, ov ?? bar.slot), key);
      if (declared) {
        if (!hasVel && Array.isArray(declared.velocity)) hasVel = true;
        if (!hasPitch && Array.isArray(declared.pitch)) hasPitch = true;
        if (!hasPitches && Array.isArray(declared.pitches)) hasPitches = true;
        if (!hasGate && Array.isArray(declared.gate)) hasGate = true;
        if (!hasRatchet && Array.isArray(declared.ratchet)) hasRatchet = true;
        if (!hasProb && Array.isArray(declared.probability)) hasProb = true;
      }
      const src = laneSourceFor(bar, key, baseTrack);
      const c = src?.clip ?? playableClips[b]!;
      barClips[b] = c;
      barTracks[b] = src?.track;
      barLens[b] = c === playableClips[b] ? playableLengths[b]! : clipSteps(c);
    }
    if (filled) hasVel = true;

    const steps = new Array<number>(totalSteps);
    const velArr = hasVel ? new Array<unknown>(totalSteps) : undefined;
    const pitchArr = hasPitch ? new Array<unknown>(totalSteps) : undefined;
    const pitchesArr = hasPitches ? new Array<unknown>(totalSteps) : undefined;
    const gateArr = hasGate ? new Array<unknown>(totalSteps) : undefined;
    const ratchetArr = hasRatchet ? new Array<unknown>(totalSteps) : undefined;
    const probArr = hasProb ? new Array<unknown>(totalSteps) : undefined;

    let offset = 0;
    for (let b = 0; b < numBars; b++) {
      const bar = playable[b]!;
      const track = barTracks[b];
      const clipLength = barLens[b]!;
      const muted = !track || bar.mute.includes(track.track_id) || bar.mute.includes(track.name);
      const scale = Number.isFinite(bar.velocityScale) ? bar.velocityScale : 1;
      const fill = track && bar.fill && fillTargets(bar.fill, track) ? bar.fill : undefined;
      const fillSteps = fill ? fill.steps : undefined;
      const transpose = bar.transpose ?? 0;
      const tSteps = track?.steps;
      const tVel = track?.velocity;
      const tPitch = track?.pitch;
      const tPitches = track?.pitches;
      const tGate = track?.gate;
      const tRatchet = track?.ratchet;
      const tProb = track?.probability;

      if (!muted && fillSteps === undefined && scale === 1 && transpose === 0) {
        for (let s = 0; s < clipLength; s++) {
          const outIdx = offset + s;
          steps[outIdx] = tSteps?.[s] ?? 0;
          if (velArr) {
            const v = tVel?.[s];
            velArr[outIdx] = typeof v === "number" ? (v < 1 ? 1 : v > 127 ? 127 : Math.round(v)) : (filled ? 100 : undefined);
          }
          if (pitchArr) pitchArr[outIdx] = tPitch?.[s];
          if (pitchesArr) pitchesArr[outIdx] = tPitches?.[s];
          if (gateArr) gateArr[outIdx] = tGate?.[s];
          if (ratchetArr) ratchetArr[outIdx] = tRatchet?.[s];
          if (probArr) probArr[outIdx] = tProb?.[s];
        }
      } else {
        for (let s = 0; s < clipLength; s++) {
          const outIdx = offset + s;
          const fillHit = fillSteps !== undefined && fillSteps.includes(s);
          steps[outIdx] = muted ? 0 : fillHit ? 1 : (tSteps?.[s] ?? 0);
          if (velArr) {
            const v = tVel?.[s];
            if (!muted) {
              if (fillHit) velArr[outIdx] = Math.max(1, Math.min(127, Math.round(fillVelForStep(fill!, s) * scale)));
              else if (typeof v === "number") velArr[outIdx] = Math.max(1, Math.min(127, Math.round(v * scale)));
              else velArr[outIdx] = filled ? 100 : undefined;
            } else {
              velArr[outIdx] = v;
            }
          }
          if (pitchArr) {
            const p = tPitch?.[s];
            pitchArr[outIdx] = transpose ? shiftPitch(p, transpose) : p;
          }
          if (pitchesArr) {
            const ps = tPitches?.[s];
            pitchesArr[outIdx] = transpose && Array.isArray(ps) ? ps.map((n) => shiftPitch(n, transpose)) : ps;
          }
          if (gateArr) gateArr[outIdx] = tGate?.[s];
          if (ratchetArr) ratchetArr[outIdx] = tRatchet?.[s];
          if (probArr) probArr[outIdx] = tProb?.[s];
        }
      }
      offset += clipLength;
    }

    const flattened: SequencerTrack = { ...baseTrack, steps };
    const rec = flattened as unknown as Record<string, unknown>;
    for (let a = 0; a < OPTIONAL_STEP_ARRAYS.length; a++) delete rec[OPTIONAL_STEP_ARRAYS[a]!];
    if (velArr) rec.velocity = velArr;
    if (pitchArr) rec.pitch = pitchArr;
    if (pitchesArr) rec.pitches = pitchesArr;
    if (gateArr) rec.gate = gateArr;
    if (ratchetArr) rec.ratchet = ratchetArr;
    if (probArr) rec.probability = probArr;
    delete (flattened as { trackLength?: number }).trackLength;
    tracks[trackIdx] = flattened;
  }

  const pattern: SequencerPattern = {
    ...firstClip,
    genre_id: song.genreId || firstClip.genre_id,
    bpm: song.bpm || firstClip.bpm,
    swing: Number.isFinite(song.swing) ? song.swing : firstClip.swing,
    resolution: song.resolution ?? firstClip.resolution,
    totalSteps,
    tracks,
  };
  return {
    pattern: song.tempoTrack?.length ? { ...pattern, tempoTrack: song.tempoTrack } : pattern,
    problems,
    totalBars: playable.length,
    totalSteps,
    boundaries,
  };
}
export function clipSteps(clip: SequencerPattern): number {
  const declared = Number(clip.totalSteps);
  if (Number.isFinite(declared) && declared > 0) return Math.floor(declared);
  let longest = 0;
  const tracks = clip.tracks;
  if (tracks) {
    for (let i = 0; i < tracks.length; i++) {
      const len = tracks[i]!.steps?.length ?? 0;
      if (len > longest) longest = len;
    }
  }
  return longest;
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
export function editorPositionFor(input: ExportPatternInput, absoluteStep: number): SongEditorPosition | null {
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
  if (!input.songMode || !input.sections?.length) return { pattern: input.current, isSong: false, problems: [] };
  const flattened = flattenSong(sessionSong(input));
  return { pattern: flattened.pattern, isSong: true, problems: flattened.problems };
}
