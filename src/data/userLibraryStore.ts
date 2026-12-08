import { parseUserLibraries, type UserSoundLibrary } from "./userLibraries";
export const USER_LIBRARIES_STORAGE_KEY = "groove_sample_libraries_v1";
export interface LibraryStorage { getItem(key: string): string | null; setItem(key: string, value: string): void; }
function defaultStorage(): LibraryStorage | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}
export interface StoredLibrariesRead { libraries: UserSoundLibrary[]; problems: string[]; storageAvailable: boolean; }
export function readStoredUserLibraries(storage?: LibraryStorage | null): StoredLibrariesRead {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) {
    return { libraries: [], problems: ["this browser cannot store your libraries, so none are registered"], storageAvailable: false };
  }
  try {
    const parsed = parseUserLibraries(store.getItem(USER_LIBRARIES_STORAGE_KEY) ?? "");
    return { ...parsed, storageAvailable: true };
  } catch (error) {
    return {
      libraries: [],
      problems: [`could not read your libraries: ${(error as Error).message}`],
      storageAvailable: false,
    };
  }
}
export function storedUserLibraries(storage?: LibraryStorage | null): UserSoundLibrary[] {
  return readStoredUserLibraries(storage).libraries;
}
export interface StoredLibraryChange extends StoredLibrariesRead { changed: "added" | "removed" | "measured" | "none"; libraries: UserSoundLibrary[]; }
export function recordMeasuredDuration(
  id: string,
  seconds: number,
  storage?: LibraryStorage | null
): StoredLibraryChange {
  const before = readStoredUserLibraries(storage);
  const carried = [...before.problems];
  const none = (problems: string[]): StoredLibraryChange => ({ ...before, changed: "none", problems: [...carried, ...problems] });
  const store = storage === undefined ? defaultStorage() : storage;
  if (!before.storageAvailable || !store) return none([]);
  const index = before.libraries.findIndex((library) => library.id === id);
  if (index < 0) return none([`no library with the id "${id}" is registered`]);
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || !(seconds > 0)) {
    return none([
      `the measurement of "${id}" gave ${JSON.stringify(seconds)}, which is not a length — nothing was recorded`,
    ]);
  }
  const next = before.libraries.map((library, at) =>
    at === index ? { ...library, durationSeconds: seconds, durationSource: "measured" as const } : library
  );
  return write(store, next, "measured", carried);
}
export function changeStoredUserLibraries(
  input: { library?: unknown; remove?: string; reservedIds?: Iterable<string> },
  storage?: LibraryStorage | null
): StoredLibraryChange {
  const before = readStoredUserLibraries(storage);
  const carried = [...before.problems];
  const none = (problems: string[]): StoredLibraryChange => ({ ...before, changed: "none", problems: [...carried, ...problems] });
  const store = storage === undefined ? defaultStorage() : storage;
  if (!before.storageAvailable || !store) return none([]);
  if (typeof input.remove === "string" && input.remove !== "") {
    const kept = before.libraries.filter((library) => library.id !== input.remove);
    if (kept.length === before.libraries.length) {
      return none([`no library with the id "${input.remove}" is registered`]);
    }
    return write(store, kept, "removed", carried);
  }
  if (input.library === undefined) return none([]);
  const one = parseUserLibraries([input.library]);
  if (one.libraries.length === 0) return none(one.problems);
  const candidate = one.libraries[0]!;
  const reserved = new Set(input.reservedIds ?? []);
  if (reserved.has(candidate.id)) {
    return none([
      `library "${candidate.id}" is refused: the project already ships a library with that id, and taking it would change what existing projects sound like`,
    ]);
  }
  if (before.libraries.some((library) => library.id === candidate.id)) {
    return none([`library "${candidate.id}" is already registered — remove it first if you mean to replace it`]);
  }
  return write(store, [...before.libraries, candidate], "added", carried);
}
function write(
  storage: LibraryStorage,
  libraries: UserSoundLibrary[],
  changed: "added" | "removed" | "measured",
  problems: string[]
): StoredLibraryChange {
  try {
    storage.setItem(USER_LIBRARIES_STORAGE_KEY, JSON.stringify(libraries));
  } catch (error) {
    return {
      libraries,
      problems: [...problems, `could not save your libraries: ${(error as Error).message}`],
      storageAvailable: false,
      changed: "none",
    };
  }
  return { libraries, problems, storageAvailable: true, changed };
}
