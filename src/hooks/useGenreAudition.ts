import React, { useState, useRef, useEffect, useCallback } from "react";
import { Genre } from "../types/genre";
import type { SequencerPattern } from "../types/genre";
import { AudioEngine } from "../audio/AudioEngine";
import { setActiveAudioEngine } from "../audio/activeEngine";
import { debugModeForcedByUrl, isDebugModeEnabled } from "../platform/debugMode";
import { installProbeHooks, uninstallProbeHooks } from "../platform/probeHooks";
import { createVinylScrub, type VinylScrub } from "../audio/VinylScrub";
import { patternFromGenre } from "../data/genreMix";
import { appCatalogueRuntime } from "../data/sampleCatalogueRuntime";
import { createSamplerLanePlayback, type SamplerLanePlayback } from "../audio/samplerLanePlayback";
import { prepareSamplerLanes, standDownSamplerLanes, type SamplerLaneProgress } from "../audio/samplerLanePrepare";
import { sharedSamplerLoader } from "../audio/sharedSamplerLoader";
import { reportSampledLaneProblems } from "../audio/sampledLanes";
import { playClipAudition, stopClipAudition, useClipManifest } from "./useGenreClip";
import type { SampleAsset } from "../data/sampleCatalogue";
import { arrangementSections, type ArrangementFormId } from "../data/arrangementForm";
import { flattenSong, sessionSong } from "../data/songFlatten";
import { announcer } from "../platform/announcer";
export interface GenreAuditionClock { step: number; fraction: number; }
export interface UseGenreAuditionReturn {
  playingGenreId: string | null;
  isPlaying: (genreId: string) => boolean;
  toggleAudition: (genre: Genre, e?: React.MouseEvent) => Promise<void>;
  stopAudition: () => void;
  readClock: () => GenreAuditionClock | null;
  applyPattern: (pattern: SequencerPattern) => void;
  setTempo: (bpm: number) => void;
  setSwingValue: (swing: number) => void;
  startVinylScrub: (velocity: number) => void;
  stopVinylScrub: () => void;
  readTempo: () => number | null;
  auditionTrack: (trackId: string, instrument?: string) => void;
  setMetronome: (enabled: boolean) => void;
  readMetronome: () => boolean;
  samplerPreparation: SamplerLaneProgress | null;
}
export interface UseGenreAuditionOptions { onPatternEnd?: (genreId: string) => void; arrangement?: ArrangementFormId | false; clips?: boolean; }
export function useGenreAudition(options: UseGenreAuditionOptions = {}): UseGenreAuditionReturn {
  const arrangementForm = options.arrangement ?? false;
  const arrangementFormRef = useRef<ArrangementFormId | false>(arrangementForm);
  arrangementFormRef.current = arrangementForm;
  const clipsEnabledRef = useRef(options.clips ?? true);
  clipsEnabledRef.current = options.clips ?? true;
  const clipManifest = useClipManifest();
  const clipManifestRef = useRef(clipManifest);
  clipManifestRef.current = clipManifest;
  const clipRef = useRef<HTMLAudioElement | null>(null);
  const [playingGenreId, setPlayingGenreId] = useState<string | null>(null);
  const [metronome, setMetronomeFlag] = useState(false);
  const engineRef = useRef<AudioEngine | null>(null);
  const toggleAuditionRef = useRef<((genre: Genre) => Promise<void>) | null>(null);
  const lastStepRef = useRef<{ step: number; at: number } | null>(null);
  const onPatternEndRef = useRef<UseGenreAuditionOptions["onPatternEnd"]>(options.onPatternEnd);
  onPatternEndRef.current = options.onPatternEnd;
  const playingGenreIdRef = useRef<string | null>(null);
  playingGenreIdRef.current = playingGenreId;
  const observedStepRef = useRef<number | null>(null);
  const lastStepOfPatternRef = useRef<number | null>(null);
  const samplerLanesRef = useRef<SamplerLanePlayback | null>(null);
  const [samplerPreparation, setSamplerPreparation] = useState<SamplerLaneProgress | null>(null);
  const catalogueRef = useRef<readonly SampleAsset[] | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    void appCatalogueRuntime .load()
      .then(({ assets }) => {
        if (!cancelled) catalogueRef.current = assets;
      })
      .catch((error: unknown) => {
        // eslint-disable-next-line no-console -- a catalogue that cannot be read leaves every recorded lane on its synthesiser, and that must not be silent
        console.warn("[sampled-instrument] the sample catalogue could not be loaded, so recorded lanes keep their synthesised voices", error);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    return () => {
      cleanupProbeRef.current?.();
      cleanupProbeRef.current = null;
      cleanupDiagRef.current?.();
      cleanupDiagRef.current = null;
      samplerLanesRef.current?.stop();
      samplerLanesRef.current = null;
      stopClipAudition(clipRef.current);
      clipRef.current = null;
      if (engineRef.current) {
        engineRef.current.stop();
        setActiveAudioEngine(null);
        engineRef.current = null;
      }
      scrubRef.current?.dispose();
      scrubRef.current = null;
    };
  }, []);
  const stopAudition = useCallback(() => {
    samplerLanesRef.current?.stop();
    samplerLanesRef.current = null;
    stopClipAudition(clipRef.current);
    clipRef.current = null;
    if (engineRef.current) {
      engineRef.current.stop();
    }
    setPlayingGenreId(null);
    announcer.announce("试听已停止 / Audition stopped");
  }, []);
  const toggleAudition = useCallback(
    async (genre: Genre, e?: React.MouseEvent) => {
      if (e) {
        e.stopPropagation();
      }
      if (playingGenreId === genre.id) {
        stopAudition();
        return;
      }
      stopClipAudition(clipRef.current);
      clipRef.current = null;
      const clip = clipsEnabledRef.current ? clipManifestRef.current.clipFor(genre.id) : undefined;
      if (clip) {
        engineRef.current?.stop();
        samplerLanesRef.current?.stop();
        samplerLanesRef.current = null;
        clipRef.current = playClipAudition(clip.url, () => {
          clipRef.current = null;
          setPlayingGenreId(null);
          announcer.announce("预制片段无法播放 / The pre-cut clip could not be played");
        });
        setPlayingGenreId(genre.id);
        announcer.announce(`正在试听预制片段：${genre.name} / Auditioning the pre-cut clip: ${genre.name}`);
        return;
      }
      announcer.announce(
        clipManifestRef.current.loading
          ? "片段清单仍在载入，先用实时引擎 / The clip list is still loading; using the live engine"
          : `这个曲风没有预制片段，改用实时引擎：${genre.name} / No pre-cut clip for this genre; using the live engine`
      );
      if (!engineRef.current) {
        engineRef.current = new AudioEngine({
          onStop: () => setPlayingGenreId(null),
        });
        setActiveAudioEngine(engineRef.current);
        if (
          installProbeHooks({
            engine: engineRef.current,
            auditionById: async (genreId: string) => {
              const { ALL_GENRES } = await import("../data/genres");
              const genre = ALL_GENRES.find((entry) => entry.id === genreId);
              if (genre) await toggleAuditionRef.current?.(genre);
            },
          })
        ) {
          cleanupProbeRef.current = uninstallProbeHooks;
        }
        if (isDebugModeEnabled() || debugModeForcedByUrl()) {
          void import("../platform/diagnostics").then((mod) => {
            cleanupDiagRef.current = mod.installDiagnostics(engineRef.current!, {
              sampler: async () => {
                const { samplerDiagView } = await import("./samplerDiagnostics");
                return samplerDiagView();
              },
              probe: async () => {
                const { probeSamplerAddresses } = await import("./samplerDiagnostics");
                return probeSamplerAddresses();
              },
            });
          });
        }
        engineRef.current.setOnStep((info) => {
          if (typeof info?.step === "number") {
            const previous = observedStepRef.current;
            observedStepRef.current = info.step;
            lastStepRef.current = { step: info.step, at: performance.now() };
            const last = lastStepOfPatternRef.current;
            if (last !== null && previous !== null && info.step === 0 && previous >= last - 1) {
              const id = playingGenreIdRef.current;
              const handler = onPatternEndRef.current;
              if (id && handler) queueMicrotask(() => handler(id));
            }
          }
        });
      }
      const engine = engineRef.current;
      engine.stop();
      engine.setMetronome(metronome);
      const loop = patternFromGenre(genre);
      const form = arrangementFormRef.current;
      const pattern = form
        ? flattenSong(
            sessionSong({
              songMode: true,
              activeSlot: "A",
              patterns: { A: loop, B: loop },
              current: loop,
              sections: arrangementSections({
                songId: genre.id,
                form,
                tracks: loop.tracks,
                stepsPerPass: loop.totalSteps || Math.max(0, ...loop.tracks.map((t) => t.steps.length)),
              }),
              genreId: genre.id,
              bpm: genre.default_bpm ?? 120,
              swing: 0,
              resolution: "1/16",
              loopRange: null,
            })
          ).pattern
        : loop;
      engine.setPattern(pattern, true);
      const tempo = genre.default_bpm ?? 120;
      const previousLanes = samplerLanesRef.current;
      const catalogueNow = catalogueRef.current ?? [];
      const context: BaseAudioContext | null = engine.audioContext ?? null;
      const loader = context === null ? null : sharedSamplerLoader(context, catalogueNow);
      const playback = createSamplerLanePlayback({
        engine,
        pattern,
        catalogue: catalogueNow,
        bpm: tempo,
        ...(loader === null ? {} : { loader }),
        warn: (message) => {
          // eslint-disable-next-line no-console -- the same prefix and shape `useTransportControls` reports lane problems with
          console.warn(message);
        },
      });
      samplerLanesRef.current = playback;
      const capable = engine as AudioEngine & { prepareSampledLanes?: (catalogue: readonly SampleAsset[]) => { stoodDown: number[]; problems: readonly string[] }; };
      if (typeof capable.prepareSampledLanes === "function") {
        reportSampledLaneProblems(capable.prepareSampledLanes(catalogueNow).problems);
      }
      let refusedToStart = false;
      if (loader !== null) {
        const warm = standDownSamplerLanes(pattern, catalogueNow);
        setSamplerPreparation(null);
        const preparation = await prepareSamplerLanes({
          pattern,
          catalogue: catalogueNow,
          loader,
          bpm: tempo,
          lanes: warm,
          onProgress: (progress) => setSamplerPreparation(progress.total > 0 ? progress : null),
        });
        setSamplerPreparation(null);
        if (preparation.problems.length > 0) reportSampledLaneProblems(preparation.problems);
        refusedToStart = !preparation.ready && !preparation.empty;
      }
      if (refusedToStart) {
        announcer.announce("音源未能就绪，试听未开始 / The recordings could not be loaded, so the audition did not start");
        return;
      }
      const steps = pattern.totalSteps || Math.max(0, ...pattern.tracks.map((track) => track.steps.length));
      lastStepOfPatternRef.current = steps > 0 ? steps - 1 : null;
      observedStepRef.current = null;
      setPlayingGenreId(genre.id);
      announcer.announce(`正在试听：${genre.name} / Auditioning: ${genre.name}`);
      await engine.play();
      previousLanes?.stop();
      await playback.play(tempo);
    },
    [playingGenreId, stopAudition, metronome]
  );
  toggleAuditionRef.current = toggleAudition;
  const isPlaying = useCallback(
    (genreId: string) => playingGenreId === genreId,
    [playingGenreId]
  );
  const readClock = useCallback((): GenreAuditionClock | null => {
    const engine = engineRef.current;
    if (!engine) return null;
    const step = engine.getCurrentStep();
    const stepMs = Math.max(1, engine.getStepDuration() * 1000);
    const observed = lastStepRef.current;
    const fraction =
      observed && observed.step === step
        ? Math.min(1, Math.max(0, (performance.now() - observed.at) / stepMs))
        : 0;
    return { step, fraction };
  }, []);
  const applyPattern = useCallback((pattern: SequencerPattern) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setPattern(pattern, false);
  }, []);
  const setMetronome = useCallback((enabled: boolean) => {
    setMetronomeFlag(enabled);
    engineRef.current?.setMetronome(enabled);
  }, []);
  const readMetronome = useCallback(() => engineRef.current?.getMetronome() ?? metronome, [metronome]);
  const setTempo = useCallback((bpm: number) => {
    engineRef.current?.setBpm(bpm);
  }, []);
  const readTempo = useCallback((): number | null => {
    return engineRef.current?.getBpm() ?? null;
  }, []);
  const scrubRef = useRef<VinylScrub | null>(null);
  const cleanupDiagRef = useRef<(() => void) | null>(null);
  const cleanupProbeRef = useRef<(() => void) | null>(null);
  const startVinylScrub = useCallback((velocity: number) => {
    const target = engineRef.current?.getScrubTarget();
    if (!target) return;
    if (!scrubRef.current) {
      scrubRef.current = createVinylScrub(target.ctx, target.destination, { playing: true });
    }
    scrubRef.current?.setIntensity(velocity);
  }, []);
  const stopVinylScrub = useCallback(() => {
    scrubRef.current?.end();
  }, []);
  const auditionTrack = useCallback((trackId: string, instrument?: string) => {
    engineRef.current?.auditionTrack(trackId, 1, instrument);
  }, []);
  const setSwingValue = useCallback((swing: number) => {
    engineRef.current?.setSwing(swing);
  }, []);
  return {
    playingGenreId,
    isPlaying,
    toggleAudition,
    stopAudition,
    readClock,
    applyPattern,
    setTempo,
    setSwingValue,
    startVinylScrub,
    stopVinylScrub,
    auditionTrack,
    readTempo,
    setMetronome,
    readMetronome,
    samplerPreparation,
  };
}
