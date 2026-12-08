import type { ArrangementFormId } from "../data/arrangementForm";
import { GENRE_INDEX, GENRE_INDEX_MAP, loadGenre } from "../data/index/loader";
import type { GenreIndexItem } from "../types/genreIndex";
import type { Genre } from "../types/genre";
export { GENRE_INDEX, GENRE_INDEX_MAP, loadGenre };
export type { GenreIndexItem };
export async function loadLibraryFromIndex(): Promise<Genre[]> {
  const records = await Promise.all(GENRE_INDEX.map((item) => loadGenre(item.id)));
  return records.filter((record): record is Genre => record !== null);
}
export function auditionArrangementFor(category: string | null | undefined): ArrangementFormId {
  return category === "Electronic" ? "club" : "song";
}
