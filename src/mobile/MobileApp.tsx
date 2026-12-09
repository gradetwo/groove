import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useLanguage } from "../i18n/LanguageContext";
import { useGenreAudition } from "../hooks/useGenreAudition";
import { auditionArrangementFor } from "./mobileGenreData";
import { MobileModuleTabBar } from "./MobileModuleTabBar";
import { MobilePlayerBar } from "./MobilePlayerBar";
import { MobileClipPlayer } from "./MobileClipPlayer";
import { useCoverWarmupBothSizes } from "../hooks/useCoverWarmup";
import { MOBILE_MODULE_PLAN_KEYS, usesClipPlayback, type MobileModule } from "./mobileModules";
import { GENRE_INDEX, loadGenre } from "./mobileGenreData";
import { GENRE_INDEX_MAP } from "../data/index/genresIndex";
import { nextGenreForMode, nextPlayMode, normalisePlayMode, type PlayMode } from "./vinyl/vinylMath";
import { nextClipToWarm } from "./clipPrefetch";
import type { VinylClock } from "./vinyl/VinylCanvas";
import "./mobile.css";
import "./skins/minimal.css";
import "./skins/comic.css";
import "./skins/soviet.css";
import "./skins/sovietYears.css";
import "./skins/pixel.css";
import "./skins/legacySkin.css";
import "./skins/panelSkin.css";
import "./legacyViews.css";
const MobileHomeScreen = React.lazy(() =>
  import("./screens/MobileHomeScreen").then((m) => ({ default: m.MobileHomeScreen }))
);
const MobileGenreDetailScreen = React.lazy(() =>
  import("./screens/MobileGenreDetailScreen").then((m) => ({ default: m.MobileGenreDetailScreen }))
);
const MobilePlayerScreen = React.lazy(() =>
  import("./screens/MobilePlayerScreen").then((m) => ({ default: m.MobilePlayerScreen }))
);
const MobileJamScreen = React.lazy(() =>
  import("./screens/MobileJamScreen").then((m) => ({ default: m.MobileJamScreen }))
);
const MobileChallengeScreen = React.lazy(() =>
  import("./screens/MobileChallengeScreen").then((m) => ({ default: m.MobileChallengeScreen }))
);
const MobileExploreScreen = React.lazy(() =>
  import("./screens/MobileExploreScreen").then((m) => ({ default: m.MobileExploreScreen }))
);
const MobileMoreScreen = React.lazy(() =>
  import("./screens/MobileMoreScreen").then((m) => ({ default: m.MobileMoreScreen }))
);
export const MOBILE_PLAY_MODE_KEY = "groove_mobile_play_mode";
const DEFAULT_MOBILE_GENRE = "chicago-house";
export interface MobileAppProps {
  module: MobileModule;
  mobilePlayer?: boolean;
  genreId?: string;
  onSelectModule: (module: MobileModule) => void;
  onOpenGenre?: (genreId: string) => void;
  onOpenJam?: (genreId: string) => void;
  onCloseGenre?: () => void;
  onOpenPlayer?: (genreId: string) => void;
  onCollapsePlayer?: () => void;
  onOpenSettings?: () => void;
  onOpenUpdates?: () => void;
  onOpenHelp?: () => void;
  onOpenSearch?: () => void;
}
export function MobileApp({
  module,
  mobilePlayer,
  genreId,
  onSelectModule,
  onOpenGenre,
  onOpenJam,
  onCloseGenre,
  onOpenPlayer,
  onCollapsePlayer,
  onOpenSettings,
  onOpenUpdates,
  onOpenHelp,
  onOpenSearch,
}: MobileAppProps) {
  const { t } = useLanguage();
  const advanceRef = useRef<(() => void) | null>(null);
  const { playingGenreId, toggleAudition, stopAudition, readClock, applyPattern, setTempo, setSwingValue,
    startVinylScrub,
    stopVinylScrub,
    auditionTrack,
    setMetronome,
    readMetronome,
    readTempo } =
    useGenreAudition({
      onPatternEnd: () => advanceRef.current?.(),
      arrangement: auditionArrangementFor(
        genreId ? GENRE_INDEX.find((item) => item.id === genreId)?.category : undefined
      ),
      clips: false,
    });
  const [playMode, setPlayMode] = useState<PlayMode>(() => {
    try {
      return normalisePlayMode(localStorage.getItem(MOBILE_PLAY_MODE_KEY));
    } catch {
      return "one";
    }
  });
  const cyclePlayMode = useCallback(() => {
    setPlayMode((current) => {
      const next = nextPlayMode(current);
      try {
        localStorage.setItem(MOBILE_PLAY_MODE_KEY, next);
      } catch {
        /* private mode: the mode simply does not persist */
      }
      return next;
    });
  }, []);
  const clipMode = usesClipPlayback(module);
  const [clipGenreId, setClipGenreId] = useState<string | null>(null);
  const [clipFailed, setClipFailed] = useState(false);
  const [clipFailure, setClipFailure] = useState<string | null>(null);
  const clipAudioRef = useRef<HTMLAudioElement | null>(null);
  const stopClipAudio = useCallback(() => {
    if (clipAudioRef.current) {
      clipAudioRef.current.pause();
      clipAudioRef.current.currentTime = 0;
    }
  }, []);
  useEffect(() => {
    if (!clipMode && clipGenreId) {
      stopClipAudio();
      setClipGenreId(null);
    } else if (clipMode && playingGenreId) {
      stopAudition();
    }
  }, [clipMode, clipGenreId, playingGenreId, stopAudition, stopClipAudio]);
  const onClipPlayFailed = useCallback((reason: string) => {
    setClipGenreId(null);
    setClipFailed(true);
    setClipFailure(reason);
  }, []);
  useEffect(() => {
    if (!clipGenreId) return;
    setClipFailed(false);
    setClipFailure(null);
  }, [clipGenreId]);
  useEffect(() => () => { stopAudition(); stopClipAudio(); }, [stopAudition, stopClipAudio]);
  const activeGenreId = clipMode ? clipGenreId : playingGenreId;
  const skip = useCallback(
    (direction: 1 | -1) => {
      const from = activeGenreId ?? genreId ?? DEFAULT_MOBILE_GENRE;
      if (!from) return;
      const nextId = nextGenreForMode(playMode, from, GENRE_INDEX, direction);
      if (clipMode) {
        stopAudition();
        stopClipAudio();
        setClipGenreId(nextId);
      } else {
        stopClipAudio();
        setClipGenreId(null);
        stopAudition();
        void loadGenre(nextId).then((record) => {
          if (record) void toggleAudition(record);
        });
      }
      if (mobilePlayer) onOpenPlayer?.(nextId);
    },
    [activeGenreId, clipMode, genreId, mobilePlayer, onOpenPlayer, playMode, stopAudition, stopClipAudio, toggleAudition]
  );
  useEffect(() => {
    advanceRef.current =
      playMode === "one"
        ? null
        : () => {
            skip(1);
          };
    return () => {
      advanceRef.current = null;
    };
  }, [playMode, skip]);
  const playGenreInPlayer = useCallback(
    (id: string) => {
      if (clipMode) {
        if (clipGenreId === id) return;
        stopAudition();
        stopClipAudio();
        setClipGenreId(id);
      } else {
        if (playingGenreId === id) return;
        stopClipAudio();
        setClipGenreId(null);
        stopAudition();
        void loadGenre(id).then((record) => {
          if (record) void toggleAudition(record);
        });
      }
      onOpenPlayer?.(id);
    },
    [clipMode, clipGenreId, onOpenPlayer, playingGenreId, stopAudition, stopClipAudio, toggleAudition]
  );
  const handleToggleAudition = useCallback(
    (id: string) => {
      if (clipMode) {
        stopAudition();
        if (clipGenreId === id) {
          stopClipAudio();
          setClipGenreId(null);
        } else {
          stopClipAudio();
          setClipGenreId(id);
        }
        return;
      }
      stopClipAudio();
      setClipGenreId(null);
      if (playingGenreId === id) {
        stopAudition();
        return;
      }
      void loadGenre(id).then((record) => {
        if (record) void toggleAudition(record);
      });
    },
    [clipMode, clipGenreId, playingGenreId, stopAudition, stopClipAudio, toggleAudition]
  );
  const openGenreAndPlay = useCallback(
    (id: string) => {
      if (clipMode) {
        stopAudition();
        if (clipGenreId !== id) {
          stopClipAudio();
          setClipGenreId(id);
        }
      } else {
        stopClipAudio();
        setClipGenreId(null);
        if (playingGenreId !== id) handleToggleAudition(id);
      }
      onOpenGenre?.(id);
    },
    [clipMode, clipGenreId, handleToggleAudition, onOpenGenre, playingGenreId, stopAudition, stopClipAudio]
  );
  const isPlayer = module === "home" && Boolean(mobilePlayer) && Boolean(genreId);
  const isDetail = module === "home" && Boolean(genreId) && !mobilePlayer;
  const defaultGenreId = genreId ?? activeGenreId ?? DEFAULT_MOBILE_GENRE;
  const lastBarGenreRef = useRef<string | null>(null);
  const barGenreId = activeGenreId ?? lastBarGenreRef.current ?? defaultGenreId;
  lastBarGenreRef.current = barGenreId;
  useCoverWarmupBothSizes(barGenreId);
  const barIsPlaying = clipMode
    ? Boolean(clipGenreId) && clipGenreId === barGenreId
    : Boolean(playingGenreId) && playingGenreId === barGenreId;
  const readClipClock = useCallback((): VinylClock | null => {
    const audio = clipAudioRef.current;
    if (!audio || audio.paused || !clipGenreId) return null;
    const currentGenre = GENRE_INDEX_MAP[clipGenreId];
    const bpm = currentGenre?.default_bpm ?? 120;
    const stepDuration = 15 / bpm;
    const totalStepsElapsed = audio.currentTime / stepDuration;
    const step = Math.floor(totalStepsElapsed);
    const fraction = Math.min(1, Math.max(0, totalStepsElapsed - step));
    return { step, fraction };
  }, [clipGenreId]);
  const currentReadClock = useCallback((): VinylClock | null => (clipMode && clipGenreId ? readClipClock() : readClock()), [clipMode, clipGenreId, readClipClock, readClock]);
  const currentReadTempo = useCallback((): number | null => (clipMode && clipGenreId ? (GENRE_INDEX_MAP[clipGenreId]?.default_bpm ?? 120) : readTempo()), [clipMode, clipGenreId, readTempo]);
  const showPlayerBar = module === "home" && !isPlayer;
  const showTabBar = !isPlayer && !isDetail;
  const showShellHeader = !isPlayer && !isDetail;
  return (
    <div className="mobile-root relative min-h-[100dvh] w-full" data-surface="phone" data-testid="mobile-shell" data-module={module}>
      {/* Scroll container: the bar is fixed, so the content reserves its height plus the safe area. */}
      <main
        className={`relative z-10 mx-auto w-full max-w-[432px] ${
          module === "jam" && showTabBar ? "h-[100dvh] overflow-hidden" : "min-h-[100dvh]"
        }`}
        style={{ paddingBottom: showTabBar ? "calc(130px + env(safe-area-inset-bottom))" : isDetail ? "calc(84px + env(safe-area-inset-bottom))" : "calc(72px + env(safe-area-inset-bottom))" }}
      >
        {showShellHeader && (
          <header className="flex items-center justify-between px-4 pt-4 pb-1">
            <div className="flex items-baseline gap-2">
              <span className="m-mono text-[12px] font-bold tracking-[0.24em] text-[var(--m-gold)]"> GROOVE </span>
              <span className="text-[10px] tracking-[0.1em] text-[var(--m-ink-2)]">{t("mobile_shell_title")}</span>
            </div>
          </header>
        )}
        <Suspense fallback={ <div className="px-4 py-6 text-[12px] text-[var(--m-ink-3)]" data-testid="mobile-shell-loading"> … </div> }>
          {isPlayer ? (
            <MobilePlayerScreen
              genreId={genreId!}
              isPlaying={clipMode ? clipGenreId === genreId : playingGenreId === genreId}
              playFailed={clipMode && clipFailed}
              playFailure={clipFailure}
              playMode={playMode}
              readClock={currentReadClock}
              onTogglePlay={(id: string) => handleToggleAudition(id)}
              onPlayGenre={playGenreInPlayer}
              onCycleMode={cyclePlayMode}
              onSkip={skip}
              onTempo={setTempo}
              onScrubSound={startVinylScrub}
              onScrubSoundEnd={stopVinylScrub}
              onCollapse={() => onCollapsePlayer?.()}
              onOpenDetail={(id) => onOpenGenre?.(id)}
            />
          ) : isDetail ? (
            <MobileGenreDetailScreen genreId={genreId} isPlaying={playingGenreId === genreId} onBack={() => onCloseGenre?.()} onOpenGenre={(id) => onOpenGenre?.(id)} />
          ) : module === "jam" ? (
            <MobileJamScreen
              genreId={genreId}
              isPlaying={Boolean(playingGenreId) && playingGenreId === (genreId ?? playingGenreId)}
              readClock={readClock}
              onTogglePlay={handleToggleAudition}
              onApplyPattern={applyPattern}
              onTempo={setTempo}
              onSwing={setSwingValue}
              onAuditionTrack={auditionTrack}
              onMetronome={setMetronome}
              metronome={readMetronome()}
            />
          ) : module === "challenge" ? (
            <MobileChallengeScreen isPlaying={clipMode ? Boolean(clipGenreId) : Boolean(playingGenreId)} onTogglePlay={(id: string) => handleToggleAudition(id)} onOpenGenre={(id) => onOpenGenre?.(id)} />
          ) : module === "explore" ? (
            <MobileExploreScreen genreId={genreId} isPlaying={Boolean(playingGenreId)} onTogglePlay={handleToggleAudition} onApplyPattern={applyPattern} />
          ) : module === "more" ? (
            <MobileMoreScreen onOpenSettings={() => onOpenSettings?.()} onOpenUpdates={() => onOpenUpdates?.()} onOpenHelp={() => onOpenHelp?.()} onOpenSearch={() => onOpenSearch?.()} />
          ) : module === "home" ? (
            <MobileHomeScreen playingGenreId={clipMode ? null : playingGenreId} onSelectGenre={openGenreAndPlay} />
          ) : (
            <ModulePlaceholder module={module} />
          )}
        </Suspense>
      </main>
      {/* ⭐ The clip slot: on modules but jam and explore, the sound comes from the rendered clip. */}
      {clipMode && clipGenreId && (
        <div className="px-4 pb-2" data-testid="mobile-clip-bar-slot">
          <MobileClipPlayer
            genreId={clipGenreId}
            upNextGenreId={nextClipToWarm(playMode, clipGenreId, GENRE_INDEX)}
            autoPlay
            onPlayFailed={onClipPlayFailed}
            onAudioRef={(el) => {
              clipAudioRef.current = el;
            }}
            onEnded={() => {
              if (playMode === "one") {
                if (clipAudioRef.current) {
                  clipAudioRef.current.currentTime = 0;
                  void clipAudioRef.current.play().catch(() => {});
                }
              } else {
                advanceRef.current?.();
              }
            }}
          />
        </div>
      )}
      {/* The bar sits above the tab bar; the content above reserves room for both. */}
      {showPlayerBar && (
        <MobilePlayerBar
          genreId={barGenreId}
          isPlaying={barIsPlaying}
          aboveTabBar={showTabBar}
          playMode={playMode}
          onToggle={() => handleToggleAudition(barGenreId)}
          onCycleMode={cyclePlayMode}
          onOpen={() => onOpenPlayer?.(barGenreId)}
          readClock={currentReadClock}
          readTempo={currentReadTempo}
        />
      )}
      {showTabBar && <MobileModuleTabBar active={module} onSelect={onSelectModule} />}
    </div>
  );
}
function ModulePlaceholder({ module }: { module: MobileModule }) {
  const { t } = useLanguage();
  return (
    <section className="m-rise px-4 pt-2" data-testid={`mobile-module-${module}-placeholder`}>
      <h1 className="text-[22px] font-bold leading-none">{t(`mobile_module_${module}`)}</h1>
      <div className="mt-4 rounded-2xl border border-[var(--m-line)] bg-[var(--m-card)] p-4">
        <p className="m-mono text-[10px] uppercase tracking-[0.24em] text-[var(--m-gold)]">{t("mobile_module_building")}</p>
        <p className="mt-2 text-[13px] leading-relaxed text-[var(--m-ink-2)]">{t(MOBILE_MODULE_PLAN_KEYS[module])}</p>
      </div>
    </section>
  );
}
