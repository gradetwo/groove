import type { GenreIndexItem } from "../types/genreIndex";
export const CJK = /[\u3400-\u9fff]/;
export function genreNameZh(genre: Pick<GenreIndexItem, "aliases">): string {
  return (genre.aliases ?? []).find((alias) => CJK.test(alias)) ?? "";
}
export function genreMatchesQuery(
  genre: Pick<GenreIndexItem, "name" | "aliases">,
  query: string
): boolean {
  const needle = query.trim();
  if (!needle) return true;
  const lower = needle.toLowerCase();
  return (
    genre.name.toLowerCase().includes(lower) ||
    (genre.aliases ?? []).some((alias) => alias.toLowerCase().includes(lower))
  );
}
