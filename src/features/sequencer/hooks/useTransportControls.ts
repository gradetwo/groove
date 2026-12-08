import { useCallback, useRef, useState } from "react";
import { AudioEngine } from "../../../audio/AudioEngine";
import type { SequencerAction, SequencerState, StudioHistorySnapshot } from "../useSequencerStore";
import { triggerHaptic, HapticPatterns } from "../../../utils/haptics";
import { announcer } from "../../../platform/announcer";
import { useLanguage } from "../../../i18n/LanguageContext";
import { patternForSlot } from "../../../types/project";
import type { ClipSlot } from "../../../types/song";
import { playAudioLanes } from "../../../audio/audioLanePlayback";
import { appCatalogueRuntime } from "../../../data/sampleCatalogueRuntime";
import { sharedSamplerLoader } from "../../../audio/sharedSamplerLoader";
import { prepareSamplerLanes, standDownSamplerLanes, type SamplerLaneProgress } from "../../../audio/samplerLanePrepare";
import { reportSampledLaneProblems } from "../../../audio/sampledLanes";
import type { SampleAsset } from "../../../data/sampleCatalogue";
import { sharedSamplerLoaderBuilds } from "../../../audio/sharedSamplerLoader";
import { ledgerLanesOf, observingSamplerLoader, publishSamplerPlay, type SamplerLedgerAsset } from "../../../hooks/samplerPlayLedger";
import type { SequencerPattern } from "../../../types/genre";
export interface TransportRecordedLanes { start: (pattern: SequencerPattern) => void; stop: () => void; }
export interface UseTransportControlsOptions {
  arrangementSong?: () => { clips: Record<string, { tracks?: unknown[] } | undefined>; sections: Array<{ id?: string; slot?: string; bars?: number }>; boundaries?: number[]; bpm: number } | null;
  engineRef: React.MutableRefObject<AudioEngine | null>;
  seqStateRef: React.MutableRefObject<SequencerState>;
  isPlaying: boolean;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  setIsDrumsOnly: React.Dispatch<React.SetStateAction<boolean>>;
  clearPlayhead: () => void;
  commit: (action: SequencerAction, recordHistory?: boolean) => void;
  undo: () => StudioHistorySnapshot | null;
  redo: () => StudioHistorySnapshot | null;
  isZh: boolean;
  showToast: (msg: string) => void;
  releasePreviewScope?: () => void;
  recordedLanes?: TransportRecordedLanes;
}
export type TransportPreparationPhase = "idle" | "preparing" | "failed";
export interface UseTransportControlsResult {
  handleTapTempo: () => void;
  handleToggleDrumsOnly: () => void;
  handleTogglePlay: () => void;
  handleStop: () => void;
  canStop: boolean;
  handleUndo: () => void;
  handleRedo: () => void;
  handleSwitchSlot: (slot: ClipSlot) => void;
  handleCopySlot: (from: ClipSlot, to: ClipSlot) => void;
  handleToggleSongMode: () => void;
  handleToggleBlindCompare: () => void;
  handleToggleMetronome: () => void;
  handleToggleCountIn: () => void;
  samplerPreparation: SamplerLaneProgress | null;
  transportPreparation: TransportPreparationPhase;
  samplerProblems: string[];
}
export function useTransportControls({
  engineRef,
  arrangementSong,
  seqStateRef,
  isPlaying,
  setIsPlaying,
  setIsDrumsOnly,
  clearPlayhead,
  commit,
  undo,
  redo,
  showToast,
  releasePreviewScope,
  recordedLanes,
}: UseTransportControlsOptions): UseTransportControlsResult {
  const { t } = useLanguage();
  const [samplerPreparation, setSamplerPreparation] = useState<SamplerLaneProgress | null>(null);
  const [samplerProblems, setSamplerProblems] = useState<string[]>([]);
  const [transportPreparation, setTransportPreparation] = useState<TransportPreparationPhase>("idle");
  const preparationTicketRef = useRef(0);
  const recordedLanesRef = useRef(recordedLanes);
  recordedLanesRef.current = recordedLanes;
  const [canStop, setCanStop] = useState(false);
  const refreshCanStop = useCallback(() => {
    setCanStop(engineRef.current?.canReturnToStart() ?? false);
  }, [engineRef]);
  const tapTimestampsRef = useRef<number[]>([]);
  const handleTapTempo = useCallback(() => {
    const now = performance.now();
    tapTimestampsRef.current = tapTimestampsRef.current.filter((t) => now - t < 2500);
    tapTimestampsRef.current.push(now);
    if (tapTimestampsRef.current.length < 2) {
      const first = t("transport_tap_first");
      showToast(first);
      announcer.announce(first);
      return;
    }
    const calculatedBpm = AudioEngine.calculateTapTempo(tapTimestampsRef.current);
    commit({ type: "SET_BPM", bpm: calculatedBpm });
    if (engineRef.current) {
      engineRef.current.setBpm(calculatedBpm);
    }
    const message = `${t("transport_tap_bpm")}: ${calculatedBpm}`;
    showToast(message);
    announcer.announce(message);
  }, [commit, t, showToast]);
  const handleToggleDrumsOnly = useCallback(() => {
    setIsDrumsOnly((prev) => {
      const next = !prev;
      if (engineRef.current) {
        engineRef.current.setDrumsOnly(next);
      }
      showToast(next ? t("transport_drums_only_on") : t("transport_full_band_on"));
      announcer.announce(next ? t("transport_announce_drums_only_on") : t("transport_announce_drums_only_off"));
      return next;
    });
  }, [t, showToast]);
  const prepareRecordings = useCallback(
    async (engine: AudioEngine, pattern: SequencerPattern): Promise<boolean> => {
      setSamplerPreparation(null);
      setSamplerProblems([]);
      let assets: readonly SampleAsset[] = [];
      let catalogueFailure: string | undefined;
      try {
        assets = (await appCatalogueRuntime.load()).assets;
      } catch (error) {
        catalogueFailure = `the sample catalogue could not be loaded, so recorded lanes keep their synthesised voices (${
          error instanceof Error ? error.message : String(error)
        })`;
      }
      const stoodDown =
        typeof engine.prepareSampledLanes === "function"
          ? engine.prepareSampledLanes(assets)
          : { stoodDown: [], problems: [] as string[] };
      const reasons = [...(catalogueFailure === undefined ? [] : [catalogueFailure]), ...stoodDown.problems];
      const context: BaseAudioContext | null = engine.audioContext ?? null;
      const lanes = standDownSamplerLanes(pattern, assets);
      const ledgerLanes = ledgerLanesOf(pattern, assets);
      if (context === null || lanes.length === 0) {
        const noGraph = context === null && lanes.length > 0
          ? ["the engine has no audio context, so no recording could be prepared"]
          : [];
        const reported = reportSampledLaneProblems([...reasons, ...noGraph]);
        setSamplerProblems(reported);
        publishSamplerPlay({
          entry: "/studio",
          ...(pattern.genre_id === undefined ? {} : { genre: pattern.genre_id }),
          at: new Date().toISOString(),
          lanes: ledgerLanes,
          laneCount: pattern.tracks?.length ?? 0,
          assets: [],
          progress: null,
          ready: lanes.length === 0,
          empty: lanes.length === 0,
          problems: reported,
          loaderBuilds: sharedSamplerLoaderBuilds(),
          decodes: 0,
        });
        return true;
      }
      const loader = sharedSamplerLoader(context, assets);
      const decodesBefore = loader.decodes();
      const observed = new Map<string, SamplerLedgerAsset>();
      const observingLoader = observingSamplerLoader(loader, assets, observed);
      const preparation = await prepareSamplerLanes({
        pattern,
        catalogue: assets,
        loader: observingLoader,
        bpm: engine.getBpm(),
        lanes,
        onProgress: (progress) => setSamplerPreparation(progress.total > 0 ? progress : null),
      });
      setSamplerPreparation(null);
      const reported = reportSampledLaneProblems([...reasons, ...preparation.problems]);
      setSamplerProblems(reported);
      publishSamplerPlay({
        entry: "/studio",
        ...(pattern.genre_id === undefined ? {} : { genre: pattern.genre_id }),
        at: new Date().toISOString(),
        lanes: ledgerLanes,
        laneCount: pattern.tracks?.length ?? 0,
        assets: [...observed.values()],
        progress: preparation.total > 0 ? { loaded: preparation.loaded, total: preparation.total } : null,
        ready: preparation.ready,
        empty: preparation.empty,
        problems: reported,
        loaderBuilds: sharedSamplerLoaderBuilds(),
        decodes: loader.decodes() - decodesBefore,
      });
      return preparation.ready || preparation.empty;
    },
    []
  );
  const handleTogglePlay = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) {
      showToast(t("transport_engine_not_ready"));
      announcer.announce(t("transport_announce_engine_not_ready"));
      return;
    }
    triggerHaptic(HapticPatterns.playPause);
    if (isPlaying) {
      engine.pause();
      recordedLanesRef.current?.stop();
      setIsPlaying(false);
      refreshCanStop();
      announcer.announce(t("transport_playback_paused"));
      return;
    }
    releasePreviewScope?.();
    const pattern = patternForSlot(seqStateRef.current, seqStateRef.current.activeSlot);
    const ticket = preparationTicketRef.current + 1;
    preparationTicketRef.current = ticket;
    if (recordedLanesRef.current !== undefined && pattern !== undefined) {
      setTransportPreparation("preparing");
      announcer.announce(t("transport_preparing_announce"));
      const canStart = await prepareRecordings(engine, pattern);
      if (preparationTicketRef.current !== ticket) return;
      if (!canStart) {
        setTransportPreparation("failed");
        setIsPlaying(false);
        refreshCanStop();
        showToast(t("transport_preparation_failed"));
        announcer.announce(t("transport_preparation_failed"));
        return;
      }
    }
    try {
      if (recordedLanesRef.current === undefined) {
        const alreadyLoaded = appCatalogueRuntime.assets;
        if (alreadyLoaded.length > 0) engine.prepareSampledLanes(alreadyLoaded);
      }
      await engine.play();
      if (preparationTicketRef.current === ticket) setTransportPreparation("idle");
      if (recordedLanesRef.current !== undefined && pattern !== undefined) {
        recordedLanesRef.current.start(pattern);
      }
      const song = arrangementSong?.();
      const context = engine.audioContext;
      const destination = engine.musicDestination;
      if (song && context && destination) {
        void appCatalogueRuntime .load()
          .then(({ assets }) => {
            const prepared = engine.prepareSampledLanes(assets);
            for (const problem of prepared.problems) console.warn(`[sampled-instrument] ${problem}`);
            return playAudioLanes({ song: song as never, context, destination, catalogue: assets });
          })
          .then((result) => {
            for (const problem of result.problems) console.warn(`[audio-lane] ${problem}`);
          })
          .catch((error: unknown) => console.warn(`[audio-lane] ${error instanceof Error ? error.message : String(error)}`));
      }
    } catch (error) {
      console.warn("[transport] playback could not start", error);
      if (preparationTicketRef.current === ticket) setTransportPreparation("idle");
    }
    if (engine.isAudioBlocked()) {
      engine.stop();
      recordedLanesRef.current?.stop();
      setIsPlaying(false);
      clearPlayhead();
      refreshCanStop();
      showToast(t("transport_audio_blocked"));
      announcer.announce(t("transport_audio_blocked_announce"));
      return;
    }
    setIsPlaying(true);
    refreshCanStop();
    announcer.announce(t("transport_playback_started"));
  }, [isPlaying, clearPlayhead, engineRef, refreshCanStop, showToast, t, releasePreviewScope, prepareRecordings]);
  const handleStop = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    triggerHaptic(HapticPatterns.playPause);
    engine.stop();
    recordedLanesRef.current?.stop();
    setIsPlaying(false);
    clearPlayhead();
    refreshCanStop();
    announcer.announce(t("transport_playback_stopped"));
  }, [clearPlayhead, engineRef, refreshCanStop, t]);
  const handleUndo = useCallback(() => {
    const prev = undo();
    if (!prev) {
      const empty = t("transport_nothing_to_undo");
      showToast(empty);
      announcer.announce(empty);
      return;
    }
    const engine = engineRef.current;
    if (engine) {
      engine.setPattern(prev.pattern);
      engine.setBpm(prev.bpm);
      engine.setSwing(prev.swing / 100);
      engine.setTimeSignature(prev.timeSignature);
      engine.setResolution(prev.resolution);
    }
    triggerHaptic(HapticPatterns.undoRedo);
    const done = t("transport_undo_done");
    showToast(done);
    announcer.announce(done);
  }, [undo, t, showToast]);
  const handleRedo = useCallback(() => {
    const next = redo();
    if (!next) {
      const empty = t("transport_nothing_to_redo");
      showToast(empty);
      announcer.announce(empty);
      return;
    }
    const engine = engineRef.current;
    if (engine) {
      engine.setPattern(next.pattern);
      engine.setBpm(next.bpm);
      engine.setSwing(next.swing / 100);
      engine.setTimeSignature(next.timeSignature);
      engine.setResolution(next.resolution);
    }
    triggerHaptic(HapticPatterns.undoRedo);
    const done = t("transport_redo_done");
    showToast(done);
    announcer.announce(done);
  }, [redo, t, showToast]);
  const handleSwitchSlot = useCallback(
    (slot: ClipSlot) => {
      commit({ type: "SWITCH_PATTERN_SLOT", slot });
      const slotPattern = patternForSlot(seqStateRef.current, slot);
      if (slotPattern && engineRef.current) engineRef.current.setPattern(slotPattern);
    },
    [commit]
  );
  const handleCopySlot = useCallback(
    (from: ClipSlot, to: ClipSlot) => {
      commit({ type: "COPY_PATTERN_SLOT", from, to });
      showToast(t("transport_slot_copied", { from, to }));
    },
    [commit, t, showToast]
  );
  const reportMode = useCallback(
    (enabled: boolean, onKey: string, offKey: string) => {
      const message = t(enabled ? onKey : offKey);
      showToast(message);
      announcer.announce(message);
    },
    [showToast, t]
  );
  const handleToggleSongMode = useCallback(() => {
    const enabled = !seqStateRef.current.songMode;
    commit({ type: "TOGGLE_SONG_MODE" });
    reportMode(enabled, "transport_mode_song_on", "transport_mode_song_off");
  }, [commit, reportMode]);
  const handleToggleBlindCompare = useCallback(() => {
    const enabled = !seqStateRef.current.blindTestMode;
    commit({ type: "TOGGLE_BLIND_TEST" });
    reportMode(enabled, "transport_mode_blind_on", "transport_mode_blind_off");
  }, [commit, reportMode]);
  const handleToggleMetronome = useCallback(() => {
    const enabled = !seqStateRef.current.isMetronome;
    commit({ type: "SET_METRONOME", enabled });
    reportMode(enabled, "transport_mode_metronome_on", "transport_mode_metronome_off");
  }, [commit, reportMode]);
  const handleToggleCountIn = useCallback(() => {
    const enabled = !seqStateRef.current.isCountIn;
    commit({ type: "SET_COUNT_IN", enabled });
    reportMode(enabled, "transport_mode_count_in_on", "transport_mode_count_in_off");
  }, [commit, reportMode]);
  return {
    handleTapTempo,
    handleToggleDrumsOnly,
    handleTogglePlay,
    handleStop,
    canStop,
    handleUndo,
    handleRedo,
    handleSwitchSlot,
    handleCopySlot,
    handleToggleSongMode,
    handleToggleBlindCompare,
    handleToggleMetronome,
    handleToggleCountIn,
    samplerPreparation,
    samplerProblems,
    transportPreparation,
  };
}
