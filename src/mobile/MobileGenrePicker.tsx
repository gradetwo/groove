import React, { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { GENRE_INDEX, type GenreIndexItem } from "./mobileGenreData";
import { CATEGORY_SWATCH } from "./genreArt";
import { genreMatchesQuery, genreNameZh } from "./genreQuery";
import { useLanguage } from "../i18n/LanguageContext";
import type { GenreCategory } from "../types/genre";
const PICKER_MIN_TARGET_PX = 44;
export const PICKER_FIRST_CHUNK = 24;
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
export const PICKER_CATEGORIES = Object.keys(CATEGORY_SWATCH) as GenreCategory[];
export const CATEGORY_LABEL_KEYS: Record<GenreCategory, string> = {
  Electronic: "mobile_category_electronic",
  "Rock/Metal": "mobile_category_rock_metal",
  "Hip Hop": "mobile_category_hip_hop",
  "Jazz/Blues": "mobile_category_jazz_blues",
  "Latin/World": "mobile_category_latin_world",
  "Pop/R&B": "mobile_category_pop_rnb",
};
export const categorySlug = (category: GenreCategory): string =>
  category .toLowerCase() .replace(/[^a-z0-9]+/g, "-") .replace(/^-+|-+$/g, "");
export interface MobileGenrePickerProps {
  open?: boolean;
  onSelect: (genreId: string) => void;
  onClose?: () => void;
  currentGenreId?: string | null;
  initialCategory?: GenreCategory | "all";
  genreTestIdPrefix?: string;
}
export function MobileGenrePicker({
  open = true,
  onSelect,
  onClose,
  currentGenreId,
  initialCategory,
  genreTestIdPrefix = "mobile-genre-picker-genre",
}: MobileGenrePickerProps) {
  const { t } = useLanguage();
  const [category, setCategory] = useState<GenreCategory | "all">(initialCategory ?? "all");
  const [level, setLevel] = useState<"categories" | "genres">(initialCategory ? "genres" : "categories");
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(PICKER_FIRST_CHUNK);
  useEffect(() => {
    if (!open) return;
    setCategory(initialCategory ?? "all");
    setLevel(initialCategory ? "genres" : "categories");
    setQuery("");
    setShown(PICKER_FIRST_CHUNK);
  }, [open, initialCategory, currentGenreId]);
  const searching = query.trim().length > 0;
  const showGenres = level === "genres" || searching;
  const genres = useMemo<GenreIndexItem[]>(
    () =>
      GENRE_INDEX.filter((genre) => {
        if (searching) return genreMatchesQuery(genre, query);
        return category === "all" || genre.category === category;
      }),
    [category, query, searching]
  );
  useEffect(() => {
    setShown(PICKER_FIRST_CHUNK);
  }, [query, category]);
  useEffect(() => {
    if (shown >= genres.length) return;
    return whenIdle(() => setShown((current) => Math.min(genres.length, current * 2)));
  }, [shown, genres.length]);
  const visibleGenres = genres.length > shown ? genres.slice(0, shown) : genres;
  const counts = useMemo(() => {
    const byCategory = new Map<GenreCategory, number>();
    for (const genre of GENRE_INDEX) byCategory.set(genre.category, (byCategory.get(genre.category) ?? 0) + 1);
    return byCategory;
  }, []);
  const openCategory = (next: GenreCategory | "all") => {
    setCategory(next);
    setQuery("");
    setLevel("genres");
  };
  const backToCategories = () => {
    setQuery("");
    setLevel("categories");
  };
  const levelLabel = searching
    ? t("mobile_home_search")
    : category === "all"
      ? t("mobile_home_all")
      : t(CATEGORY_LABEL_KEYS[category]);
  if (!open) return null;
  return (
    <section
      data-testid="mobile-genre-picker"
      data-level={showGenres ? "genres" : "categories"}
      aria-label={t("mobile_genre_picker_title")}
      className="mt-3 overflow-hidden rounded-2xl border border-[var(--m-line)] bg-[var(--m-card)]"
    >
      <header className="flex min-h-11 items-center justify-between gap-2 px-3 pt-1.5">
        <h2 className="text-[13px] font-bold" data-testid="mobile-genre-picker-title">{t("mobile_genre_picker_title")}</h2>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label={t("mobile_more_close")}
            data-testid="mobile-genre-picker-close"
            className="m-press flex h-11 w-11 flex-none items-center justify-center rounded-full border border-[var(--m-line-2)] text-[var(--m-ink-2)]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </header>
      {/* 16px type: anything smaller makes iOS zoom the page when the field takes focus. */}
      <label className="mx-3 flex min-h-11 items-center gap-2 rounded-2xl border border-[var(--m-line)] bg-[var(--m-bg)] px-3">
        <Search className="h-4 w-4 text-[var(--m-ink-3)]" aria-hidden="true" />
        <input
          type="search"
          inputMode="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("mobile_home_search")}
          aria-label={t("mobile_home_search")}
          data-testid="mobile-genre-picker-search"
          className="h-11 w-full bg-transparent text-[16px] text-[var(--m-ink)] outline-none placeholder:text-[var(--m-ink-3)]"
        />
      </label>
      {showGenres ? (
        <div className="flex min-h-0 flex-col">
          <div className="flex items-center gap-2 px-3 pt-2">
            {/* The level is a real control, not a breadcrumb: one tap and the six categories are back. */}
            <button
              type="button"
              onClick={backToCategories}
              aria-label={t("mobile_back")}
              data-testid="mobile-genre-picker-back"
              className="m-press flex min-h-11 min-w-11 flex-none items-center gap-0.5 rounded-full border border-[var(--m-line-2)] pl-1.5 pr-3 text-[12px] text-[var(--m-ink-2)]"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              {t("mobile_back")}
            </button>
            <span className="min-w-0 flex-1 truncate text-[12px] text-[var(--m-ink-2)]">{levelLabel}</span>
            <span className="m-mono flex-none text-[10px] uppercase tracking-[0.18em] text-[var(--m-ink-3)]" data-testid="mobile-genre-picker-count">
              {t("mobile_home_timeline_genres", { count: genres.length })}
            </span>
          </div>
          <ul className="max-h-[46dvh] overflow-y-auto overscroll-contain px-1 pb-1" data-testid="mobile-genre-picker-genres">
            {visibleGenres.map((genre, index) => {
              const current = genre.id === currentGenreId;
              return (
                <li key={genre.id}>
                  <button
                    type="button"
                    data-testid={`${genreTestIdPrefix}-${genre.id}`}
                    aria-current={current ? "true" : undefined}
                    onClick={() => onSelect(genre.id)}
                    className={`m-cue-item m-press min-h-11 w-full ${current ? "on" : ""}`}
                  >
                    <span className="m-idx">{String(index + 1).padStart(2, "0")}</span>
                    <span aria-hidden="true" className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: CATEGORY_SWATCH[genre.category] }} />
                    <span className="m-nm min-w-0 truncate">{genre.name}</span>
                    <span className="m-cn min-w-0 truncate">{genreNameZh(genre)}</span>
                    <span className="m-eq" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="m-bp">{genre.default_bpm} BPM</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {genres.length === 0 && (
            <p className="px-4 py-6 text-center text-[12px] text-[var(--m-ink-3)]" data-testid="mobile-genre-picker-empty">{t("mobile_home_empty")}</p>
          )}
        </div>
      ) : (
        <div className="max-h-[46dvh] overflow-y-auto overscroll-contain px-3 pt-2 pb-1">
          <h3 className="m-mono text-[10px] uppercase tracking-[0.24em] text-[var(--m-ink-3)]">{t("mobile_genre_picker_categories")}</h3>
          <ul className="mt-1" data-testid="mobile-genre-picker-categories">
            <li>
              <button
                type="button"
                onClick={() => openCategory("all")}
                data-testid="mobile-genre-picker-category-all"
                className="m-press flex min-h-11 w-full items-center gap-3 rounded-xl px-2 text-left text-[14px] text-[var(--m-ink)]"
              >
                <span className="min-w-0 flex-1 truncate">{t("mobile_home_all")}</span>
                <span className="m-mono flex-none text-[10px] text-[var(--m-ink-3)]">{GENRE_INDEX.length}</span>
                <ChevronRight className="h-4 w-4 flex-none text-[var(--m-ink-3)]" aria-hidden="true" />
              </button>
            </li>
            {PICKER_CATEGORIES.map((cat) => (
              <li key={cat}>
                <button
                  type="button"
                  onClick={() => openCategory(cat)}
                  data-testid={`mobile-genre-picker-category-${categorySlug(cat)}`}
                  className="m-press flex min-h-11 w-full items-center gap-3 rounded-xl px-2 text-left text-[14px] text-[var(--m-ink)]"
                >
                  <span aria-hidden="true" className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: CATEGORY_SWATCH[cat] }} />
                  <span className="min-w-0 flex-1 truncate">{t(CATEGORY_LABEL_KEYS[cat])}</span>
                  <span className="m-mono flex-none text-[10px] text-[var(--m-ink-3)]">{counts.get(cat) ?? 0}</span>
                  <ChevronRight className="h-4 w-4 flex-none text-[var(--m-ink-3)]" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
