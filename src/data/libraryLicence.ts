export interface LibraryLicence { id: string; licence: string; attribution?: string; sourceUrl?: string; }
export interface LicenceCheck { ok: boolean; problems: string[]; }
const LICENCES = ["CC0-1.0", "CC-BY-4.0", "CC-BY-SA-4.0", "CC-BY-3.0", "CC-BY-SA-3.0", "CC-BY-NC-4.0", "CC-BY-NC-SA-4.0", "CC-BY-NC-SA-3.0", "CC Sampling Plus 1.0", "Unlicense", "public-domain", "unknown-mirrored"] as const;
const LICENCE_SYNONYMS: Record<string, string> = { CC0: "CC0-1.0", "CC-BY": "CC-BY-4.0", "CC-BY-SA": "CC-BY-SA-4.0", "CC-BY-3": "CC-BY-3.0", "CC-BY-SA-3": "CC-BY-SA-3.0", "CC-BY-NC": "CC-BY-NC-4.0", "CC-BY-NC-SA": "CC-BY-NC-SA-4.0", "CC-BY-NC-SA-3": "CC-BY-NC-SA-3.0", "CC-Sampling-Plus": "CC Sampling Plus 1.0" };
export function canonicalLicence(licence: string): string {
  return LICENCE_SYNONYMS[licence] ?? licence;
}
export function requiresAttribution(licence: string): boolean {
  return licence.startsWith("CC-BY") || licence === "CC Sampling Plus 1.0" || licence === "unknown-mirrored";
}
export function checkLibraryLicence(entry: LibraryLicence): LicenceCheck {
  const problems: string[] = [];
  const licence = canonicalLicence(entry.licence);
  if (!(LICENCES as readonly string[]).includes(licence)) {
    problems.push(`${entry.id}: unknown licence "${entry.licence}" — it must be one we know how to satisfy before its bytes are mirrored`);
  }
  if (requiresAttribution(licence) && !entry.attribution?.trim()) {
    problems.push(`${entry.id}: ${licence} requires attribution, and this entry carries none`);
  }
  if (!entry.sourceUrl?.trim()) {
    problems.push(`${entry.id}: no source URL, so the licence claim cannot be checked against where the bytes came from`);
  }
  return { ok: problems.length === 0, problems };
}
export function checkManifestLicences(entries: readonly LibraryLicence[]): LicenceCheck {
  const problems = entries.flatMap((entry) => checkLibraryLicence(entry).problems);
  return { ok: problems.length === 0, problems };
}
