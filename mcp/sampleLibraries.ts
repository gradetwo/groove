import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseUserLibraries, type UserSoundLibrary } from "../src/data/userLibraries";
export function userLibrariesPath(): string {
  return (process.env.GROOVE_MCP_LIBRARIES ?? path.join(process.env.GROOVE_MCP_OUT ?? tmpdir(), "sample-libraries.json"));
}
export function readUserLibraries(): { libraries: UserSoundLibrary[]; problems: string[]; path: string } {
  const file = userLibrariesPath();
  if (!existsSync(file)) return { libraries: [], problems: [], path: file };
  try {
    const parsed = parseUserLibraries(readFileSync(file, "utf8"));
    return { ...parsed, path: file };
  } catch (error) {
    return {
      libraries: [],
      problems: [`user libraries: could not read ${file} (${(error as Error).message})`],
      path: file,
    };
  }
}
export function writeUserLibraries(libraries: readonly UserSoundLibrary[]): string {
  const file = userLibrariesPath();
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(libraries, null, 2)}\n`);
  return file;
}
export interface UserLibraryChange { path: string; libraries: UserSoundLibrary[]; problems: string[]; changed: "added" | "removed" | "none"; }
export function changeUserLibraries(input: { library?: unknown; remove?: string; reservedIds?: Iterable<string>; }): UserLibraryChange {
  const before = readUserLibraries();
  const carried = [...before.problems];
  if (typeof input.remove === "string" && input.remove !== "") {
    const kept = before.libraries.filter((library) => library.id !== input.remove);
    if (kept.length === before.libraries.length) {
      return {
        path: before.path,
        libraries: before.libraries,
        problems: [...carried, `no library with the id "${input.remove}" is registered`],
        changed: "none",
      };
    }
    const file = writeUserLibraries(kept);
    return { path: file, libraries: kept, problems: carried, changed: "removed" };
  }
  if (input.library === undefined) {
    return { path: before.path, libraries: before.libraries, problems: carried, changed: "none" };
  }
  const one = parseUserLibraries([input.library]);
  if (one.libraries.length === 0) {
    return { path: before.path, libraries: before.libraries, problems: [...carried, ...one.problems], changed: "none" };
  }
  const candidate = one.libraries[0]!;
  const reserved = new Set(input.reservedIds ?? []);
  if (reserved.has(candidate.id)) {
    return {
      path: before.path,
      libraries: before.libraries,
      problems: [
        ...carried,
        `library "${candidate.id}" is refused: the project already ships a library with that id, and taking it would change what existing projects sound like`,
      ],
      changed: "none",
    };
  }
  if (before.libraries.some((library) => library.id === candidate.id)) {
    return {
      path: before.path,
      libraries: before.libraries,
      problems: [
        ...carried,
        `library "${candidate.id}" is already registered — remove it first if you mean to replace it`,
      ],
      changed: "none",
    };
  }
  const next = [...before.libraries, candidate];
  const file = writeUserLibraries(next);
  return { path: file, libraries: next, problems: [...carried, ...one.problems], changed: "added" };
}
