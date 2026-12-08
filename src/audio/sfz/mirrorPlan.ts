import type { SfzRegion } from "./parse";
export interface PlannedFile { path: string; regions: number; }
export function resolveSamplePath(programPath: string, samplePath: string): string {
  if (samplePath.startsWith("/") || /^[a-zA-Z]+:/.test(samplePath)) return samplePath;
  const normalised = samplePath.replace(/\\/g, "/");
  const directory = programPath.includes("/") ? programPath.slice(0, programPath.lastIndexOf("/")) : "";
  const parts = `${directory}/${normalised}`.split("/");
  const out: string[] = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out.join("/");
}
export function samplePathsFor(regions: readonly SfzRegion[], programPath: string): PlannedFile[] {
  const counts = new Map<string, number>();
  for (const region of regions) {
    if (!region.sample || region.unresolved.length > 0) continue;
    const path = resolveSamplePath(programPath, region.sample);
    counts.set(path, (counts.get(path) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([path, count]) => ({ path, regions: count }))
    .sort((a, b) => a.path.localeCompare(b.path));
}
