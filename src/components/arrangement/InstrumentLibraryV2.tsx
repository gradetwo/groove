import { useEffect, useMemo, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import type { InstrumentChoice } from "./TrackListV2";
import { describeCoverage } from "./coverageLabel";
import type { SampledCoverageLookup } from "../../hooks/useSampledCoverage";
export interface InstrumentLibraryV2Props {
  instruments: readonly InstrumentChoice[];
  currentAssetId?: string;
  onChoose: (assetId: string) => void;
  onAudition?: (assetId: string) => void;
  coverage?: SampledCoverageLookup;
}
interface Entry { assetId: string; name: string; category: string; library: string; subcategory?: string; }
import { instrumentMatches } from "../../data/instrumentSearch";
const INSTRUMENT_PAGE_SIZE = 60;
export function InstrumentLibraryV2({ instruments, currentAssetId, onChoose, onAudition, coverage }: InstrumentLibraryV2Props) {
  const [auditioning, setAuditioning] = useState<string | null>(null);
  const { t, isZh } = useLanguage();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<string | undefined>(undefined);
  const [subcategory, setSubcategory] = useState<string | undefined>(undefined);
  const [visibleLimit, setVisibleLimit] = useState(INSTRUMENT_PAGE_SIZE);
  const entries = useMemo<Entry[]>(
    () =>
      instruments.map((instrument) => ({
        assetId: instrument.assetId,
        name: instrument.name,
        category: instrument.category ?? instrument.library ?? t("instrument_uncategorised"),
        library: instrument.library ?? "",
        ...(instrument.subcategory ? { subcategory: instrument.subcategory } : {}),
      })),
    [instruments, t]
  );
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of entries) counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1);
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [entries]);
  const searching = query.trim() !== "";
  const subcategories = useMemo(() => {
    if (category === undefined) return [];
    const counts = new Map<string, number>();
    for (const entry of entries.filter((candidate) => candidate.category === category)) {
      if (entry.subcategory) counts.set(entry.subcategory, (counts.get(entry.subcategory) ?? 0) + 1);
    }
    return counts.size > 1 ? [...counts.entries()].sort(([a], [b]) => a.localeCompare(b)) : [];
  }, [category, entries]);
  const shown = entries
    .filter((entry) => (searching ? instrumentMatches({ assetId: entry.assetId, name: entry.name }, query) : category === undefined || entry.category === category))
    .filter((entry) => searching || subcategory === undefined || entry.subcategory === subcategory);
  useEffect(() => {
    setVisibleLimit(INSTRUMENT_PAGE_SIZE);
  }, [query, category, subcategory, instruments]);
  const currentIndex = currentAssetId ? shown.findIndex((entry) => entry.assetId === currentAssetId) : -1;
  const effectiveLimit = currentIndex >= 0 ? Math.max(visibleLimit, currentIndex + 1) : visibleLimit;
  const visible = shown.slice(0, effectiveLimit);
  return (
    <div data-testid="instrument-library" className="flex flex-col gap-2 rounded border border-[rgb(var(--d-line))] bg-panel p-2 shadow-lg">
      {/* ⭐ Opaque on purpose: the host's surface is translucent, and a list without a background drew its labels over the arrangement (reported with a screenshot). */}
      <input
        type="search"
        value={query}
        aria-label={t("instrument_search")}
        placeholder={t("instrument_search")}
        onChange={(event) => setQuery(event.target.value)}
        className="w-full min-h-11 sm:min-h-0 px-2 py-1 rounded text-xs bg-transparent border border-[rgb(var(--d-line))] text-text"
      />
      <p data-testid="instrument-audition-receipt" aria-live="polite" className="px-1 pb-1 text-[10px] text-text opacity-70">
        {auditioning ? t("instrument_auditioning", { name: auditioning }) : t("instrument_audition_hint")}
      </p>
      <div className="flex gap-2 min-h-32">
        {/* The category column. Hidden while searching, because a search ignores it and a column that does nothing is worse than none. */}
        {!searching && (
          <ul data-testid="instrument-categories" className="w-36 shrink-0 overflow-y-auto max-h-52 text-xs">
            <li>
              <button
                type="button"
                data-testid="instrument-category-all"
                aria-pressed={category === undefined}
                onClick={() => { setCategory(undefined); setSubcategory(undefined); }}
                className={rowClass(category === undefined)}
              >
                {t("instrument_all")} <span className="opacity-60">{entries.length}</span>
              </button>
            </li>
            {categories.map(([name, count]) => (
              <li key={name}>
                <button
                  type="button"
                  data-testid={`instrument-category-${name}`}
                  aria-pressed={category === name}
                  onClick={() => { setCategory(name); setSubcategory(undefined); }}
                  className={rowClass(category === name)}
                >
                  {name} <span className="opacity-60">{count}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {/* The third column, and only when the category has something to divide: a column of one subcategory is a heading pretending to be a choice. */}
        {!searching && subcategories.length > 0 && (
          <ul data-testid="instrument-subcategories" className="w-36 shrink-0 overflow-y-auto max-h-52 text-xs">
            <li>
              <button type="button" data-testid="instrument-subcategory-all" aria-pressed={subcategory === undefined} onClick={() => setSubcategory(undefined)} className={rowClass(subcategory === undefined)}>
                {t("instrument_all")}{" "}
                <span className="opacity-60">{subcategories.reduce((total, [, count]) => total + count, 0)}</span>
              </button>
            </li>
            {subcategories.map(([name, count]) => (
              <li key={name}>
                <button
                  type="button"
                  data-testid={`instrument-subcategory-${name}`}
                  aria-pressed={subcategory === name}
                  onClick={() => setSubcategory(name)}
                  className={rowClass(subcategory === name)}
                >
                  {name} <span className="opacity-60">{count}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <ul data-testid="instrument-options" className="flex-1 overflow-y-auto max-h-52 text-xs">
          {shown.length === 0 ? (
            <li className="px-2 py-1 opacity-70">{t("instrument_no_match", { query: query.trim() })}</li>
          ) : (
            <>
              {visible.map((entry) => (
              <li key={entry.assetId}>
                <button
                  type="button"
                  data-testid={`instrument-option-${entry.assetId}`}
                  aria-pressed={entry.assetId === currentAssetId}
                  onMouseEnter={() => coverage?.request(entry.assetId)}
                  onFocus={() => coverage?.request(entry.assetId)}
                  onClick={() => onChoose(entry.assetId)}
                  className={rowClass(entry.assetId === currentAssetId)}
                >
                  {entry.name}
                  {coverage && (
                    <span
                      data-testid={`instrument-coverage-${entry.assetId}`}
                      data-coverage-status={coverage.statusOf(entry.assetId)}
                      className="ml-2 opacity-60"
                    >
                      {/**
                       * `idle` renders **nothing**: "等加载完再显示" is one of the two shapes the work order allows, and
                       * a row nobody has pointed at has nothing to say. Once a read has started the state is named
                       * (`loading` → 尚未加载), so the panel is never a number that came from nowhere.
                       */}
                      {coverage.statusOf(entry.assetId) === "idle"
                        ? ""
                        : describeCoverage(coverage.statusOf(entry.assetId), coverage.coverageOf(entry.assetId), isZh)}
                    </span>
                  )}
                </button>
                {/**
                  * ⭐ **Audition beside the choice, never instead of it** (owner's instruction 2026-10-10). The row itself is a
                  * `<button>`, and HTML forbids nesting one inside another, so this is a **sibling** in the `<li>`: tap the
                  * row to select, tap ▷ to hear it first. `min-h-11 min-w-11` is the 44 px the phone targets need.
                  */}
                {onAudition && (
                  <button
                    type="button"
                    data-testid={`instrument-audition-${entry.assetId}`}
                    aria-label={`${entry.name ?? entry.assetId} audition`}
                    title={String(entry.name ?? entry.assetId)}
                    onClick={() => {
                      setAuditioning(String(entry.name ?? entry.assetId));
                      onAudition(entry.assetId);
                    }}
                    className="ml-1 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded border border-[rgb(var(--d-line))] text-xs text-text transition-colors hover:border-[rgb(var(--d-accent))]/60 hover:bg-white/5"
                  >
                    ▷
                  </button>
                )}
              </li>
              ))}
              {/**
               * ⭐ **The window's handle.** More matches exist below the fold; this row says exactly how many are shown
               * and how many matched, and grows the window by another page. It is a normal list row on purpose — a
               * control *inside* the scroll area keeps keyboard order and screen-reader context, where a button
               * pinned under the list would not.
               */}
              {shown.length > effectiveLimit && (
                <li>
                  <button type="button" data-testid="instrument-show-more" onClick={() => setVisibleLimit((limit) => limit + INSTRUMENT_PAGE_SIZE)} className={rowClass(false)}>
                    {t("instrument_show_more", { shown: effectiveLimit, total: shown.length })}
                  </button>
                </li>
              )}
            </>
          )}
        </ul>
      </div>
    </div>
  );
}
function rowClass(active: boolean): string {
  return `w-full min-h-11 sm:min-h-0 text-left px-2 py-1 rounded ${active ? "bg-[rgb(var(--d-accent))] text-black" : "hover:bg-[var(--d-panel2,rgba(255,255,255,0.06))] text-text"}`;
}
