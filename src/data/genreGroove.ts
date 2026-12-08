import { GenreCategory, SequencerPattern, SequencerTrack } from "../types/genre";
import { resolveMixTrackId } from "./genreMix";
export interface GrooveTexture { snareGhostRatio: number; maxSnareGhostsPerBar: number; hatOffbeat: number; }
export const TEXTURE_BY_CATEGORY: Record<GenreCategory, GrooveTexture> = { Electronic: { snareGhostRatio: 0.5, maxSnareGhostsPerBar: 2, hatOffbeat: 0.72 }, "Hip Hop": { snareGhostRatio: 0.48, maxSnareGhostsPerBar: 4, hatOffbeat: 0.7 }, "Jazz/Blues": { snareGhostRatio: 0.45, maxSnareGhostsPerBar: 4, hatOffbeat: 0.68 }, "Latin/World": { snareGhostRatio: 0.5, maxSnareGhostsPerBar: 3, hatOffbeat: 0.7 }, "Pop/R&B": { snareGhostRatio: 0.52, maxSnareGhostsPerBar: 2, hatOffbeat: 0.74 }, "Rock/Metal": { snareGhostRatio: 0.55, maxSnareGhostsPerBar: 2, hatOffbeat: 0.75 } };
export const TEXTURE_EXCEPTIONS: Record<string, Partial<GrooveTexture>> = { chiptune: { snareGhostRatio: 0, maxSnareGhostsPerBar: 0 }, footwork: { maxSnareGhostsPerBar: 0 }, "brooklyn-drill": { maxSnareGhostsPerBar: 0 }, "drift-phonk": { snareGhostRatio: 0, maxSnareGhostsPerBar: 0 }, "hardcore-gabber": { maxSnareGhostsPerBar: 0 }, "uk-drill": { maxSnareGhostsPerBar: 0 }, "chicago-drill": { maxSnareGhostsPerBar: 0 }, "jersey-drill": { maxSnareGhostsPerBar: 0 } };
export function getGrooveTexture(category: GenreCategory | undefined, genreId?: string | null): GrooveTexture {
  const base = TEXTURE_BY_CATEGORY[category ?? "Electronic"] ?? TEXTURE_BY_CATEGORY.Electronic;
  const exception = genreId ? TEXTURE_EXCEPTIONS[genreId] : undefined;
  return exception ? { ...base, ...exception } : base;
}
export function stepsPerBarFor(resolution: SequencerPattern["resolution"]): number {
  if (resolution === "1/8") return 8;
  if (resolution === "1/32") return 32;
  return 16;
}
export function applyGrooveTexture(
  pattern: SequencerPattern,
  genreId: string | undefined | null,
  category: GenreCategory | undefined
): SequencerPattern {
  if (!genreId) return pattern;
  const setting = getGrooveTexture(category, genreId);
  if (setting.snareGhostRatio <= 0 && setting.maxSnareGhostsPerBar <= 0 && setting.hatOffbeat >= 1) return pattern;
  const perBar = stepsPerBarFor(pattern.resolution);
  let changed = false;
  const tracks = (pattern.tracks ?? []).map((track) => {
    const role = resolveMixTrackId(track);
    if (role === "hihat") {
      const accented = accentHats(track, setting, perBar);
      changed = changed || accented !== track;
      return accented;
    }
    if (role === "snare") {
      const ghosted = ghostSnare(track, setting, perBar);
      changed = changed || ghosted !== track;
      return ghosted;
    }
    return track;
  });
  return changed ? { ...pattern, tracks } : pattern;
}
function accentHats(track: SequencerTrack, setting: GrooveTexture, perBar: number): SequencerTrack {
  const steps = track.steps ?? [];
  if (!track.velocity) return track;
  const velocity = [...track.velocity];
  const onsets: number[] = [];
  for (let step = 0; step < steps.length; step += 1) if (steps[step] > 0) onsets.push(step);
  if (onsets.length < 2) return track;
  const cell = Math.max(1, Math.round(perBar / 4));
  const buckets = new Map<number, number[]>();
  for (const step of onsets) {
    const phase = step % cell;
    const list = buckets.get(phase) ?? [];
    list.push(velocity[step] ?? 100);
    buckets.set(phase, list);
  }
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  let targets: number[];
  if (buckets.size >= 2) {
    const ranked = [...buckets.entries()].sort((a, b) => mean(a[1]) - mean(b[1]));
    const weakest = ranked[0][0];
    targets = onsets.filter((step) => step % cell === weakest);
  } else {
    targets = onsets.filter((_, index) => index % 2 === 1);
  }
  let touched = false;
  for (const step of targets) {
    const current = velocity[step] ?? 100;
    const next = clampVelocity(current * setting.hatOffbeat);
    if (next !== current) {
      velocity[step] = next;
      touched = true;
    }
  }
  return touched ? { ...track, velocity } : track;
}
function ghostSnare(track: SequencerTrack, setting: GrooveTexture, perBar: number): SequencerTrack {
  if (setting.maxSnareGhostsPerBar <= 0 || setting.snareGhostRatio <= 0) return track;
  const steps = [...(track.steps ?? [])];
  const velocity = track.velocity ? [...track.velocity] : new Array(steps.length).fill(100);
  const bars = Math.max(1, Math.ceil(steps.length / perBar));
  let added = 0;
  for (let bar = 0; bar < bars; bar += 1) {
    const from = bar * perBar;
    const to = Math.min(steps.length, from + perBar);
    const candidates: Array<{ at: number; velocity: number }> = [];
    for (let step = from + 1; step < to; step += 1) {
      if (steps[step] <= 0 || steps[step - 1] !== 0) continue;
      candidates.push({ at: step - 1, velocity: velocity[step] ?? 100 });
    }
    candidates.sort((a, b) => b.velocity - a.velocity || a.at - b.at);
    for (const candidate of candidates.slice(0, setting.maxSnareGhostsPerBar)) {
      steps[candidate.at] = 1;
      velocity[candidate.at] = clampVelocity(candidate.velocity * setting.snareGhostRatio);
      added += 1;
    }
  }
  return added ? { ...track, steps, velocity } : track;
}
function clampVelocity(value: number): number {
  if (!Number.isFinite(value)) return 100;
  return Math.max(1, Math.min(127, Math.round(value)));
}
