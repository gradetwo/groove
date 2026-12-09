import { useCallback, useEffect, useRef, useState } from "react";
import { SequencerPattern } from "../../../types/genre";
import { AudioEngine, DrumKitType, EffectsRackState } from "../../../audio/AudioEngine";
import type { QuantizedStepResult } from "../../../audio/AudioEngine";
import type { SequencerAction, SequencerState } from "../useSequencerStore";
import { midiInputManager } from "../../../audio/MidiInputManager";
import { triggerHaptic, HapticPatterns } from "../../../utils/haptics";
import { parseScaleString, quantizePitchToScale } from "../../../utils/scaleTheory";
import { publishPlayhead } from "../playheadBus";
import { installProbeHooks, uninstallProbeHooks } from "../../../platform/probeHooks";
import { debugModeForcedByUrl, isDebugModeEnabled, subscribeDebugMode } from "../../../platform/debugMode";
import { setActiveAudioEngine } from "../../../audio/activeEngine";
import { patternForExport } from "../../../data/songFlatten";
import { editorPositionFor } from "../../../data/songFlatten";
import { loadLayoutPrefs, type LayoutPrefs } from "../layoutPrefs";
function isSongMode(state: SequencerState): boolean {
  return Boolean(state.songMode && state.sections?.length);
}
export function playingPattern(state: SequencerState, current: SequencerPattern): SequencerPattern {
  if (!isSongMode(state)) return current;
  return patternForExport({
    songMode: true,
    activeSlot: state.activeSlot,
    patterns: state.patterns,
    current,
    sections: state.sections ?? [],
    genreId: state.currentGenre?.id ?? "",
    bpm: state.bpm ?? 120,
    swing: state.swing ?? 0,
    resolution: state.resolution ?? "1/16",
    loopRange: state.loopRange,
  }).pattern;
}
export interface UseAudioEngineLifecycleOptions {
  engineRef: React.MutableRefObject<AudioEngine | null>;
  matrixContainerRef: React.MutableRefObject<HTMLDivElement | null>;
  playheadBeamRef: React.MutableRefObject<HTMLDivElement | null>;
  lastActiveRulerStepRef: React.MutableRefObject<HTMLElement | null>;
  pattern: SequencerPattern;
  bpm: number;
  swing: number;
  timeSignature: string;
  resolution: "1/8" | "1/16" | "1/32";
  seqState: SequencerState;
  seqStateRef: React.MutableRefObject<SequencerState>;
  drumKit: DrumKitType;
  isDrumsOnly: boolean;
  isRecordArmed: boolean;
  effectsRackState: EffectsRackState;
  onAudioEngineReady?: (engine: AudioEngine) => (() => void) | void;
  commit: (action: SequencerAction, recordHistory?: boolean) => void;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  handleQuantizedStep: (rec: QuantizedStepResult) => void;
  autoFollowPlayhead?: boolean;
}
export interface UseAudioEngineLifecycleResult { updatePlayhead: (step: number) => void; clearPlayhead: () => void; engineReady: boolean; }
export function useAudioEngineLifecycle({
  engineRef,
  matrixContainerRef,
  playheadBeamRef,
  lastActiveRulerStepRef,
  pattern,
  bpm,
  swing,
  timeSignature,
  resolution,
  seqState,
  seqStateRef,
  drumKit,
  isDrumsOnly,
  isRecordArmed,
  effectsRackState,
  onAudioEngineReady,
  commit,
  setIsPlaying,
  handleQuantizedStep,
  autoFollowPlayhead,
}: UseAudioEngineLifecycleOptions): UseAudioEngineLifecycleResult {
  const [engineReady, setEngineReady] = useState(false);
  const lastStepRef = useRef(-1);
  const autoFollowPlayheadRef = useRef<boolean>(autoFollowPlayhead ?? loadLayoutPrefs().autoFollowPlayhead ?? true);
  useEffect(() => {
    if (typeof autoFollowPlayhead === "boolean") {
      autoFollowPlayheadRef.current = autoFollowPlayhead;
    }
  }, [autoFollowPlayhead]);
  useEffect(() => {
    const onPrefsChanged = (e: Event) => {
      const detail = (e as CustomEvent<LayoutPrefs>).detail;
      if (detail && typeof detail.autoFollowPlayhead === "boolean") {
        autoFollowPlayheadRef.current = detail.autoFollowPlayhead;
      }
    };
    window.addEventListener("groove_layout_prefs_changed", onPrefsChanged);
    return () => window.removeEventListener("groove_layout_prefs_changed", onPrefsChanged);
  }, []);
  const stepPositionsCacheRef = useRef<Map<number, { left: number; width: number }>>(new Map());
  const rulerCellsCacheRef = useRef<Map<number, HTMLElement>>(new Map());
  const trackMetersCacheRef = useRef<Map<number, HTMLElement>>(new Map());
  const meterTimersRef = useRef<Map<number, any>>(new Map());
  const refreshStepCache = useCallback(() => {
    const container = matrixContainerRef.current;
    if (!container) return;
    const cRect = container.getBoundingClientRect();
    const cells = container.querySelectorAll<HTMLElement>("[data-ruler-step-idx]");
    const posMap = new Map<number, { left: number; width: number }>();
    const cellMap = new Map<number, HTMLElement>();
    cells.forEach((cell) => {
      const idx = Number(cell.getAttribute("data-ruler-step-idx"));
      if (!isNaN(idx)) {
        const rRect = cell.getBoundingClientRect();
        const left = rRect.left - cRect.left - container.clientLeft + container.scrollLeft;
        posMap.set(idx, { left, width: rRect.width });
        cellMap.set(idx, cell);
      }
    });
    stepPositionsCacheRef.current = posMap;
    rulerCellsCacheRef.current = cellMap;
    const metersMap = new Map<number, HTMLElement>();
    const meters = container.querySelectorAll<HTMLElement>("[data-meter-track]");
    meters.forEach((m) => {
      const idx = Number(m.getAttribute("data-meter-track"));
      if (!isNaN(idx)) {
        metersMap.set(idx, m);
      }
    });
    trackMetersCacheRef.current = metersMap;
  }, [matrixContainerRef]);
  useEffect(() => {
    stepPositionsCacheRef.current.clear();
    rulerCellsCacheRef.current.clear();
    trackMetersCacheRef.current.clear();
    const onResize = () => {
      stepPositionsCacheRef.current.clear();
      rulerCellsCacheRef.current.clear();
      trackMetersCacheRef.current.clear();
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => window.removeEventListener("resize", onResize);
  }, [seqState.stepCount]);
  const updatePlayhead = useCallback((step: number) => {
    if (stepPositionsCacheRef.current.size === 0) {
      refreshStepCache();
    }
    let rulerCell = rulerCellsCacheRef.current.get(step);
    if (!rulerCell && matrixContainerRef.current) {
      rulerCell = matrixContainerRef.current.querySelector<HTMLElement>(`[data-ruler-step-idx="${step}"]`) || undefined;
      if (rulerCell) rulerCellsCacheRef.current.set(step, rulerCell);
    }
    if (rulerCell) {
      if (lastActiveRulerStepRef.current && lastActiveRulerStepRef.current !== rulerCell) {
        lastActiveRulerStepRef.current.classList.remove("playhead-active");
      }
      rulerCell.classList.add("playhead-active");
      lastActiveRulerStepRef.current = rulerCell;
    }
    if (playheadBeamRef.current) {
      const pos = stepPositionsCacheRef.current.get(step);
      if (pos) {
        playheadBeamRef.current.style.transform = `translate3d(${pos.left}px, 0, 0)`;
        playheadBeamRef.current.style.width = `${pos.width}px`;
        playheadBeamRef.current.style.display = "block";
        if (autoFollowPlayheadRef.current && matrixContainerRef.current) {
          const container = matrixContainerRef.current;
          if (container.scrollWidth > container.clientWidth) {
            if (step === 0 && lastStepRef.current > 0) {
              if (container.scrollLeft > 0) {
                container.scrollTo({ left: 0, behavior: "smooth" });
              }
            } else if (pos.left + pos.width > container.scrollLeft + container.clientWidth - 24) {
              const target = Math.min(container.scrollWidth - container.clientWidth, Math.max(0, pos.left - 48));
              container.scrollLeft = target;
            } else if (pos.left < container.scrollLeft) {
              container.scrollLeft = Math.max(0, pos.left - 48);
            }
          }
        }
      }
    }
  }, [refreshStepCache, matrixContainerRef]);
  const clearPlayhead = useCallback(() => {
    publishPlayhead(-1);
    if (lastActiveRulerStepRef.current) {
      lastActiveRulerStepRef.current.classList.remove("playhead-active");
      lastActiveRulerStepRef.current = null;
    }
    if (playheadBeamRef.current) {
      playheadBeamRef.current.style.display = "none";
      playheadBeamRef.current.style.transition = "none";
    }
    meterTimersRef.current.forEach((t) => clearTimeout(t));
    meterTimersRef.current.clear();
    lastStepRef.current = -1;
  }, []);
  const triggerTrackMeters = useCallback((trackIndices: number[]) => {
    trackIndices.forEach((idx) => {
      let meter = trackMetersCacheRef.current.get(idx);
      if (!meter && matrixContainerRef.current) {
        meter = matrixContainerRef.current.querySelector<HTMLElement>(`[data-meter-track="${idx}"]`) || undefined;
        if (meter) trackMetersCacheRef.current.set(idx, meter);
      }
      if (meter) {
        meter.classList.add("is-flashing");
        if (meterTimersRef.current.has(idx)) {
          clearTimeout(meterTimersRef.current.get(idx));
        }
        const timer = setTimeout(() => {
          meter?.classList.remove("is-flashing");
          meterTimersRef.current.delete(idx);
        }, 120);
        meterTimersRef.current.set(idx, timer);
      }
    });
  }, [matrixContainerRef]);
  useEffect(() => {
    const engine = new AudioEngine({
      onStep: ({ step }) => {
        const state = seqStateRef.current;
        const songMode = Boolean(state.songMode && state.sections?.length);
        const position = songMode
          ? editorPositionFor(
              {
                songMode: true,
                activeSlot: state.activeSlot,
                patterns: state.patterns,
                current: pattern,
                sections: state.sections ?? [],
                genreId: state.currentGenre?.id ?? "",
                bpm,
                swing,
                resolution,
                loopRange: state.loopRange,
              },
              step
            )
          : null;
        if (songMode) {
          if (position?.matchesEditor) updatePlayhead(position.localStep);
          else clearPlayhead();
          publishPlayhead(position?.matchesEditor ? position.localStep : -1);
        } else {
          updatePlayhead(step);
          publishPlayhead(step);
        }
        if (
          seqStateRef.current.songMode &&
          !(seqStateRef.current.sections?.length) &&
          lastStepRef.current > step &&
          step === 0
        ) {
          const nextSlot = seqStateRef.current.activeSlot === "A" ? "B" : "A";
          commit({ type: "SWITCH_PATTERN_SLOT", slot: nextSlot });
          engine.setPattern(seqStateRef.current.patterns[nextSlot]);
        }
        lastStepRef.current = step;
      },
      onTrackTrigger: (trackIndices) => {
        triggerTrackMeters(trackIndices);
      },
      onPlay: () => {
        setIsPlaying(true);
      },
      onStop: () => {
        clearPlayhead();
        setIsPlaying(false);
      },
    });
    engineRef.current = engine;
    setEngineReady(true);
    engine.setPattern(playingPattern(seqStateRef.current, pattern));
    engine.setBpm(bpm);
    engine.setSwing(swing / 100);
    engine.setTimeSignature(timeSignature);
    engine.setResolution(resolution);
    engine.setLoopRange(isSongMode(seqStateRef.current) ? null : seqState.loopRange);
    engine.setMetronome(seqState.isMetronome);
    engine.setCountIn(seqState.isCountIn);
    engine.setDrumKit(drumKit);
    engine.setDrumsOnly(isDrumsOnly);
    engine.setRecordArmed(isRecordArmed);
    engine.getLiveRecorder().setOnQuantizedStep(handleQuantizedStep);
    let cleanupProbe: (() => void) | undefined;
    const probeInstalled = installProbeHooks({
      engine,
      readState: () => seqStateRef.current,
      commit: (action, recordHistory) => commit(action, recordHistory),
    });
    if (probeInstalled) {
      cleanupProbe = uninstallProbeHooks;
    }
    let cleanupDiag: (() => void) | undefined;
    const syncDiag = (on: boolean) => {
      if (on && !cleanupDiag) {
        void import("../../../platform/diagnostics").then((mod) => {
          if (isDebugModeEnabled() || debugModeForcedByUrl())
            cleanupDiag = mod.installDiagnostics(engine, {
              sampler: async () => {
                const { samplerDiagView } = await import("../../../hooks/samplerDiagnostics");
                return samplerDiagView();
              },
              probe: async () => {
                const { probeSamplerAddresses } = await import("../../../hooks/samplerDiagnostics");
                return probeSamplerAddresses();
              },
            });
        });
      } else if (!on && cleanupDiag) {
        cleanupDiag();
        cleanupDiag = undefined;
      }
    };
    syncDiag(isDebugModeEnabled() || debugModeForcedByUrl());
    const unsubscribeDiag = subscribeDebugMode(() => syncDiag(isDebugModeEnabled()));
    setActiveAudioEngine(engine);
    const cleanup = onAudioEngineReady ? onAudioEngineReady(engine) : undefined;
    return () => {
      setActiveAudioEngine(null);
      unsubscribeDiag();
      cleanup?.();
      cleanupDiag?.();
      cleanupProbe?.();
      engine.destroy();
      engineRef.current = null;
      setEngineReady(false);
    };
  }, []);
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setLoopRange(isSongMode(seqStateRef.current) ? null : seqState.loopRange);
    }
  }, [seqState.loopRange, seqState.songMode, seqState.sections]);
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setMetronome(seqState.isMetronome);
    }
  }, [seqState.isMetronome]);
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setCountIn(seqState.isCountIn);
    }
  }, [seqState.isCountIn]);
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setDrumKit(drumKit);
    }
  }, [drumKit]);
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setDrumsOnly(isDrumsOnly);
    }
  }, [isDrumsOnly]);
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setRecordArmed(isRecordArmed);
    }
  }, [isRecordArmed]);
  useEffect(() => {
    if (!pattern.scale) {
      midiInputManager.setScaleFilter(null);
      return;
    }
    const { root, scaleId } = parseScaleString(pattern.scale);
    if (scaleId === "chromatic") {
      midiInputManager.setScaleFilter(null);
    } else {
      midiInputManager.setScaleFilter((note) => quantizePitchToScale(note, root, scaleId));
    }
    return () => {
      midiInputManager.setScaleFilter(null);
    };
  }, [pattern.scale]);
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setMasterFilter(effectsRackState.filterEnabled, effectsRackState.filterCutoff, effectsRackState.filterQ, effectsRackState.filterType);
      engineRef.current.setMasterSaturation(effectsRackState.saturationEnabled, effectsRackState.saturationDrive);
      engineRef.current.setMasterChorus(effectsRackState.chorusEnabled, effectsRackState.chorusMix, effectsRackState.chorusRate);
      engineRef.current.setMasterBitcrusher(effectsRackState.bitcrusherEnabled, effectsRackState.bitDepth);
    }
  }, [effectsRackState]);
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setPattern(playingPattern(seqStateRef.current, pattern));
    }
  }, [pattern, seqState.songMode, seqState.sections, seqState.activeSlot, seqState.patterns]);
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setBpm(bpm);
    }
  }, [bpm]);
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setSwing(swing / 100);
    }
  }, [swing]);
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setTimeSignature(timeSignature);
    }
  }, [timeSignature]);
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setResolution(resolution);
    }
  }, [resolution]);
  return { updatePlayhead, clearPlayhead, engineReady };
}
