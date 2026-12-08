import React, { useState, useTransition } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import type { SequencerPattern } from "../../types/genre";
type ExplorePage = "chords" | "kick" | "groove";
const LegacyChordView = React.lazy(() =>
  import("../../views/ChordProgressionsView").then((m) => ({ default: m.ChordProgressionsView }))
);
const LegacyKickView = React.lazy(() =>
  import("../../views/KickAnatomyView").then((m) => ({ default: m.KickAnatomyView }))
);
const LegacyGrooveView = React.lazy(() =>
  import("../../views/MasterclassView").then((m) => ({ default: m.MasterclassView }))
);
const GROOVE_LESSON_ID = "polyrhythm";
const LegacyFallback = () => (
  <p className="m-mono text-[10px] text-[var(--m-ink-3)]">…</p>
);
export interface MobileExploreScreenProps {
  genreId?: string;
  isPlaying: boolean;
  onTogglePlay: (genreId: string) => void;
  onApplyPattern: (pattern: SequencerPattern) => void;
}
export function MobileExploreScreen(_props: MobileExploreScreenProps) {
  const { t } = useLanguage();
  const [page, setPage] = useState<ExplorePage>("chords");
  const [mounted, setMounted] = useState<ExplorePage>("chords");
  const [isPending, startTransition] = useTransition();
  const selectPage = (next: ExplorePage) => {
    setPage(next);
    startTransition(() => setMounted(next));
  };
  const loadingNext = mounted !== page || isPending;
  return (
    <section className="m-rise px-4 pt-2" data-testid="mobile-explore" data-page={page}>
      <h1 className="text-[22px] font-bold leading-none">{t("mobile_module_explore")}</h1>
      {/*
        The switcher is a full-width segmented control in a card, not a floating pill rail: on a phone
        it reads as the page's own header chrome and each segment keeps a 46 px tap target. It stays
        outside `[data-legacy="desktop"]`, so the touch-target gate still measures it.
      */}
      <div className="mt-3 grid grid-cols-3 gap-1 rounded-2xl border border-[var(--m-line)] bg-[var(--m-card)] p-1" role="tablist" aria-label={t("mobile_module_explore")}>
        {(
          [["chords", "mobile_explore_chords"], ["kick", "mobile_explore_kick"], ["groove", "mobile_explore_groove"]] as Array<[ExplorePage, string]>
        ).map(([id, labelKey]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={page === id}
            data-testid={`mobile-explore-tab-${id}`}
            onClick={() => selectPage(id)}
            className={`m-press min-h-[46px] min-w-[46px] rounded-xl px-2 text-[12px] ${
              page === id
                ? "bg-[var(--m-gold)] font-semibold text-[var(--m-on-gold)]"
                : "text-[var(--m-ink-2)]"
            }`}
          >
            {t(labelKey)}
          </button>
        ))}
      </div>
      {mounted === "chords" && (
        <div data-legacy="desktop" data-testid="mobile-explore-chords-legacy" className="mt-3">
          <React.Suspense fallback={<LegacyFallback />}>
            {/* Collapsed on the phone: see `initialBuilderCollapsed` — it is what makes this page open. */}
            <LegacyChordView initialBuilderCollapsed />
          </React.Suspense>
        </div>
      )}
      {mounted === "kick" && (
        <div data-legacy="desktop" data-testid="mobile-explore-kick-legacy" className="mt-3">
          <React.Suspense fallback={<LegacyFallback />}>
            <LegacyKickView />
          </React.Suspense>
        </div>
      )}
      {mounted === "groove" && (
        <div data-legacy="desktop" data-testid="mobile-explore-groove-legacy" className="mt-3">
          <React.Suspense fallback={<LegacyFallback />}>
            <LegacyGrooveView initialLessonId={GROOVE_LESSON_ID} />
          </React.Suspense>
        </div>
      )}
      {/*
        The skeleton for a view that has been picked but not built yet. It is the same placeholder the
        Suspense boundary uses for the chunk itself, so the two kinds of waiting look alike.
      */}
      {loadingNext && <LegacyFallback />}
    </section>
  );
}
