export type HealthWarningCode = "empty-lane" | "chord-monotony" | "melody-poverty" | "rhythm-sameness" | "range-violation";
export interface HealthWarning { code: HealthWarningCode; trackId: string; detail: string; }
export interface HealthNote { pitch?: number; startBeats: number; }
export interface HealthLane { trackId: string; kind: string; notes: readonly HealthNote[]; range?: readonly [number, number]; }
export interface HealthReport {
  warnings: HealthWarning[];
  stats: { lanes: number; emptyLanes: number; distinctChords: number; distinctPitches: number; distinctBarPatterns: number; };
}
const MIN_BARS_FOR_PATTERN_JUDGEMENT = 4;
export function patternHealth(lanes: readonly HealthLane[], bars: number): HealthReport {
  const warnings: HealthWarning[] = [];
  const melodic = lanes.filter((lane) => lane.kind !== "drumkit" && lane.kind !== "folder" && lane.kind !== "fx");
  const sounding = lanes.filter((lane) => lane.kind !== "folder" && lane.kind !== "fx");
  for (const lane of sounding) {
    if (lane.notes.length === 0) {
      warnings.push({
        code: "empty-lane",
        trackId: lane.trackId,
        detail: `${lane.trackId} (${lane.kind}) has no notes at all, so this lane is silent in the clip`,
      });
    }
  }
  const chordSets = new Set<string>();
  {
    const byOnset = new Map<number, Map<number, number>>();
    for (const [laneIndex, lane] of melodic.entries()) {
      for (const note of lane.notes) {
        let members = byOnset.get(note.startBeats);
        if (!members) {
          members = new Map();
          byOnset.set(note.startBeats, members);
        }
        if (!members.has(laneIndex)) members.set(laneIndex, note.pitch ?? -1);
      }
    }
    for (const [at, members] of byOnset) {
      chordSets.add(`${at}:${[...members.values()].sort((a, b) => a - b).join(",")}`);
    }
  }
  const chordCount = new Set([...chordSets].map((entry) => entry.split(":")[1])).size;
  if (bars >= MIN_BARS_FOR_PATTERN_JUDGEMENT && melodic.some((lane) => lane.notes.length > 0) && chordCount <= 1) {
    warnings.push({
      code: "chord-monotony",
      trackId: melodic[0]?.trackId ?? "?",
      detail: `one distinct chord over ${bars} bars — the progression never moves`,
    });
  }
  const pitches = new Set(melodic.flatMap((lane) => lane.notes.map((note) => note.pitch ?? -1)).filter((pitch) => pitch >= 0));
  const melodicNotes = melodic.reduce((total, lane) => total + lane.notes.length, 0);
  if (melodicNotes >= 8 && pitches.size <= 2) {
    warnings.push({
      code: "melody-poverty",
      trackId: melodic.find((lane) => lane.notes.length > 0)?.trackId ?? "?",
      detail: `${melodicNotes} melodic notes use only ${pitches.size} distinct pitch(es)`,
    });
  }
  const barPatterns = new Set<string>();
  for (const lane of sounding) {
    for (const note of lane.notes) {
      const bar = Math.floor(note.startBeats / 4);
      barPatterns.add(`${lane.trackId}@${bar}`);
    }
  }
  const perBar = new Map<number, Set<string>>();
  for (const lane of sounding) {
    for (const note of lane.notes) {
      const bar = Math.floor(note.startBeats / 4);
      const set = perBar.get(bar) ?? new Set<string>();
      set.add(`${lane.trackId}@${(note.startBeats % 4).toFixed(3)}`);
      perBar.set(bar, set);
    }
  }
  const patternsPerBar = new Set([...perBar.values()].map((set) => [...set].sort().join("|")));
  const onsets = new Set([...perBar.values()].flatMap((set) => [...set]));
  if (bars >= MIN_BARS_FOR_PATTERN_JUDGEMENT && onsets.size > 0 && patternsPerBar.size <= 1) {
    warnings.push({
      code: "rhythm-sameness",
      trackId: "all",
      detail: `every bar carries the same onsets over ${bars} bars`,
    });
  }
  for (const lane of lanes) {
    if (!lane.range) continue;
    const [low, high] = lane.range;
    const outside = lane.notes.filter((note) => note.pitch !== undefined && (note.pitch < low || note.pitch > high));
    if (outside.length > 0) {
      warnings.push({
        code: "range-violation",
        trackId: lane.trackId,
        detail: `${outside.length} note(s) outside the instrument's measured compass ${low}–${high}`,
      });
    }
  }
  return {
    warnings,
    stats: {
      lanes: lanes.length,
      emptyLanes: sounding.filter((lane) => lane.notes.length === 0).length,
      distinctChords: chordCount,
      distinctPitches: pitches.size,
      distinctBarPatterns: patternsPerBar.size,
    },
  };
}
