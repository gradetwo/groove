import { keyRuns, type SampledKeyCoverage } from "../../features/sampledCoverage/sampledKeyCoverage";
import type { SampledCoverageStatus } from "../../hooks/useSampledCoverage";
const DASH = "–";
export function formatKeyRuns(keys: readonly number[], isZh: boolean): string {
  return keyRuns(keys)
    .map(([first, last]) => (first === last ? `${first}` : `${first}${DASH}${last}`))
    .join(isZh ? "、" : ", ");
}
export function coverageRangeText(coverage: SampledKeyCoverage, isZh: boolean): string {
  const span = `${coverage.first}${DASH}${coverage.last}`;
  if (coverage.holes.length === 0) return isZh ? `可发 ${span}` : `plays ${span}`;
  return isZh
    ? `可发 ${span}（缺 ${formatKeyRuns(coverage.holes, isZh)}）`
    : `plays ${span} (missing ${formatKeyRuns(coverage.holes, isZh)})`;
}
export function describeCoverage(
  status: SampledCoverageStatus,
  coverage: SampledKeyCoverage | null | undefined,
  isZh: boolean
): string {
  if (status === "ready") {
    if (coverage === null) return isZh ? "这段录音一个键都发不出" : "this recording sounds no key";
    if (coverage === undefined) return isZh ? "尚未加载" : "not loaded yet";
    return coverageRangeText(coverage, isZh);
  }
  if (status === "failed") return isZh ? "音域读取失败" : "range unavailable";
  return isZh ? "尚未加载" : "not loaded yet";
}
export function outsideRangeText(
  outsideCount: number,
  coverage: SampledKeyCoverage | null | undefined,
  isZh: boolean
): string {
  const range = coverage ? coverageRangeText(coverage, isZh) : isZh ? "音域未知" : "range unknown";
  return isZh
    ? `这条轨有 ${outsideCount} 个音超出该录音的音域：${range}`
    : `${outsideCount} note${outsideCount === 1 ? "" : "s"} on this track fall outside the recording's range: ${range}`;
}
export function writtenRangeText(
  first: number,
  last: number,
  noteCount: number,
  distinctCount: number,
  isZh: boolean
): string {
  const span = `${first}${DASH}${last}`;
  return isZh
    ? `本轨写出 ${span}（${distinctCount} 个音高，共 ${noteCount} 个音）`
    : `this track writes ${span} (${distinctCount} pitch${distinctCount === 1 ? "" : "es"}, ${noteCount} note${noteCount === 1 ? "" : "s"})`;
}
