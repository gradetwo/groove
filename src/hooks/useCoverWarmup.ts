import { useEffect, useRef } from "react";
import { preloadGenreCover, preloadGenreCovers } from "../utils/genreArt";
import { useSkin } from "./useSkin";
export function useCoverWarmup(
  ids: readonly (string | null | undefined)[],
  options: { thumb?: boolean; concurrency?: number } = {}
): void {
  const { skin } = useSkin();
  const { thumb = true, concurrency = 3 } = options;
  const warmedRef = useRef<Set<string>>(new Set());
  const key = ids.filter((id): id is string => Boolean(id)).join(",");
  useEffect(() => {
    const wanted = key ? key.split(",") : [];
    if (wanted.length === 0) return;
    const stamp = (id: string) => `${skin ?? "default"}:${thumb ? "t" : "f"}:${id}`;
    const missing = wanted.filter((id) => !warmedRef.current.has(stamp(id)));
    if (missing.length === 0) return;
    for (const id of missing) warmedRef.current.add(stamp(id));
    let cancelled = false;
    void preloadGenreCovers(missing, { skin, thumb, concurrency }).catch(() => {
      /* warming is best-effort by definition */
    });
    return () => {
      cancelled = true;
      void cancelled;
    };
  }, [key, skin, thumb, concurrency]);
}
export function useCoverWarmupBothSizes(genreId: string | null | undefined): void {
  useCoverWarmup(genreId ? [genreId] : [], { thumb: true });
  useCoverWarmup(genreId ? [genreId] : [], { thumb: false });
}
export { preloadGenreCover };
