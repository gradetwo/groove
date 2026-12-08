import { Genre } from "../../types/genre";
import { GENRE_INDEX, GENRE_INDEX_MAP, GenreIndexItem } from "./genresIndex";
export { GENRE_INDEX, GENRE_INDEX_MAP };
export type { GenreIndexItem };
const cache = new Map<string, Genre>();
type CustomGenreResolver = (id: string) => Promise<Genre | null>;
let customGenreResolver: CustomGenreResolver | null = null;
export function setCustomGenreResolver(resolver: CustomGenreResolver | null): void {
  customGenreResolver = resolver;
}
const resolveCustomGenre = async (id: string): Promise<Genre | null> => {
  if (!customGenreResolver) return null;
  try {
    return await customGenreResolver(id);
  } catch {
    return null;
  }
};
const CATEGORY_LOADERS: Record<string, () => Promise<Genre[]>> = {
  house: () => import("../genres/house").then((m) => m.HOUSE_GENRES),
  techno: () => import("../genres/techno").then((m) => m.TECHNO_GENRES),
  trance: () => import("../genres/trance").then((m) => m.TRANCE_GENRES),
  dubstep: () => import("../genres/dubstep").then((m) => m.DUBSTEP_GENRES),
  dnb: () => import("../genres/dnb").then((m) => m.DNB_GENRES),
  uk_bass: () => import("../genres/uk_bass").then((m) => m.UK_BASS_GENRES),
  trap_drill: () => import("../genres/trap_drill").then((m) => m.TRAP_DRILL_GENRES),
  future_downtempo: () => import("../genres/future_downtempo").then((m) => m.FUTURE_DOWNTEMPO_GENRES),
  hard_electro: () => import("../genres/hard_electro").then((m) => m.HARD_ELECTRO_GENRES),
  rock_metal: () => import("../genres/rock_metal").then((m) => m.ROCK_METAL_GENRES),
  hiphop: () => import("../genres/hiphop").then((m) => m.HIPHOP_GENRES),
  jazz_blues: () => import("../genres/jazz_blues").then((m) => m.JAZZ_BLUES_GENRES),
  pop_rnb: () => import("../genres/pop_rnb").then((m) => m.POP_RNB_GENRES),
  latin_world: () => import("../genres/latin_world").then((m) => m.LATIN_WORLD_GENRES),
};
export function invalidateGenreCache(id?: string): void {
  if (id === undefined) cache.clear();
  else cache.delete(id);
}
const inFlight = new Map<string, Promise<Genre | null>>();
export async function loadGenre(id: string): Promise<Genre | null> {
  if (cache.has(id)) {
    return cache.get(id)!;
  }
  const pending = inFlight.get(id);
  if (pending) return pending;
  const p = loadGenreUncached(id).finally(() => inFlight.delete(id));
  inFlight.set(id, p);
  return p;
}
async function loadGenreUncached(id: string): Promise<Genre | null> {
  if (id.startsWith("custom-")) {
    const custom = await resolveCustomGenre(id);
    if (custom) {
      cache.set(id, custom);
      return custom;
    }
  }
  const item = GENRE_INDEX_MAP[id];
  if (item && CATEGORY_LOADERS[item.chunk]) {
    const list = await CATEGORY_LOADERS[item.chunk]();
    list.forEach((g) => cache.set(g.id, g));
    if (cache.has(id)) return cache.get(id)!;
  }
  if (!item) {
    for (const key of Object.keys(CATEGORY_LOADERS)) {
      const list = await CATEGORY_LOADERS[key]();
      list.forEach((g) => cache.set(g.id, g));
      if (cache.has(id)) return cache.get(id)!;
    }
  }
  const custom = await resolveCustomGenre(id);
  if (custom) {
    cache.set(id, custom);
    return custom;
  }
  return null;
}
export async function loadAllGenres(): Promise<Genre[]> {
  if (cache.size >= GENRE_INDEX.length) {
    return Array.from(cache.values());
  }
  const chunks = await Promise.all(Object.values(CATEGORY_LOADERS).map((fn) => fn()));
  chunks.flat().forEach((g) => cache.set(g.id, g));
  return Array.from(cache.values());
}
