import type { ManifestInstrument, SampleLicence, SampleManifest, SampleManifestEntry } from "./sampleManifest";
export interface UserSoundLibrary {
  id: string;
  name: string;
  licence: SampleLicence;
  attribution?: string;
  sfz?: string;
  instruments?: ManifestInstrument[];
  repo?: string;
  pin?: string;
  root?: string;
  prefix?: string;
  sourceUrl?: string;
  durationSeconds?: number;
  durationSource?: "stated" | "measured";
}
export interface UserSoundLibraryParse { libraries: UserSoundLibrary[]; problems: string[]; }
const LICENCES: readonly SampleLicence[] = ["CC0", "CC-BY", "CC-BY-SA", "CC-Sampling-Plus", "unknown"];
const asText = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
export function parseUserLibraries(value: unknown): UserSoundLibraryParse {
  const libraries: UserSoundLibrary[] = [];
  const problems: string[] = [];
  let raw: unknown = value;
  if (typeof value === "string") {
    if (value.trim() === "") return { libraries: [], problems: [] };
    try {
      raw = JSON.parse(value);
    } catch (error) {
      return { libraries: [], problems: [`stored libraries: not valid JSON (${(error as Error).message})`] };
    }
  }
  const list = Array.isArray(raw) ? raw : [];
  if (!Array.isArray(raw) && raw !== undefined && raw !== null) {
    return { libraries: [], problems: ["stored libraries: expected a list"] };
  }
  const seen = new Set<string>();
  list.forEach((item, index) => {
    const at = `library ${index + 1}`;
    if (typeof item !== "object" || item === null) {
      problems.push(`${at}: expected an object`);
      return;
    }
    const row = item as Record<string, unknown>;
    const id = asText(row.id);
    const name = asText(row.name);
    const licence = asText(row.licence) as SampleLicence | undefined;
    if (!id) {
      problems.push(`${at}: needs an id`);
      return;
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) {
      problems.push(`${at} (${id}): an id may hold letters, digits, dot, dash and underscore`);
      return;
    }
    if (seen.has(id)) {
      problems.push(`${at} (${id}): two libraries share this id`);
      return;
    }
    if (!name) {
      problems.push(`${at} (${id}): needs a name`);
      return;
    }
    if (licence === undefined || !LICENCES.includes(licence)) {
      problems.push(`${at} (${id}): licence must be one of ${LICENCES.join(", ")} — say "unknown" rather than leaving it out`);
      return;
    }
    const instruments = Array.isArray(row.instruments)
      ? (row.instruments as ManifestInstrument[]).filter(
          (program) => typeof program === "object" && program !== null && asText((program as { sfz?: unknown }).sfz) !== undefined
        )
      : undefined;
    const sfz = asText(row.sfz);
    if (!sfz && (instruments === undefined || instruments.length === 0)) {
      problems.push(`${at} (${id}): needs an sfz path, or one or more instruments each with an sfz`);
      return;
    }
    if (row.durationSeconds !== undefined && (typeof row.durationSeconds !== "number" || !(row.durationSeconds > 0))) {
      problems.push(`${at} (${id}): durationSeconds must be a positive number when it is given`);
      return;
    }
    const durationSource = row.durationSource;
    if (durationSource !== undefined && durationSource !== "stated" && durationSource !== "measured") {
      problems.push(`${at} (${id}): durationSource must be "stated" or "measured" when it is given`);
      return;
    }
    if (row.durationSeconds === undefined && durationSource !== undefined) {
      problems.push(`${at} (${id}): durationSource says where durationSeconds came from, so it means nothing without one`);
      return;
    }
    seen.add(id);
    libraries.push({
      id,
      name,
      licence,
      ...(asText(row.attribution) === undefined ? {} : { attribution: asText(row.attribution) }),
      ...(sfz === undefined ? {} : { sfz }),
      ...(instruments === undefined || instruments.length === 0 ? {} : { instruments }),
      ...(asText(row.repo) === undefined ? {} : { repo: asText(row.repo) }),
      ...(asText(row.pin) === undefined ? {} : { pin: asText(row.pin) }),
      ...(asText(row.root) === undefined ? {} : { root: asText(row.root) }),
      ...(asText(row.prefix) === undefined ? {} : { prefix: asText(row.prefix) }),
      ...(asText(row.sourceUrl) === undefined ? {} : { sourceUrl: asText(row.sourceUrl) }),
      ...(typeof row.durationSeconds === "number" ? { durationSeconds: row.durationSeconds } : {}),
      ...(typeof row.durationSeconds === "number"
        ? { durationSource: durationSource === "measured" ? ("measured" as const) : ("stated" as const) }
        : {}),
    });
  });
  return { libraries, problems };
}
function manifestEntryFromLibrary(library: UserSoundLibrary): SampleManifestEntry {
  const instruments: ManifestInstrument[] =
    library.instruments && library.instruments.length > 0
      ? library.instruments
      : [{ sfz: library.sfz! } as ManifestInstrument];
  const measured = typeof library.durationSeconds === "number" && library.durationSeconds > 0;
  return { id: library.id, name: library.name, licence: library.licence, ...(library.attribution === undefined ? {} : { attribution: library.attribution }), ...(library.prefix === undefined ? {} : { prefix: library.prefix }), ...(library.sfz === undefined ? {} : { sfz: library.sfz }), instruments, ...(measured ? { durationSeconds: library.durationSeconds } : {}), ...(measured ? { durationSource: library.durationSource ?? ("stated" as const) } : {}), ...(measured ? {} : { excludedReason: "no duration has been measured for this library — state durationSeconds, or load it once so the app can measure it; a duration nobody measured is not a duration" }), files: [] };
}
export interface UserSoundLibraryMerge { manifest: SampleManifest; problems: string[]; added: string[]; }
export function mergeUserLibraries(
  manifest: SampleManifest,
  libraries: readonly UserSoundLibrary[]
): UserSoundLibraryMerge {
  const problems: string[] = [];
  const added: string[] = [];
  const taken = new Set(manifest.entries.map((entry) => entry.id));
  const entries = [...manifest.entries];
  for (const library of libraries) {
    if (taken.has(library.id)) {
      const clash = manifest.entries.some((entry) => entry.id === library.id);
      problems.push(
        clash
          ? `library "${library.id}" is refused: a built-in library already uses that id, and taking it would change what existing projects sound like`
          : `library "${library.id}" is refused: two libraries share this id`
      );
      continue;
    }
    taken.add(library.id);
    added.push(library.id);
    entries.push(manifestEntryFromLibrary(library));
  }
  return { manifest: { ...manifest, entries }, problems, added };
}
