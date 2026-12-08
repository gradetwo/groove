export interface FreshLoudness { genreId: string; arrangedLufs: number; }
export interface LoudnessBaselineRow { arrangedLufs?: number; withinGenreSpreadDb?: number; }
export type LoudnessBaseline = Record<string, LoudnessBaselineRow | undefined>;
export interface LoudnessDrift { genreId: string; expected: number; actual: number; delta: number; }
export function sampleGenreIds(ids: readonly string[], count: number): string[] {
  if (count <= 0 || ids.length === 0) return [];
  if (count >= ids.length) return [...ids];
  const step = ids.length / count;
  const picked: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const id = ids[Math.floor(i * step)];
    let candidate = id;
    let probe = Math.floor(i * step);
    while (picked.includes(candidate) && probe < ids.length - 1) {
      probe += 1;
      candidate = ids[probe];
    }
    if (!picked.includes(candidate)) picked.push(candidate);
  }
  return picked;
}
export function loudnessDrift(
  measured: readonly FreshLoudness[],
  baseline: LoudnessBaseline,
  toleranceDb: number | ((genreId: string, entry: LoudnessBaselineRow | undefined) => number)
): LoudnessDrift[] {
  const drift: LoudnessDrift[] = [];
  for (const row of measured) {
    const expected = baseline[row.genreId]?.arrangedLufs;
    if (typeof expected !== "number" || !Number.isFinite(expected)) {
      drift.push({ genreId: row.genreId, expected: Number.NaN, actual: row.arrangedLufs, delta: Number.NaN });
      continue;
    }
    const delta = row.arrangedLufs - expected;
    const tolerance =
      typeof toleranceDb === "function" ? toleranceDb(row.genreId, baseline[row.genreId]) : toleranceDb;
    if (!Number.isFinite(delta) || Math.abs(delta) > tolerance) {
      drift.push({ genreId: row.genreId, expected, actual: row.arrangedLufs, delta });
    }
  }
  return drift.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}
export const LOUDNESS_FRESHNESS_TOLERANCE_DB = 0.35;
export function freshnessToleranceFor(
  genreId: string,
  entry: LoudnessBaselineRow | undefined
): number {
  const noise = Number(entry?.withinGenreSpreadDb);
  if (!Number.isFinite(noise) || noise <= 0) return LOUDNESS_FRESHNESS_TOLERANCE_DB;
  return Math.max(LOUDNESS_FRESHNESS_TOLERANCE_DB, noise * 2);
}
