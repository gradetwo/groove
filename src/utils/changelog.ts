export interface ChangelogHighlight { zh: string; en: string; }
export const CHANGELOG_CATEGORIES = ["feature", "audio", "fix", "refactor", "docs"] as const;
export type ChangelogCategory = (typeof CHANGELOG_CATEGORIES)[number];
export interface ChangelogEntry {
  version: string;
  date: string;
  category: ChangelogCategory;
  title: { zh: string; en: string; };
  highlights: ChangelogHighlight[];
}
export interface VersionInfo { version: string; releaseDate: string; changelog: ChangelogEntry[]; latest?: ChangelogEntry; changelogCount?: number; }
export interface ChangelogArchive { version: string; changelog: ChangelogEntry[]; }
export function compareVersionsDesc(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pb[i] || 0) - (pa[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
export function isNewerVersion(remote: string, current: string): boolean {
  return compareVersionsDesc(remote, current) < 0;
}
export function normalizeChangelogCategory(value: unknown): ChangelogCategory {
  return (CHANGELOG_CATEGORIES as readonly string[]).includes(value as string) ? (value as ChangelogCategory) : "fix";
}
export function mergeChangelog(
  archive: readonly ChangelogEntry[] | null | undefined,
  latest: ChangelogEntry | null | undefined
): ChangelogEntry[] {
  const byVersion = new Map<string, ChangelogEntry>();
  const accept = (entry: ChangelogEntry | null | undefined) => {
    if (!entry || typeof entry.version !== "string") return;
    byVersion.set(entry.version, { ...entry, category: normalizeChangelogCategory(entry.category) });
  };
  accept(latest);
  for (const entry of archive || []) accept(entry);
  return [...byVersion.values()].sort((a, b) => compareVersionsDesc(a.version, b.version));
}
export function changelogArchiveUrl(version: string): string {
  return `/changelog.json?v=${encodeURIComponent(version)}`;
}
