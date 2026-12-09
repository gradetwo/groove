import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AudioEngine, DrumKitType } from "../../audio/AudioEngine";
import type { useSequencerStore } from "../../features/sequencer/useSequencerStore";
import { useLanguage } from "../../i18n/LanguageContext";
import { getDefaultDrumKitForGenre } from "../../utils/trackUtils";
import { EmptyState } from "../../ui";
import { BookOpen, Headphones, X } from "lucide-react";
import { TrackInspector } from "./TrackInspector";
import { resolveTrackInsertForGenre } from "../../data/genreInsert";
import { bypassTrackInsert, isTrackInsertBypassed, type TrackInsertParams } from "../../data/trackInsert";
import type { MixTrackId } from "../../data/genreMix";
import { ChannelStrip } from "./ChannelStrip";
import { MasterStrip } from "./MasterStrip";
import { getTrackVisual } from "./trackVisuals";
import { followPeak, linearToMeterPosition, peakFromTimeDomain } from "./meterMath";
import { patternForExport } from "../../data/songFlatten";
export type ConsolePanelStore = Pick< ReturnType<typeof useSequencerStore>, "state" | "commit" | "commitCoalesced" >;
export interface ConsolePanelProps {
  engine: AudioEngine;
  store: ConsolePanelStore;
  drumKit?: DrumKitType;
  isPlaying?: boolean;
  onToggleTransport?: () => void;
  onOpenStudio?: () => void;
  onClose?: () => void;
  onOpenHelp?: () => void;
  variant?: "page" | "overlay";
}
interface TrackMeterRefs { left: React.MutableRefObject<HTMLDivElement | null>; right: React.MutableRefObject<HTMLDivElement | null>; }
const DEFAULT_TRACK_VOLUME = 0.8;
export const ConsolePanel: React.FC<ConsolePanelProps> = ({
  engine,
  store,
  drumKit,
  isPlaying: isPlayingProp,
  onToggleTransport,
  onOpenStudio,
  onClose,
  onOpenHelp,
  variant = "page",
}) => {
  const { t } = useLanguage();
  const { state: seqState, commit, commitCoalesced } = store;
  const { currentGenre, pattern, bpm, swing, timeSignature, resolution } = seqState;
  const tracks = useMemo(() => pattern.tracks.slice(0, 8), [pattern.tracks]);
  const [spatialEnabled, setSpatialEnabled] = useState(false);
  const [isDry, setIsDry] = useState(() => (typeof engine.isDryMode === "function" ? engine.isDryMode() : false));
  const lastActiveInsertsRef = useRef<Record<number, TrackInsertParams>>({});
  const [inspectedIdx, setInspectedIdx] = useState<number | undefined>(undefined);
  const inspected = inspectedIdx === undefined ? undefined : tracks[inspectedIdx];
  const insertForInspected =
    inspected === undefined
      ? undefined
      : (engine.getTrackInsert(inspectedIdx!) ??
        resolveTrackInsertForGenre(inspected.track_id, pattern.genre_id));
  const [localIsPlaying, setLocalIsPlaying] = useState(false);
  const [masterVolume, setMasterVolume] = useState(() => engine.getMasterVolume() ?? DEFAULT_TRACK_VOLUME);
  const effectiveDrumKit = drumKit ?? getDefaultDrumKitForGenre(currentGenre);
  const isPlaying = isPlayingProp ?? localIsPlaying;
  const trackCountRef = useRef(0);
  trackCountRef.current = tracks.length;
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const prevTracksRef = useRef<typeof tracks>([]);
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const masterMeterLeftRef = useRef<HTMLDivElement | null>(null);
  const masterMeterRightRef = useRef<HTMLDivElement | null>(null);
  const masterPeakRef = useRef({ left: 0, right: 0 });
  const trackPeakRef = useRef<number[]>([]);
  const trackAnalyserBuffersRef = useRef<Array<Uint8Array<ArrayBuffer> | null>>([]);
  const masterBuffersRef = useRef<{ left: Uint8Array<ArrayBuffer> | null; right: Uint8Array<ArrayBuffer> | null; }>({ left: null, right: null });
  const channelMeterRefs = useMemo<TrackMeterRefs[]>(
    () =>
      tracks.map(() => ({ left: { current: null as HTMLDivElement | null }, right: { current: null as HTMLDivElement | null } })),
    [tracks.length]
  );
  useEffect(() => {
    engine.enableTrackAnalysers(true);
    return () => {
      engine.enableTrackAnalysers(false);
      trackAnalyserBuffersRef.current = [];
    };
  }, [engine]);
  useEffect(() => {
    engine.setSpatialMode(spatialEnabled);
  }, [engine, spatialEnabled]);
  useEffect(() => {
    return () => {
      engine.setSpatialMode(false);
    };
  }, [engine]);
  useEffect(() => {
    if (typeof engine.setDryMode === "function") {
      engine.setDryMode(isDry);
    }
  }, [engine, isDry]);
  useEffect(() => {
    return () => {
      if (typeof engine.setDryMode === "function") {
        engine.setDryMode(false);
      }
    };
  }, [engine]);
  useEffect(() => {
    engine.setBpm(bpm);
    engine.setSwing(swing / 100);
    engine.setTimeSignature(timeSignature);
    engine.setResolution(resolution);
  }, [engine, bpm, swing, timeSignature, resolution]);
  useEffect(() => {
    engine.setMetronome(seqState.isMetronome);
    engine.setCountIn(seqState.isCountIn);
  }, [engine, seqState.isMetronome, seqState.isCountIn]);
  useEffect(() => {
    const prev = prevTracksRef.current;
    for (let trackIdx = 0; trackIdx < tracks.length; trackIdx++) {
      const track = tracks[trackIdx];
      if (prev[trackIdx] === track) continue;
      engine.setTrackState(trackIdx, {
        mute: Boolean(track.mute),
        solo: Boolean(track.solo),
        volume: track.volume ?? DEFAULT_TRACK_VOLUME,
        pan: track.pan ?? 0,
        sendA: track.sendA ?? 0,
        sendB: track.sendB ?? 0,
        phaseInvert: Boolean(track.phaseInvert),
      });
    }
    prevTracksRef.current = tracks;
  }, [engine, tracks]);
  useEffect(() => {
    engine.setDrumKit(effectiveDrumKit);
  }, [engine, effectiveDrumKit]);
  useEffect(() => {
    engine.setMasterVolume(masterVolume);
  }, [engine, masterVolume]);
  useEffect(() => {
    if (isPlayingProp !== undefined || typeof setInterval === "undefined") return;
    const id = setInterval(() => { if (typeof document !== "undefined" && document.hidden) return; setLocalIsPlaying(engine.getIsPlaying()); }, 200);
    return () => clearInterval(id);
  }, [engine, isPlayingProp]);
  useEffect(() => {
    if (typeof requestAnimationFrame === "undefined") return;
    let rafId = 0;
    let stopped = false;
    const readAnalyser = (
      analyser: AnalyserNode | null | undefined,
      key: "left" | "right"
    ): number => {
      if (!analyser) return 0;
      const size = analyser.fftSize || analyser.frequencyBinCount || 2048;
      let buffer = masterBuffersRef.current[key];
      if (!buffer || buffer.length !== size) {
        buffer = new Uint8Array(new ArrayBuffer(size));
        masterBuffersRef.current[key] = buffer;
      }
      analyser.getByteTimeDomainData(buffer);
      return peakFromTimeDomain(buffer);
    };
    let lastMasterL = -1;
    let lastMasterR = -1;
    const lastChannelPos: number[] = [];
    const applyLevel = (element: HTMLDivElement | null, pos: number) => {
      if (!element) return;
      element.style.transform = `scaleY(${pos.toFixed(4)})`;
    };
    let lastNow = 0;
    const frame = (now: number) => {
      if (stopped) return;
      if (typeof document !== "undefined" && document.hidden) {
        rafId = 0;
        return;
      }
      if (now - lastNow < 26) {
        rafId = requestAnimationFrame(frame);
        return;
      }
      lastNow = now;
      const playing = isPlayingRef.current;
      let anyActive = playing;
      const stereo = engine.getStereoAnalysers();
      const peakLeft = playing ? readAnalyser(stereo?.left, "left") : 0;
      const peakRight = playing ? readAnalyser(stereo?.right, "right") : 0;
      masterPeakRef.current.left = followPeak(masterPeakRef.current.left, peakLeft);
      masterPeakRef.current.right = followPeak(masterPeakRef.current.right, peakRight);
      if (masterPeakRef.current.left < 0.0005) masterPeakRef.current.left = 0;
      if (masterPeakRef.current.right < 0.0005) masterPeakRef.current.right = 0;
      if (masterPeakRef.current.left > 0 || masterPeakRef.current.right > 0) anyActive = true;
      const mPosL = Math.round(linearToMeterPosition(masterPeakRef.current.left) * 1000) / 1000;
      const mPosR = Math.round(linearToMeterPosition(masterPeakRef.current.right) * 1000) / 1000;
      if (mPosL !== lastMasterL) { lastMasterL = mPosL; applyLevel(masterMeterLeftRef.current, mPosL); }
      if (mPosR !== lastMasterR) { lastMasterR = mPosR; applyLevel(masterMeterRightRef.current, mPosR); }
      const channelCount = trackCountRef.current;
      for (let trackIdx = 0; trackIdx < channelCount; trackIdx += 1) {
        const refs = channelMeterRefs[trackIdx];
        if (!refs) continue;
        let samplePeak = 0;
        if (playing) {
          const channelAnalyser = engine.getTrackAnalyser(trackIdx);
          if (channelAnalyser) {
            const size = channelAnalyser.fftSize || 256;
            let buffer = trackAnalyserBuffersRef.current[trackIdx];
            if (!buffer || buffer.length !== size) {
              buffer = new Uint8Array(new ArrayBuffer(size));
              trackAnalyserBuffersRef.current[trackIdx] = buffer;
            }
            channelAnalyser.getByteTimeDomainData(buffer);
            samplePeak = peakFromTimeDomain(buffer);
          }
        }
        let peak = followPeak(trackPeakRef.current[trackIdx] ?? 0, samplePeak);
        if (peak < 0.0005) peak = 0;
        trackPeakRef.current[trackIdx] = peak;
        if (peak > 0) anyActive = true;
        const pos = Math.round(linearToMeterPosition(peak) * 1000) / 1000;
        if (pos !== lastChannelPos[trackIdx]) {
          lastChannelPos[trackIdx] = pos;
          applyLevel(refs.left.current, pos);
          applyLevel(refs.right.current, pos);
        }
      }
      if (anyActive) {
        rafId = requestAnimationFrame(frame);
      }
    };
    const handleVisibility = () => {
      if (stopped) return;
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else if (isPlayingRef.current && !rafId) {
        rafId = requestAnimationFrame(frame);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    rafId = requestAnimationFrame(frame);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      cancelAnimationFrame(rafId);
    };
  }, [engine, channelMeterRefs, isPlaying]);
  const handleVolumeChange = useCallback(
    (trackIdx: number, volume: number) =>
      commitCoalesced({ type: "SET_VOLUME", trackIdx, volume }, `console:volume:${trackIdx}`),
    [commitCoalesced]
  );
  const handlePanChange = useCallback(
    (trackIdx: number, pan: number) =>
      commitCoalesced({ type: "SET_TRACK_PAN", trackIdx, pan }, `console:pan:${trackIdx}`),
    [commitCoalesced]
  );
  const handleSendAChange = useCallback(
    (trackIdx: number, sendA: number) =>
      commitCoalesced({ type: "SET_TRACK_SENDS", trackIdx, sendA }, `console:sendA:${trackIdx}`),
    [commitCoalesced]
  );
  const handleSendBChange = useCallback(
    (trackIdx: number, sendB: number) =>
      commitCoalesced({ type: "SET_TRACK_SENDS", trackIdx, sendB }, `console:sendB:${trackIdx}`),
    [commitCoalesced]
  );
  const handleToggleMute = useCallback(
    (trackIdx: number) => commit({ type: "TOGGLE_MUTE", trackIdx }),
    [commit]
  );
  const handleToggleSolo = useCallback(
    (trackIdx: number) => commit({ type: "TOGGLE_SOLO", trackIdx }),
    [commit]
  );
  const handleTogglePhase = useCallback(
    (trackIdx: number) => commit({ type: "TOGGLE_PHASE_INVERT", trackIdx }),
    [commit]
  );
  const handleToggleBypass = useCallback(
    (trackIdx: number) => {
      const track = tracksRef.current[trackIdx];
      if (!track) return;
      const currentInsert =
        track.insert ??
        engine.getTrackInsert?.(trackIdx) ??
        resolveTrackInsertForGenre(track.track_id, pattern.genre_id);
      const bypassed = isTrackInsertBypassed(currentInsert);
      if (bypassed) {
        const restored =
          lastActiveInsertsRef.current[trackIdx] ??
          resolveTrackInsertForGenre(track.track_id, pattern.genre_id);
        commit({ type: "REPLACE_TRACK_INSERT", trackIdx, insert: restored });
      } else {
        lastActiveInsertsRef.current[trackIdx] = currentInsert;
        commit({ type: "SET_TRACK_INSERT", trackIdx, patch: bypassTrackInsert() });
      }
    },
    [engine, pattern.genre_id, commit]
  );
  const handleToggleTransport = useCallback(() => {
    if (onToggleTransport) {
      onToggleTransport();
      return;
    }
    if (engine.getIsPlaying()) {
      engine.stop();
      setLocalIsPlaying(false);
      return;
    }
    Promise.resolve(engine.play())
      .then(() => setLocalIsPlaying(true))
      .catch(() => setLocalIsPlaying(false));
  }, [engine, onToggleTransport]);
  const anySolo = tracks.some((track) => Boolean(track.solo));
  const isOverlay = variant === "overlay";
  return (
    <div data-testid="hardware-console" data-console-variant={variant} className={ isOverlay ? "mx-auto w-full max-w-[1680px] space-y-4 px-3 pb-6 pt-3 sm:px-5" : "mx-auto w-full max-w-[1680px] px-3 py-5 sm:px-6 space-y-4" }>
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-3">
        <div className="space-y-0.5">
          <h1 className="font-['Space_Grotesk'] text-lg font-bold text-text sm:text-xl">{t("console_title")}</h1>
          <p className="text-[11px] text-text-sub sm:text-xs">{isOverlay ? t("console_float_shared_hint") : t("console_subtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="rounded-lg border border-line bg-panel2 px-2.5 py-1 font-['JetBrains_Mono'] text-[10px] text-text-sub">
            {t("console_channel_count", { count: tracks.length })}
          </span>
          {isOverlay && (
            <span className="hidden rounded-lg border border-line bg-panel2 px-2.5 py-1 font-['JetBrains_Mono'] text-[10px] text-text-dim md:inline">{t("console_float_esc_hint")}</span>
          )}
          <button
            type="button"
            data-testid="console-spatial-toggle"
            onClick={() => setSpatialEnabled((prev) => !prev)}
            aria-pressed={spatialEnabled}
            title={t("console_spatial_hint")}
            className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] transition-colors ${
              spatialEnabled
                ? "border-accent/60 bg-accent/15 text-accent"
                : "border-line bg-panel2 text-text-sub hover:border-accent/50 hover:text-accent"
            }`}
          >
            <Headphones className="h-3.5 w-3.5" />
            <span>{t("console_spatial_toggle")}</span>
          </button>
          {/* Dry / Wet Audition Toggle (A/B comparison) */}
          <div className="flex items-center rounded-lg border border-line bg-panel2 p-0.5" role="group" aria-label={t("console_dry_toggle")}>
            <button
              type="button"
              data-testid="console-dry-btn"
              onClick={() => setIsDry(true)}
              aria-pressed={isDry}
              title={t("console_dry_hint")}
              className={`rounded-md px-2.5 py-1 font-['JetBrains_Mono'] text-[11px] font-bold transition-colors ${
                isDry
                  ? "border border-amber-400/50 bg-amber-500/25 text-amber-300 shadow-sm"
                  : "text-text-sub hover:text-text"
              }`}
            >
              {t("console_dry")}
            </button>
            <button
              type="button"
              data-testid="console-wet-btn"
              onClick={() => setIsDry(false)}
              aria-pressed={!isDry}
              title={t("console_wet_hint")}
              className={`rounded-md px-2.5 py-1 font-['JetBrains_Mono'] text-[11px] font-bold transition-colors ${
                !isDry
                  ? "border border-accent/50 bg-accent/25 text-accent shadow-sm"
                  : "text-text-sub hover:text-text"
              }`}
            >
              {t("console_wet")}
            </button>
          </div>
          {onOpenStudio && (
            <button type="button" onClick={onOpenStudio} className="rounded-lg border border-line bg-panel2 px-3 py-1.5 text-[11px] text-text-sub transition-colors hover:border-accent/50 hover:text-accent">
              {t("console_open_studio")}
            </button>
          )}
          {onOpenHelp && (
            <button
              type="button"
              data-testid="console-help-button"
              onClick={onOpenHelp}
              title={t("console_guide_btn")}
              className="flex items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/10 px-3 py-1.5 text-[11px] text-accent transition-colors hover:bg-accent/20"
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span>{t("console_guide_btn")}</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              data-testid="console-close"
              onClick={onClose}
              aria-label={t("console_float_close")}
              title={t("console_float_close")}
              className="flex items-center gap-1.5 rounded-lg border border-line bg-panel2 px-3 py-1.5 text-[11px] text-text-sub transition-colors hover:border-accent/50 hover:text-accent"
            >
              <X className="h-3.5 w-3.5" />
              <span>{t("console_float_close")}</span>
            </button>
          )}
        </div>
      </header>
      {tracks.length === 0 ? (
        <EmptyState icon={<span className="font-['JetBrains_Mono'] text-lg">▮▮</span>} title={t("console_empty_title")} description={t("console_empty_desc")} />
      ) : (
        <div className="w-full overflow-x-auto pb-4" data-testid="console-desk-scroll">
          <div className="flex min-w-max items-stretch gap-2.5">
            {tracks.map((track, trackIdx) => {
              const visual = getTrackVisual(track.track_id, trackIdx);
              const trackInsert =
                track.insert ??
                engine.getTrackInsert?.(trackIdx) ??
                resolveTrackInsertForGenre(track.track_id, pattern.genre_id);
              const isBypassed = isDry || isTrackInsertBypassed(trackInsert);
              return (
                <ChannelStrip
                  key={`${track.track_id}-${trackIdx}`}
                  trackIdx={trackIdx}
                  name={track.name || visual.label}
                  color={visual.color}
                  volume={track.volume ?? DEFAULT_TRACK_VOLUME}
                  pan={track.pan ?? 0}
                  sendA={track.sendA ?? 0}
                  sendB={track.sendB ?? 0}
                  isMute={Boolean(track.mute)}
                  isSolo={Boolean(track.solo)}
                  isSilenced={Boolean(track.mute) || (anySolo && !track.solo)}
                  t={t}
                  meterLeftRef={channelMeterRefs[trackIdx].left}
                  meterRightRef={channelMeterRefs[trackIdx].right}
                  onVolumeChange={handleVolumeChange}
                  onPanChange={handlePanChange}
                  onSendAChange={handleSendAChange}
                  onSendBChange={handleSendBChange}
                  onToggleMute={handleToggleMute}
                  onToggleSolo={handleToggleSolo}
                  isPhaseInverted={Boolean(track.phaseInvert)}
                  onTogglePhase={handleTogglePhase}
                  onOpenInspector={setInspectedIdx}
                  isBypassed={isBypassed}
                  onToggleBypass={handleToggleBypass}
                />
              );
            })}
            <MasterStrip volume={masterVolume} isPlaying={isPlaying} t={t} meterLeftRef={masterMeterLeftRef} meterRightRef={masterMeterRightRef} onVolumeChange={setMasterVolume} onToggleTransport={handleToggleTransport} />
          </div>
        </div>
      )}
      {/**
        * ⭐ **The insert chain, opened from a channel's own EQ button.**
        *
        * `TrackInspector` carries the signal-chain strip and the three curves that are computed from the live
        * parameters (`insertCurveViews`), and it had **no production reference at all** until this line — the panel was
        * built, tested and unreachable, which is why the Web could not change a track's EQ however complete the DSP
        * was. The chain it shows is the one the engine is running (`engine.getTrackInsert`) and the one the store
        * defaults to (`resolveTrackInsertForGenre`), which is the same resolver `SET_TRACK_INSERT` merges over — so
        * the panel and the audio cannot describe different chains.
        *
        * `selectedInsertTrackId` is the role, which is what `resolveTrackInsertForGenre` keys on; the inspector's own
        * `role` prop is typed to the mix roles, and a pattern track's `track_id` is exactly that union.
        */}
      {inspected !== undefined && (
        <TrackInspector
          role={inspected.track_id as MixTrackId}
          trackName={inspected.name}
          instrument={inspected.instrument}
          instrumentOptions={[]}
          insert={insertForInspected!}
          onChangeInsert={(patch) =>
            commit({ type: "SET_TRACK_INSERT", trackIdx: inspectedIdx!, patch })
          }
          onResetInsert={() =>
            commit({ type: "REPLACE_TRACK_INSERT", trackIdx: inspectedIdx!, insert: resolveTrackInsertForGenre(inspected.track_id, pattern.genre_id) })
          }
          onBypassInsert={() => handleToggleBypass(inspectedIdx!)}
          getGainReductionDb={() => engine.getTrackCompressorReductionDb(inspectedIdx!)}
          isPlaying={isPlaying}
          onInstrumentChange={(instrument) =>
            inspectedIdx !== undefined && commit({ type: "SET_TRACK_INSTRUMENT", trackIdx: inspectedIdx, instrument })
          }
          volume={inspected.volume ?? 0.8}
          pan={inspected.pan ?? 0}
          sendA={inspected.sendA ?? 0}
          sendB={inspected.sendB ?? 0}
          muted={inspected.mute === true}
          soloed={inspected.solo === true}
          onVolumeChange={(v) => handleVolumeChange(inspectedIdx!, v)}
          onPanChange={(v) => handlePanChange(inspectedIdx!, v)}
          onSendAChange={(v) => handleSendAChange(inspectedIdx!, v)}
          onSendBChange={(v) => handleSendBChange(inspectedIdx!, v)}
          onMuteToggle={() => handleToggleMute(inspectedIdx!)}
          onSoloToggle={() => handleToggleSolo(inspectedIdx!)}
          onClose={() => setInspectedIdx(undefined)}
        />
      )}
      {tracks.length > 0 && (
        <p className="text-[10px] leading-relaxed text-text-dim md:hidden">{t("console_small_screen_hint")}</p>
      )}
    </div>
  );
};
