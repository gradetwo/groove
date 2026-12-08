import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Pause, Search } from "lucide-react";
import { GENRE_INDEX, type GenreIndexItem } from "../mobileGenreData";
import { useCoverWarmup } from "../../hooks/useCoverWarmup";
import { TIMELINE_STORIES, type TimelineStory } from "../../data/timeline_stories";
import { useLanguage } from "../../i18n/LanguageContext";
import { MobileClipPlayer } from "../MobileClipPlayer";
import type { GenreCategory } from "../../types/genre";
import { CATEGORY_SWATCH, genreArtBackground } from "../genreArt";
import { GenreCover } from "../../components/GenreCover";
import { genreMatchesQuery, genreNameZh } from "../genreQuery";
import { filterTimelineStories } from "../../utils/timelineFilter";
const INDEX_BY_ID: Map<string, GenreIndexItem> = new Map(GENRE_INDEX.map((genre) => [genre.id, genre]));
export { CATEGORY_SWATCH };
const CATEGORIES = Object.keys(CATEGORY_SWATCH) as GenreCategory[];
export interface MobileHomeScreenProps { playingGenreId: string | null; onSelectGenre: (genreId: string) => void; }
const HOME_WARM_COVERS = 8;
const FIRST_CHUNK = 24;
const whenIdle = (run: () => void): (() => void) => {
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, options?: { timeout: number }) => number })
    .requestIdleCallback;
  if (typeof idle === "function") {
    const id = idle(run, { timeout: 400 });
    return () => (window as Window & { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(run, 32);
  return () => window.clearTimeout(id);
};
export function MobileHomeScreen({ playingGenreId, onSelectGenre }: MobileHomeScreenProps) {
  const lastGenreRef = useRef<string | null>(null);
  const [previousGenreId, setPreviousGenreId] = useState<string | null>(null);
  useEffect(() => {
    if (!playingGenreId) return;
    const last = lastGenreRef.current;
    if (last && last !== playingGenreId) setPreviousGenreId(last);
    lastGenreRef.current = playingGenreId;
  }, [playingGenreId]);
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<GenreCategory | "all">("all");
  const genres = useMemo(() => {
    return GENRE_INDEX.filter(
      (genre) => (category === "all" || genre.category === category) && genreMatchesQuery(genre, query)
    );
  }, [query, category]);
  const [shown, setShown] = useState(FIRST_CHUNK);
  useEffect(() => {
    setShown(FIRST_CHUNK);
  }, [query, category]);
  useEffect(() => {
    if (shown >= genres.length) return;
    return whenIdle(() => setShown((current) => Math.min(genres.length, current * 2)));
  }, [shown, genres.length]);
  const visibleGenres = genres.length > shown ? genres.slice(0, shown) : genres;
  const warmIds = useMemo(() => {
    const head = visibleGenres.slice(0, HOME_WARM_COVERS).map((genre) => genre.id);
    if (playingGenreId && !head.includes(playingGenreId)) head.push(playingGenreId);
    return head;
  }, [visibleGenres, playingGenreId]);
  useCoverWarmup(warmIds);
  return (
    <div className="m-rise px-4 pb-4" data-testid="mobile-home">
      {/**
        * ⭐ **The pre-generated clip sits at the top of the home screen** (owner's decisions ② and ③): the genre the shell is
        * auditioning already has a 15–30 second clip, and this plays it immediately instead of making the phone wait for the
        * engine's ~10× realtime render. The engine stays for the full experience; this is the "what does it sound like" answer.
        */}
      {playingGenreId && (
        <MobileClipPlayer genreId={playingGenreId} {...(previousGenreId && previousGenreId !== playingGenreId ? { compareGenreId: previousGenreId } : {})} />
      )}
      <div className="flex items-end justify-between pt-1">
        <div>
          <h1 className="text-[22px] font-bold leading-none">{t("mobile_home_title")}</h1>
          {/* The advertised count, and the thing a harness waits on while the list fills in chunks. */}
          <p className="m-mono mt-2 text-[10px] uppercase tracking-[0.24em] text-[var(--m-ink-3)]" data-testid="mobile-home-count"> GENRES · {genres.length}</p>
        </div>
        <p className="max-w-[46%] text-right text-[10px] leading-relaxed text-[var(--m-ink-3)]">{t("mobile_home_lede")}</p>
      </div>
      {/* 16px type: anything smaller makes iOS zoom the page when the field takes focus. */}
      <label className="mt-4 flex min-h-[46px] items-center gap-2 rounded-2xl border border-[var(--m-line)] bg-[var(--m-card)] px-3">
        <Search className="h-4 w-4 text-[var(--m-ink-3)]" aria-hidden="true" />
        <input
          type="search"
          inputMode="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("mobile_home_search")}
          aria-label={t("mobile_home_search")}
          data-testid="mobile-home-search"
          className="h-[46px] w-full bg-transparent text-[16px] text-[var(--m-ink)] outline-none placeholder:text-[var(--m-ink-3)]"
        />
      </label>
      <div className="m-rail mt-3" role="tablist" aria-label={t("mobile_home_categories")}>
        <CategoryChip label={t("mobile_home_all")} active={category === "all"} onClick={() => setCategory("all")} />
        {CATEGORIES.map((cat) => (
          <CategoryChip key={cat} label={cat} dot={CATEGORY_SWATCH[cat]} active={category === cat} onClick={() => setCategory(cat)} />
        ))}
      </div>
      <HomeTimeline onSelectGenre={onSelectGenre} query={query} category={category} />
      <ul className="mt-3 space-y-2.5" data-testid="mobile-home-list">
        {visibleGenres.map((genre) => {
          const isPlaying = playingGenreId === genre.id;
          return (
            <li
              key={genre.id}
              data-testid={`mobile-genre-${genre.id}`}
              className={`m-press overflow-hidden rounded-2xl border bg-[var(--m-card)] ${
                isPlaying ? "border-[var(--m-gold)]" : "border-[var(--m-line)]"
              }`}
            >
              <div className="flex items-center gap-3 p-3.5">
                {/* The colour is identity, not a button: tapping the card opens the genre (and plays it). */}
                <span
                  aria-hidden="true"
                  data-testid={`mobile-genre-art-${genre.id}`}
                  className="relative flex h-14 w-14 flex-none items-center justify-center overflow-hidden rounded-2xl"
                  style={{ background: genreArtBackground(genre) }}
                >
                  {/* The skin's own cover, then the shared one; the generated art stays behind both. */}
                  <GenreCover genreId={genre.id} className="absolute inset-0 h-full w-full object-cover" />
                  {isPlaying ? (
                    <Pause className="relative h-4 w-4 text-white drop-shadow" />
                  ) : null}
                </span>
                <button
                  type="button"
                  data-testid={`mobile-genre-row-${genre.id}`}
                  onClick={() => onSelectGenre(genre.id)}
                  className="m-press flex min-h-[46px] min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="truncate text-[15px] font-bold">{genre.name}</span>
                      <span className="truncate text-[11px] text-[var(--m-ink-2)]">{genreNameZh(genre)}</span>
                    </span>
                    <span className="m-mono mt-1 block truncate text-[10px] text-[var(--m-ink-3)]">{genre.origin_year} · {genre.default_bpm} BPM · {genre.category}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 flex-none text-[var(--m-ink-3)]" aria-hidden="true" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {genres.length === 0 && (
        <p className="mt-6 text-center text-[12px] text-[var(--m-ink-3)]" data-testid="mobile-home-empty">{t("mobile_home_empty")}</p>
      )}
    </div>
  );
}
interface EraNode { story: TimelineStory; genres: GenreIndexItem[]; years: string[]; categories: GenreCategory[]; }
function HomeTimeline({ onSelectGenre, query, category }: { onSelectGenre: (genreId: string) => void; query: string; category: GenreCategory | "all" }) {
  const { t, language } = useLanguage();
  const eras = useMemo<EraNode[]>(
    () =>
      filterTimelineStories(TIMELINE_STORIES, (id) => {
        const genre = INDEX_BY_ID.get(id);
        if (!genre) return false;
        if (category !== "all" && genre.category !== category) return false;
        return genreMatchesQuery(genre, query);
      }).map(({ story, genreIds }) => {
        const genres = genreIds
          .map((id) => INDEX_BY_ID.get(id))
          .filter((genre): genre is GenreIndexItem => Boolean(genre));
        const years = [...new Set(genres.map((genre) => genre.origin_year))]
          .filter(Boolean)
          .sort((a, b) => Number(a) - Number(b));
        return {
          story,
          genres,
          years,
          categories: [...new Set(genres.map((genre) => genre.category))],
        };
      }),
    [query, category]
  );
  return (
    <section className="mt-5" data-testid="mobile-home-timeline-section">
      <h2 className="m-mono text-[10px] uppercase tracking-[0.24em] text-[var(--m-ink-3)]">{t("mobile_home_timeline")}</h2>
      <ol className="mt-1 max-h-[300px] overflow-y-auto" data-testid="mobile-home-timeline">
        {eras.map(({ story, genres, years, categories }, index) => (
          <li
            key={story.id}
            data-testid={`mobile-home-timeline-node-${index}`}
            className="relative flex min-h-[56px] flex-col justify-center border-l border-[var(--m-line-2)] py-3 pl-5 pr-1"
          >
            {/* The node's own left border is the rail, so the line is continuous and never overflows. */}
            <span aria-hidden="true" className="absolute -left-[5px] top-[19px] h-2.5 w-2.5 rounded-full border border-[var(--m-gold)] bg-[var(--m-bg)]" />
            {/* The decade on the left, the size of the era's haul on the right. */}
            <div className="flex items-baseline justify-between gap-2">
              <span className="m-mono flex-none text-[10px] uppercase tracking-[0.18em] text-[var(--m-gold)]">{story.year}</span>
              <span
                className="m-mono flex-none text-[9.5px] uppercase tracking-[0.14em] text-[var(--m-ink-3)]"
                data-testid={`mobile-home-timeline-count-${index}`}
              >
                {t("mobile_home_timeline_genres", { count: genres.length })}
              </span>
            </div>
            <h3 className="mt-1 text-[13px] font-bold leading-snug text-[var(--m-ink)]">{story.title[language]}</h3>
            {/* The excerpt is clamped, never the whole paragraph: the era is a node, not an article. */}
            <p
              className="mt-1 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--m-ink-2)]"
              data-testid={`mobile-home-timeline-excerpt-${index}`}
            >
              {story.description[language]}
            </p>
            {genres.length > 0 && (
              <ul
                className="mt-1.5 flex flex-wrap gap-1"
                data-testid={`mobile-home-timeline-genres-${index}`}
              >
                {genres.map((genre) => (
                  <li key={genre.id}>
                    {/*
                     * A genre link, not a label: it opens the real genre through the same
                     * `onSelectGenre` the library rows use. The dot is the library's own art colour,
                     * so a chip and its card below read as the same thing.
                     */}
                    <button
                      type="button"
                      data-testid={`mobile-home-timeline-genre-${index}-${genre.id}`}
                      onClick={() => onSelectGenre(genre.id)}
                      aria-label={t("mobile_home_timeline_open_genre", { genre: genre.name })}
                      className="m-press flex min-h-[44px] items-center gap-1.5 rounded-full border border-[var(--m-line-2)] px-3 text-[11px] text-[var(--m-ink-2)]"
                    >
                      <span aria-hidden="true" className="h-1.5 w-1.5 flex-none rounded-full" style={{ background: genreArtBackground(genre) }} />
                      <span className="whitespace-nowrap">{genre.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {/* What makes two eras comparable at a glance: when their genres began, and in what. */}
            <div
              className="m-mono mt-1.5 space-y-px text-[9px] leading-snug"
              data-testid={`mobile-home-timeline-facts-${index}`}
            >
              <p className="flex gap-1.5">
                <span className="w-[40px] flex-none whitespace-nowrap uppercase tracking-[0.12em] text-[var(--m-ink-3)]">{t("mobile_home_timeline_from")}</span>
                <span className="min-w-0 text-[var(--m-ink-2)]">
                  {years.length > 1 ? `${years[0]}–${years[years.length - 1]}` : (years[0] ?? "")}
                </span>
              </p>
              <p className="flex gap-1.5">
                <span className="w-[40px] flex-none whitespace-nowrap uppercase tracking-[0.12em] text-[var(--m-ink-3)]">{t("mobile_home_timeline_style")}</span>
                <span className="min-w-0 text-[var(--m-ink-2)]">{categories.join(" · ")}</span>
              </p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
function CategoryChip({
  label,
  dot,
  active,
  onClick,
}: { label: string; dot?: string; active: boolean; onClick: () => void; }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`m-press flex min-h-[46px] min-w-[46px] flex-none items-center justify-center gap-1.5 rounded-full border px-3.5 text-[12px] ${
        active
          ? "border-[var(--m-gold)] bg-[var(--m-gold)] text-[var(--m-on-gold)]"
          : "border-[var(--m-line-2)] text-[var(--m-ink-2)]"
      }`}
    >
      {dot && (
        <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: active ? "var(--m-on-gold)" : dot }} />
      )}
      {label}
    </button>
  );
}
