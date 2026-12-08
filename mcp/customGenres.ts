import { forkGenre } from "../src/features/customGenre/customGenreDb";
import { InMemoryCustomGenreStore, type CustomGenreStore } from "../src/features/customGenre/customGenreStore";
import { findGenre } from "./library";
import type { CustomGenre } from "../src/types/customGenre";
import type { Genre } from "../src/types/genre";
const customGenres: CustomGenreStore = new InMemoryCustomGenreStore();
export function clearMcpCustomGenres(): void {
  if (customGenres instanceof InMemoryCustomGenreStore) customGenres.clear();
}
export interface CustomGenreSummary {
  id: string;
  name: string;
  category: string;
  bpm: number;
  trackCount: number;
  forkedFromId?: string;
  forkedFromName?: string;
  createdAt: number;
  updatedAt: number;
}
export function summariseMcpCustomGenre(genre: CustomGenre): CustomGenreSummary {
  return {
    id: genre.id,
    name: genre.name,
    category: genre.category,
    bpm: genre.default_bpm,
    trackCount: genre.sequencer_pattern?.tracks.length ?? 0,
    ...(genre.forkedFromId ? { forkedFromId: genre.forkedFromId } : {}),
    ...(genre.forkedFromName ? { forkedFromName: genre.forkedFromName } : {}),
    createdAt: genre.createdAt,
    updatedAt: genre.updatedAt,
  };
}
function copyOut(genre: CustomGenre): CustomGenre {
  return structuredClone(genre);
}
async function savedIds(): Promise<string> {
  const list = await customGenres.list();
  return list.map((genre) => genre.id).join(", ") || "none";
}
export async function listMcpCustomGenres(): Promise<{ total: number; genres: CustomGenreSummary[] }> {
  const list = await customGenres.list();
  return { total: list.length, genres: list.map(summariseMcpCustomGenre) };
}
export async function getMcpCustomGenre(id: string): Promise<CustomGenre | null> {
  const genre = await customGenres.get(id);
  return genre ? copyOut(genre) : null;
}
export interface SaveMcpCustomGenreInput { genre?: CustomGenre; forkFromGenreId?: string; name?: string; }
export interface SaveMcpCustomGenreResult { replaced: boolean; genre: CustomGenre; }
async function forkSource(id: string): Promise<Genre> {
  const library = findGenre(id);
  if (library) return library;
  const saved = await customGenres.get(id);
  if (saved) return saved;
  throw new Error(
    `no genre "${id}" to fork — list_genres returns the built-in library, list_custom_genres returns the genres saved in this session (${await savedIds()})`
  );
}
export async function saveMcpCustomGenre(input: SaveMcpCustomGenreInput): Promise<SaveMcpCustomGenreResult> {
  if (input.genre && input.forkFromGenreId) {
    throw new Error("provide either genre to save or forkFromGenreId to fork, not both");
  }
  let record: CustomGenre;
  if (input.forkFromGenreId) {
    record = forkGenre(await forkSource(input.forkFromGenreId), input.name);
  } else if (input.genre) {
    record = input.name ? { ...input.genre, name: input.name } : input.genre;
  } else {
    throw new Error("provide genre to save, or forkFromGenreId to fork a library genre — list_genres returns the library ids");
  }
  const replaced = (await customGenres.get(record.id)) !== null;
  await customGenres.save(record);
  const saved = await customGenres.get(record.id);
  if (!saved) throw new Error(`the store did not keep "${record.id}" after saving it`);
  return { replaced, genre: copyOut(saved) };
}
export async function deleteMcpCustomGenre(id: string): Promise<{ deleted: string; remaining: string[] }> {
  if ((await customGenres.get(id)) === null) {
    throw new Error(`no custom genre "${id}" to delete — list_custom_genres returns this session's genres (${await savedIds()})`);
  }
  await customGenres.remove(id);
  const remaining = await customGenres.list();
  return { deleted: id, remaining: remaining.map((genre) => genre.id) };
}
export async function duplicateMcpCustomGenre(id: string): Promise<{ source: string; copy: CustomGenre }> {
  const copy = await customGenres.duplicate(id);
  if (!copy) throw new Error(`no custom genre "${id}" to duplicate — list_custom_genres returns this session's genres (${await savedIds()})`);
  return { source: id, copy: copyOut(copy) };
}
