import React, { useEffect, useRef } from "react";
import { ChevronRight, Pause, Play, Repeat, Repeat1, Shuffle } from "lucide-react";
import { useLanguage } from "../i18n/LanguageContext";
import { GENRE_INDEX_MAP } from "./mobileGenreData";
import { CATEGORY_SWATCH } from "./genreArt";
import { GenreCover } from "../components/GenreCover";
import { loopProgress, PLAY_MODE_LABEL_KEYS, type PlayMode } from "./vinyl/vinylMath";
import type { VinylClock } from "./vinyl/VinylCanvas";
const MODE_ICONS: Record<PlayMode, React.ReactNode> = {
  one: <Repeat1 className="h-[18px] w-[18px]" />,
  genre: <Repeat className="h-[18px] w-[18px]" />,
  all: <Shuffle className="h-[18px] w-[18px]" />,
};
export interface MobilePlayerBarProps {
  genreId: string | null;
  isPlaying: boolean;
  aboveTabBar?: boolean;
  playMode: PlayMode;
  readClock?: () => VinylClock | null;
  readTempo?: () => number | null;
  totalSteps?: number;
  onToggle: () => void;
  onCycleMode: () => void;
  onOpen: () => void;
}
export function MobilePlayerBar({
  genreId,
  isPlaying,
  aboveTabBar = true,
  playMode,
  readClock,
  readTempo,
  totalSteps = 16,
  onToggle,
  onCycleMode,
  onOpen,
}: MobilePlayerBarProps) {
  const { t } = useLanguage();
  const progressRef = useRef<HTMLSpanElement | null>(null);
  const tempoRef = useRef<HTMLSpanElement | null>(null);
  const genre = genreId ? GENRE_INDEX_MAP[genreId] : undefined;
  useEffect(() => {
    if (!isPlaying || !readClock) return;
    const write = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      const clock = readClock();
      if (clock && progressRef.current) {
        progressRef.current.style.width = `${(loopProgress(clock.step, clock.fraction, totalSteps) * 100).toFixed(2)}%`;
      }
      const live = readTempo?.();
      if (tempoRef.current && typeof live === "number" && Number.isFinite(live)) {
        tempoRef.current.textContent = String(Math.round(live));
      }
    };
    write();
    const id = window.setInterval(write, 200);
    return () => window.clearInterval(id);
  }, [isPlaying, readClock, readTempo, totalSteps]);
  if (!genre) return null;
  const accent = CATEGORY_SWATCH[genre.category];
  return (
    <div
      data-testid="mobile-player-bar"
      data-genre={genre.id}
      className={`m-rise fixed left-1/2 z-20 w-[calc(100%-16px)] max-w-[416px] -translate-x-1/2 ${
        aboveTabBar ? "bottom-[calc(56px+env(safe-area-inset-bottom))]" : "bottom-[env(safe-area-inset-bottom)]"
      }`}
    >
      {/*
        `m-player-bar-plate` is a *stable* hook for the skins.
        They used to target the bar's ground by its literal utility (`[class~="bg-[rgba(20,20,31,0.94)]"]`),
        so the day this class's alpha changed from 0.94 to 0.9 the comic skin's paper override silently
        stopped matching and the minimised bar went back to a dark plate under dark ink — the user found
        it before any gate did. A named class cannot drift like that.
      */}
      <div className="m-player-bar-plate flex items-center gap-1 rounded-[22px] border border-[var(--m-line)] bg-[rgba(20,20,31,0.9)] py-2 pl-2 pr-1.5 shadow-[0_10px_30px_rgba(0,0,0,0.45)] backdrop-blur-xl">
        {/* The mode cycle: the reference's "left button", with a pip when it is not the default. */}
        <button
          type="button"
          data-testid="mobile-player-mode"
          aria-label={t(PLAY_MODE_LABEL_KEYS[playMode])}
          onClick={onCycleMode}
          className="m-press relative flex h-11 w-11 flex-none flex-col items-center justify-center rounded-full text-[var(--m-ink-2)]"
        >
          {MODE_ICONS[playMode]}
          {playMode !== "one" && (
            <span aria-hidden="true" className="absolute bottom-[9px] h-[3px] w-[3px] rounded-full bg-[var(--m-gold)]" />
          )}
        </button>
        {/* One area: artwork, name, meta and the progress rail. Tapping it opens the full player. */}
        <button type="button" data-testid="mobile-player-open" onClick={onOpen} aria-label={t("mobile_player_open")} className="m-press flex min-h-[46px] min-w-0 flex-1 items-center gap-2.5 px-0.5 text-left">
          <span aria-hidden="true" className="relative h-10 w-10 flex-none overflow-hidden rounded-[13px] ring-1 ring-[rgba(232,232,255,0.14)]" style={{ background: accent }}>
            {/* The active skin's cover, over the category colour while it loads — the same resolution the tiles use. */}
            <GenreCover genreId={genre.id} className="h-full w-full object-cover" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-semibold leading-tight">{genre.name}</span>
            <span className="relative mt-1.5 block h-[3px] w-full overflow-hidden rounded-full bg-[rgba(232,232,255,0.14)]">
              <span ref={progressRef} aria-hidden="true" className="absolute inset-y-0 left-0 w-0 rounded-full bg-[var(--m-gold)]" />
            </span>
            <span className="m-mono mt-1 block truncate text-[9px] leading-none tracking-[0.14em] text-[var(--m-ink-3)]">
              {/* The engine's tempo when there is one, the genre's own default before that. */}
              <span ref={tempoRef}>{genre.default_bpm}</span> BPM · {genre.category}
            </span>
          </span>
          <ChevronRight className="h-4 w-4 flex-none text-[var(--m-ink-3)]" />
        </button>
        {/*
          Play/pause: the glyph is the signal.
          Deliberately *not* an accent-filled circle — see the file header. Still a 48 px tap target, with
          the press feedback coming from the shell's `.m-press` and nothing else.
        */}
        <button
          type="button"
          data-testid="mobile-player-toggle"
          aria-pressed={isPlaying}
          aria-label={isPlaying ? t("mobile_player_pause") : t("mobile_player_play")}
          onClick={onToggle}
          className="m-press flex h-12 w-11 flex-none items-center justify-center rounded-full text-[var(--m-ink)]"
        >
          {isPlaying ? (
            <Pause className="h-[18px] w-[18px]" fill="currentColor" />
          ) : (
            <Play className="ml-0.5 h-[18px] w-[18px]" fill="currentColor" />
          )}
        </button>
      </div>
    </div>
  );
}
