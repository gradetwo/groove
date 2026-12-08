import type { SampleAsset } from "./sampleCatalogue";
export type SampleLicence = "CC0" | "CC-BY" | "CC-BY-SA" | "CC-BY-NC-SA" | "CC-Sampling-Plus" | "Unlicense" | "public-domain" | "unknown-mirrored" | "unknown";
export interface SampleManifestFile { path: string; sha256?: string; bytes?: number; }
function withProgramIds(entryId: string, instruments: readonly ManifestInstrument[]): { sfz: string; name: string; assetId: string }[] {
  const slug = (text: string) => text.replace(/\.sfz$/i, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const short = instruments.map((program) => slug(program.sfz.split("/").pop() ?? program.sfz));
  const duplicated = new Set(short.filter((name, index) => short.indexOf(name) !== index));
  return instruments.map((program, index) => ({
    sfz: program.sfz,
    name: program.name,
    assetId: `${entryId}:${duplicated.has(short[index]!) ? slug(program.sfz) : short[index]}`,
  }));
}
export interface ManifestInstrument { sfz: string; name: string; }
export interface SampleManifestEntry {
  id: string;
  name: string;
  licence: SampleLicence;
  attribution?: string;
  sourceUrl?: string;
  mirroredAt?: string;
  durationSource?: "stated" | "measured";
  prefix?: string;
  sourcePrefix?: string;
  sfz?: string;
  category?: string;
  categoryByPath?: Record<string, string>;
  subcategoryFrom?: "path" | "filename";
  instruments?: ManifestInstrument[];
  files: SampleManifestFile[];
  needs?: string[];
  durationSeconds?: number;
  excludedReason?: string;
  repo?: string;
  pin?: string;
}
export interface SampleManifest { version: 1; entries: SampleManifestEntry[]; }
export const LICENCES: readonly SampleLicence[] = ["CC0", "CC-BY", "CC-BY-SA", "CC-BY-NC-SA", "CC-Sampling-Plus", "Unlicense", "public-domain", "unknown-mirrored", "unknown"];
const REQUIRES_ATTRIBUTION: readonly SampleLicence[] = ["CC-BY", "CC-BY-SA", "CC-BY-NC-SA", "CC-Sampling-Plus", "unknown-mirrored"];
export interface ManifestResult { ok: boolean; manifest?: SampleManifest; errors: string[]; }
export function parseManifest(text: string): ManifestResult {
  const errors: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return { ok: false, errors: [`manifest is not valid JSON: ${(error as Error).message}`] };
  }
  const value = raw as { version?: unknown; entries?: unknown };
  if (value.version !== 1) errors.push(`manifest version must be 1 (got ${JSON.stringify(value.version)})`);
  if (!Array.isArray(value.entries)) return { ok: false, errors: [...errors, "manifest has no entries array"] };
  const seen = new Set<string>();
  const entries: SampleManifestEntry[] = [];
  value.entries.forEach((candidate, index) => {
    const entry = candidate as Partial<SampleManifestEntry>;
    const where = `entries[${index}]${entry?.id ? ` (${entry.id})` : ""}`;
    if (typeof entry?.id !== "string" || entry.id.trim() === "") {
      errors.push(`${where}: id is required`);
      return;
    }
    if (seen.has(entry.id)) {
      errors.push(`${where}: duplicate id "${entry.id}" — a manifest that names one instrument twice cannot be resolved deterministically`);
      return;
    }
    seen.add(entry.id);
    if (typeof entry.name !== "string" || entry.name.trim() === "") errors.push(`${where}: name is required`);
    const licence = entry.licence as SampleLicence | undefined;
    if (!licence || !LICENCES.includes(licence)) {
      errors.push(`${where}: licence must be one of ${LICENCES.join(", ")} (got ${JSON.stringify(entry.licence)})`);
    } else if (REQUIRES_ATTRIBUTION.includes(licence) && (typeof entry.attribution !== "string" || entry.attribution.trim() === "")) {
      errors.push(`${where}: licence ${licence} requires attribution, and none is given`);
    }
    if (!Array.isArray(entry.files)) {
      errors.push(`${where}: files must be an array`);
    } else {
      entry.files.forEach((file, fileIndex) => {
        const spot = `${where}.files[${fileIndex}]`;
        const candidate = file as Partial<SampleManifestFile>;
        if (typeof candidate?.path !== "string" || candidate.path.trim() === "") {
          errors.push(`${spot}: path is required`);
          return;
        }
        if (candidate.bytes !== undefined && (!Number.isFinite(candidate.bytes) || candidate.bytes < 0)) {
          errors.push(`${spot} (${candidate.path}): bytes must be a number of zero or more (got ${JSON.stringify(candidate.bytes)})`);
        }
        if (candidate.sha256 !== undefined && !/^[0-9a-f]{64}$/.test(candidate.sha256)) {
          errors.push(`${spot} (${candidate.path}): sha256 must be 64 lower-case hex characters`);
        }
      });
    }
    if (entry.durationSeconds !== undefined && (!Number.isFinite(entry.durationSeconds) || entry.durationSeconds <= 0)) {
      errors.push(`${where}: durationSeconds must be a positive number when present (got ${JSON.stringify(entry.durationSeconds)})`);
    }
    entries.push({
      id: entry.id,
      name: entry.name ?? "",
      licence: (licence ?? "unknown") as SampleLicence,
      attribution: entry.attribution,
      prefix: entry.prefix,
      sourcePrefix: typeof entry.sourcePrefix === "string" ? entry.sourcePrefix : undefined,
      sourceUrl: typeof entry.sourceUrl === "string" ? entry.sourceUrl : undefined,
      mirroredAt: typeof entry.mirroredAt === "string" ? entry.mirroredAt : undefined,
      durationSource:
        entry.durationSource === "stated" || entry.durationSource === "measured" ? entry.durationSource : undefined,
      sfz: entry.sfz,
      category: typeof entry.category === "string" ? entry.category : undefined,
      subcategoryFrom: entry.subcategoryFrom === "path" || entry.subcategoryFrom === "filename" ? entry.subcategoryFrom : undefined,
      categoryByPath:
        entry.categoryByPath && typeof entry.categoryByPath === "object"
          ? (Object.fromEntries(
              Object.entries(entry.categoryByPath as Record<string, unknown>).filter(([, value]) => typeof value === "string")
            ) as Record<string, string>)
          : undefined,
      instruments: Array.isArray(entry.instruments)
        ? (entry.instruments as { sfz?: unknown; name?: unknown }[])
            .filter((program) => typeof program.sfz === "string")
            .map((program) => ({ sfz: String(program.sfz), name: typeof program.name === "string" ? program.name : String(program.sfz) }))
        : undefined,
      repo: typeof entry.repo === "string" ? entry.repo : undefined,
      pin: typeof entry.pin === "string" ? entry.pin : undefined,
      files: Array.isArray(entry.files) ? (entry.files as SampleManifestFile[]) : [],
      needs: entry.needs,
      excludedReason: entry.excludedReason,
      durationSeconds: typeof entry.durationSeconds === "number" ? entry.durationSeconds : undefined,
    });
  });
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, errors: [], manifest: { version: 1, entries } };
}
export function shippableEntries(manifest: SampleManifest): SampleManifestEntry[] {
  return manifest.entries.filter((entry) => !entry.excludedReason);
}
export function sourceRelativePath(path: string, sourcePrefix: string | undefined): string {
  if (sourcePrefix === undefined || sourcePrefix === "") return path;
  const layer = sourcePrefix.replace(/^\/+/, "").replace(/\/+$/, "");
  if (layer === "") return path;
  return path.startsWith(`${layer}/`) ? path.slice(layer.length + 1) : path;
}
export function sourceSfzUrl(manifest: SampleManifest, entryId: string, sfz?: string): string | undefined {
  const entry = manifest.entries.find((candidate) => candidate.id === entryId);
  const program = sfz ?? entry?.sfz;
  if (!program || !entry?.repo || !entry.pin) return undefined;
  return `https://raw.githubusercontent.com/${entry.repo}/${entry.pin}/${sourceRelativePath(program, entry.sourcePrefix)}`;
}
export function mirrorSfzUrl(manifest: SampleManifest, entryId: string, root: string, sfz?: string): string | undefined {
  const entry = manifest.entries.find((candidate) => candidate.id === entryId);
  const program = sfz ?? entry?.sfz;
  if (!program) return undefined;
  const prefix = entry?.prefix ? `${entry.prefix.replace(/\/$/, "")}/` : "";
  return `${root.replace(/\/$/, "")}/${prefix}${program}`;
}
export function sampleAssetsFromManifest(manifest: SampleManifest, root: string): { assets: SampleAsset[]; problems: string[] } {
  const assets: SampleAsset[] = [];
  const problems: string[] = [];
  for (const entry of manifest.entries) {
    if (entry.excludedReason) continue;
    if (typeof entry.durationSeconds !== "number" || !(entry.durationSeconds > 0)) {
      problems.push(`"${entry.id}" is not in the catalogue: the manifest gives no durationSeconds, and a duration nobody measured is not a duration`);
      continue;
    }
    const subcategoryFor = (sfz: string | undefined): string | undefined => {
      if (!sfz || !entry.subcategoryFrom) return undefined;
      if (entry.subcategoryFrom === "path") {
        const segments = sfz.split("/");
        return segments.length >= 3 ? segments[1] : undefined;
      }
      const file = (sfz.split("/").pop() ?? "").replace(/\.sfz$/i, "");
      const word = file.replace(/^\d+[\s_-]*/, "").split(/[\s_-]+/)[0] ?? "";
      return word === "" ? undefined : word;
    };
    const subcategories = entry.instruments?.length ? entry.instruments.map((program) => subcategoryFor(program.sfz)) : [];
    const dividesTheEntry = new Set(subcategories.filter((value) => value !== undefined)).size > 1;
    const categoryFor = (sfz: string | undefined): string | undefined => {
      if (!sfz) return entry.category;
      const family = sfz.split("/")[0] ?? "";
      return entry.categoryByPath?.[family] ?? entry.category;
    };
    const programs: { sfz?: string; name: string; assetId: string }[] = entry.instruments?.length
      ? withProgramIds(entry.id, entry.instruments)
      : [{ sfz: entry.sfz, name: entry.name, assetId: entry.id }];
    for (const program of programs) {
      const asset: SampleAsset = { assetId: program.assetId, name: program.name, kind: "one-shot", seconds: entry.durationSeconds, ...(categoryFor(program.sfz) ? { category: categoryFor(program.sfz)! } : {}), ...(dividesTheEntry && subcategoryFor(program.sfz) ? { subcategory: subcategoryFor(program.sfz)! } : {}) };
      if (program.sfz) {
        const source = sourceSfzUrl(manifest, entry.id, program.sfz);
        const mirror = mirrorSfzUrl(manifest, entry.id, root, program.sfz);
        const url = source ?? mirror;
        if (!url) {
          problems.push(`"${entry.id}" declares the instrument ${program.sfz} but neither a pinned source nor a mirror URL could be resolved`);
          continue;
        }
        asset.sfz = { ...(mirror && mirror !== url ? { url, fallbackUrl: mirror } : { url }), path: program.sfz };
      }
      assets.push(asset);
    }
  }
  return { assets, problems };
}
