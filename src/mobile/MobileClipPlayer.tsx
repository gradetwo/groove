import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../i18n/LanguageContext";
import { clipForGenre, readClipManifest, staleClips, type GenreClip } from "../data/genreClips";
import { ClipPrefetch, prefetchClipForGenre, whenIdle } from "./clipPrefetch";
export { ClipPrefetch, type ClipPrefetchOptions } from "./clipPrefetch";
const RATES = [0.75, 1, 1.25] as const;
export interface MobileClipPlayerProps {
  genreId: string;
  upNextGenreId?: string | null;
  compareGenreId?: string;
  autoPlay?: boolean;
  onAudioRef?: (audio: HTMLAudioElement | null) => void;
  onEnded?: () => void;
  onPlayFailed?: (reason: string) => void;
}
export function MobileClipPlayer({
  genreId,
  upNextGenreId,
  compareGenreId,
  autoPlay = false,
  onAudioRef,
  onEnded,
  onPlayFailed,
}: MobileClipPlayerProps): React.ReactElement {
  const { t } = useLanguage();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const refusedPlayFor = useRef<string | null>(null);
  const [clips, setClips] = useState<GenreClip[] | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState<number>(1);
  const [comparing, setComparing] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const base = (import.meta.env?.BASE_URL ?? "/").replace(/\/+$/, "");
    fetch(`${base}/genre-clips.json`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((raw) => {
        if (cancelled) return;
        const manifest = readClipManifest(raw);
        setClips(manifest.clips);
        if (manifest.clips.length === 0) setUnavailable(manifest.emptyReason ?? "the manifest lists no clips");
      })
      .catch((error: unknown) => {
        if (!cancelled) setUnavailable(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const genreIds = useMemo(
    () => (comparing && compareGenreId ? [genreId, compareGenreId] : [genreId]),
    [comparing, compareGenreId, genreId]
  );
  const clip = useMemo(() => (clips ? clipForGenre({ clips }, genreIds[0]!) : undefined), [clips, genreIds]);
  const prefetch = ClipPrefetch.forApp();
  const [cachedUrl, setCachedUrl] = useState<string | undefined>(undefined);
  const [position, setPosition] = useState<{ url: string; current: number; duration: number }>({ url: "", current: 0, duration: 0 });
  const railUrl = clip?.url ?? "";
  const railCurrent = position.url === railUrl ? position.current : 0;
  const railDuration =
    position.url === railUrl && position.duration > 0 && Number.isFinite(position.duration) ? position.duration : 0;
  const railRatio = railDuration ? Math.min(1, Math.max(0, railCurrent / railDuration)) : 0;
  const readPosition = useCallback((audio: HTMLAudioElement, url: string) => {
    setPosition({ url, current: audio.currentTime, duration: audio.duration });
  }, []);
  const seekToRatio = useCallback((audio: HTMLAudioElement, next: number, url: string) => {
    const total = audio.duration > 0 && Number.isFinite(audio.duration) ? audio.duration : 0;
    if (!total) return;
    audio.currentTime = Math.min(total, Math.max(0, next * total));
    setPosition({ url, current: audio.currentTime, duration: total });
  }, []);
  useEffect(() => {
    if (!clip) return;
    let cancelled = false;
    const cancelIdle = whenIdle(() => {
      const element = audioRef.current;
      void prefetch.load(clip.url, { element, url: clip.url }).then((objectUrl) => {
        if (!objectUrl) return;
        if (cancelled) {
          prefetch.release(clip.url);
          return;
        }
        const current = audioRef.current;
        if (current && current.networkState === HTMLMediaElement.NETWORK_LOADING) {
          prefetch.release(clip.url, current.src);
          return;
        }
        setCachedUrl(objectUrl);
      });
    });
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [clip, prefetch]);
  useEffect(() => () => setCachedUrl(undefined), [prefetch, clip]);
  useEffect(() => {
    if (!upNextGenreId || !clips || upNextGenreId === genreId) return;
    return prefetchClipForGenre({ clips }, upNextGenreId);
  }, [upNextGenreId, genreId, clips]);
  useEffect(() => {
    onAudioRef?.(audioRef.current);
    return () => {
      onAudioRef?.(null);
    };
  }, [onAudioRef, clip]);
  useEffect(() => {
    return () => {
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
      }
    };
  }, [clip]);
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.playbackRate = rate;
    audio.preservesPitch = false;
    (audio as HTMLAudioElement & { mozPreservesPitch?: boolean }).mozPreservesPitch = false;
    (audio as HTMLAudioElement & { webkitPreservesPitch?: boolean }).webkitPreservesPitch = false;
  }, [rate, clip]);
  const reportRefused = useCallback(
    (audio: HTMLAudioElement) => {
      setPlaying(false);
      const url = clip?.url ?? "";
      if (refusedPlayFor.current === url) return;
      refusedPlayFor.current = url;
      onPlayFailed?.(audio.error ? `the clip could not be loaded (code ${audio.error.code})` : "the browser refused to start playback");
    },
    [clip, onPlayFailed]
  );
  useEffect(() => {
    if (!autoPlay) return;
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
    setPosition({ url: clip?.url ?? "", current: 0, duration: audio.duration });
    void audio.play().then(() => setPlaying(true)).catch(() => reportRefused(audio));
  }, [autoPlay, clip, reportRefused]);
  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      void audio.play().then(() => setPlaying(true)).catch(() => reportRefused(audio));
    } else {
      audio.pause();
      setPlaying(false);
    }
  }, [reportRefused]);
  if (unavailable && !clips) {
    return (
      <p data-testid="mobile-clip-missing" className="m-note px-1 py-2 text-[11px] opacity-70">{t("mobile_clip_missing")} — {unavailable}</p>
    );
  }
  if (!clips) {
    return (
      <p data-testid="mobile-clip-loading" className="m-note px-1 py-2 text-[11px] opacity-70"> … </p>
    );
  }
  if (!clip) {
    return (
      <p data-testid="mobile-clip-missing" className="m-note px-1 py-2 text-[11px] opacity-70">
        {t("mobile_clip_missing")} — {unavailable ?? `no clip for ${genreIds[0]}`}
      </p>
    );
  }
  const label = comparing && compareGenreId ? `${genreId} ↔ ${compareGenreId}` : genreId;
  return (
    <div data-testid="mobile-clip-player" className="flex items-center gap-2 px-1 py-2">
      <audio
        onTimeUpdate={(event) => readPosition(event.currentTarget, railUrl)}
        onLoadedMetadata={(event) => readPosition(event.currentTarget, railUrl)}
        ref={audioRef}
        src={cachedUrl ?? clip.url}
        preload="none"
        onEnded={() => {
          setPlaying(false);
          onEnded?.();
        }}
      />
      <button
        type="button"
        data-testid="mobile-clip-play"
        aria-label={t("mobile_clip_play")}
        onClick={toggle}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded border border-[rgb(var(--m-line-2))] text-sm"
      >
        {playing ? "❚❚" : "▶"}
      </button>
      {RATES.map((option) => (
        <button
          key={option}
          type="button"
          data-testid={`mobile-clip-speed-${String(option).replace(".", "_")}`}
          aria-pressed={rate === option}
          onClick={() => setRate(option)}
          className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded border text-[11px] ${
            rate === option ? "border-[rgb(var(--m-gold))] text-[rgb(var(--m-gold))]" : "border-[rgb(var(--m-line-2))] opacity-70"
          }`}
        >
          {option}×
        </button>
      ))}
      {compareGenreId && (
        <button
          type="button"
          data-testid="mobile-clip-compare"
          aria-pressed={comparing}
          onClick={() => setComparing((value) => !value)}
          className="inline-flex min-h-11 items-center justify-center rounded border border-[rgb(var(--m-line-2))] px-2 text-[11px]"
        >
          {t("mobile_clip_compare")}
        </button>
      )}
      <div
        role="progressbar"
        aria-label="clip position"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(railRatio * 100)}
        data-testid="mobile-clip-progress"
        tabIndex={0}
        className="relative h-11 min-w-[72px] flex-1 cursor-pointer"
        onClick={(event) => {
          const audio = audioRef.current;
          if (!audio) return;
          const rect = event.currentTarget.getBoundingClientRect();
          if (!rect.width) return;
          seekToRatio(audio, (event.clientX - rect.left) / rect.width, railUrl);
        }}
        onKeyDown={(event) => {
          const audio = audioRef.current;
          if (!audio) return;
          if (event.key === "ArrowLeft") { event.preventDefault(); seekToRatio(audio, railRatio - 0.05, railUrl); }
          else if (event.key === "ArrowRight") { event.preventDefault(); seekToRatio(audio, railRatio + 0.05, railUrl); }
          else if (event.key === "Home") { event.preventDefault(); seekToRatio(audio, 0, railUrl); }
          else if (event.key === "End") { event.preventDefault(); seekToRatio(audio, 1, railUrl); }
        }}
      >
        <div className="pointer-events-none absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded bg-[rgb(var(--m-line-2))]" />
        <div
          data-testid="mobile-clip-progress-fill"
          className="pointer-events-none absolute left-0 top-1/2 h-[3px] w-full origin-left -translate-y-1/2 rounded bg-[rgb(var(--m-gold))]"
          style={{ transform: `scaleX(${railRatio})` }}
        />
      </div>
      <span data-testid="mobile-clip-status" className="truncate text-[11px] opacity-70">{label} · {rate}× · {t("mobile_clip_pitch_note")}</span>
    </div>
  );
}
