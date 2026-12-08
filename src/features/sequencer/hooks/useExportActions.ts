import { describeError } from "../../../utils/describeError";
import { useCallback, useRef, useState } from "react";
import { Genre, SequencerPattern } from "../../../types/genre";
import { GrooveProject } from "../../../types/project";
import { DrumKitType, EffectsRackState } from "../../../audio/AudioEngine";
import { downloadMidiFile } from "../../../audio/MidiExporter";
import { downloadAbletonProject } from "../../../audio/AbletonExporter";
import { getShareUrlResult, toSharedTrack } from "../../../audio/SequencerUrlShare";
import { EXPORT_MEMORY_WARN_BYTES, estimateExportMemoryBytes, exportMasterWav, exportStemsZip, triggerWavDownload } from "../../../audio/WavExporter";
import { getActiveAudioEngine } from "../../../audio/activeEngine";
import { exportMasterMp3 } from "../../../audio/Mp3Exporter";
import { exportProjectToGrooveFile } from "../projectDb";
import type { SequencerState } from "../useSequencerStore";
import { patternForExport } from "../../../data/songFlatten";
import { appCatalogueRuntime } from "../../../data/sampleCatalogueRuntime";
import { audioLaneExportFacts, prepareAudioLaneExport, type PreparedAudioLaneExport } from "./audioLaneExport";
import { useLanguage } from "../../../i18n/LanguageContext";
export interface UseExportActionsOptions {
  patternRef: React.MutableRefObject<SequencerPattern>;
  seqStateRef: React.MutableRefObject<SequencerState>;
  bpm: number;
  swing: number;
  timeSignature: string;
  resolution: "1/8" | "1/16" | "1/32";
  stepCount: number;
  currentGenre: Genre;
  activeProject: GrooveProject | null;
  effectsRackState: EffectsRackState;
  drumKit: DrumKitType;
  isZh: boolean;
  showToast: (msg: string) => void;
}
export interface ExportProgress { kind: "wav" | "mp3" | "stems"; percent: number; }
export interface UseExportActionsResult {
  isExportingAudio: boolean;
  exportProgress: ExportProgress | null;
  cancelExport: () => void;
  handleExportMidi: () => void;
  handleExportAls: () => Promise<void>;
  handleExportGroove: () => void;
  handleExportWav: () => Promise<void>;
  handleExportMp3: () => Promise<void>;
  handleExportStems: () => Promise<void>;
  handleShare: () => void;
}
export function useExportActions({
  patternRef,
  seqStateRef,
  bpm,
  swing,
  timeSignature,
  resolution,
  stepCount,
  currentGenre,
  activeProject,
  effectsRackState,
  drumKit,
  showToast,
}: UseExportActionsOptions): UseExportActionsResult {
  const { t } = useLanguage();
  const [isExportingAudio, setIsExportingAudio] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null);
  const exportRunRef = useRef(0);
  const progressFor = useCallback(
    (run: number, kind: ExportProgress["kind"], slices = 1) => {
      const perSlice = Math.max(1, slices);
      let slice = 0;
      let lastFraction = 0;
      return (renderedFrames: number, totalFrames: number): void => {
        if (exportRunRef.current !== run) return;
        const fraction = totalFrames > 0 ? Math.min(1, Math.max(0, renderedFrames / totalFrames)) : 0;
        if (fraction + 0.001 < lastFraction && slice + 1 < perSlice) slice += 1;
        lastFraction = fraction;
        const percent = Math.min(100, Math.max(0, Math.round(((slice + fraction) / perSlice) * 100)));
        setExportProgress({ kind, percent });
      };
    },
    []
  );
  const beginExport = useCallback((kind: ExportProgress["kind"]) => {
    const run = exportRunRef.current + 1;
    exportRunRef.current = run;
    setExportProgress({ kind, percent: 0 });
    setIsExportingAudio(true);
    return run;
  }, []);
  const finishExport = useCallback((run: number) => {
    if (exportRunRef.current !== run) return;
    setExportProgress(null);
    setIsExportingAudio(false);
  }, []);
  const cancelExport = useCallback(() => {
    exportRunRef.current += 1;
    setExportProgress(null);
    setIsExportingAudio(false);
    showToast(t("export_cancelled"));
  }, [showToast, t]);
  const exportPattern = useCallback(() => {
    const state = seqStateRef.current;
    const decision = patternForExport({
      songMode: Boolean(state.songMode),
      activeSlot: state.activeSlot,
      patterns: state.patterns,
      current: patternRef.current,
      sections: state.sections ?? [],
      genreId: currentGenre.id,
      bpm,
      swing,
      resolution,
      loopRange: state.loopRange,
    });
    if (decision.problems.length) {
      showToast(t("export_arrangement_partial", { detail: decision.problems.slice(0, 3).join("; ") }));
    }
    return decision.pattern;
  }, [bpm, currentGenre.id, resolution, showToast, swing, t]);
  const audioLaneNotice = useCallback(
    (prepared: PreparedAudioLaneExport): string | null => {
      const facts = audioLaneExportFacts(prepared.report(), prepared.catalogueProblems);
      const parts: string[] = [];
      if (facts.rendered.length) {
        parts.push(t("export_audiolanes_rendered", { names: facts.rendered.join(", ") }));
      }
      if (facts.problems.length) {
        parts.push(t("export_audiolanes_problem", { detail: facts.problems.join("; ") }));
      }
      return parts.length ? parts.join(" · ") : null;
    },
    [t]
  );
  const handleExportMidi = useCallback(() => {
    downloadMidiFile({ pattern: exportPattern(), bpm, genreName: currentGenre.name }, currentGenre.name);
    showToast(t("export_midi_done", { name: currentGenre.name }));
  }, [bpm, currentGenre.name, exportPattern, t, showToast]);
  const handleExportAls = useCallback(async () => {
    try {
      showToast(t("export_als_generating"));
      const result = await downloadAbletonProject(
        { bpm, pattern: exportPattern(), genreName: currentGenre.name, scaleName: patternRef.current.scale },
        `${currentGenre.name.replace(/[^a-zA-Z0-9_-]/g, "_")}_Groove`
      );
      showToast(t("export_als_done", { filename: result.filename }));
    } catch (err: any) {
      showToast(t("export_als_failed", { error: describeError(err) }));
    }
  }, [bpm, currentGenre.name, exportPattern, t, showToast]);
  const handleExportGroove = useCallback(() => {
      const base = {
        genreId: currentGenre.id,
        genreName: currentGenre.name,
        bpm,
        swing,
        timeSignature,
        resolution,
        stepCount,
        patterns: {
          A:
            seqStateRef.current.activeSlot === "A"
              ? patternRef.current
              : seqStateRef.current.patterns.A,
          B:
            seqStateRef.current.activeSlot === "B"
              ? patternRef.current
              : seqStateRef.current.patterns.B,
        },
        activeSlot: seqStateRef.current.activeSlot,
        songMode: seqStateRef.current.songMode,
        songChain: seqStateRef.current.songChain,
        loopRange: seqStateRef.current.loopRange,
        effectsRack: effectsRackState,
        drumKit,
        isMetronome: seqStateRef.current.isMetronome,
        isCountIn: seqStateRef.current.isCountIn,
      };
      const projToExport: GrooveProject = activeProject
        ? { ...activeProject, ...base, updatedAt: Date.now() }
        : {
            ...base,
            id: `proj_${Date.now()}`,
            name: `${currentGenre.name} Session`,
            tags: [currentGenre.name, "Exported"],
            isFavorite: false,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
    exportProjectToGrooveFile(projToExport);
    showToast(t("export_groove_done", { name: projToExport.name }));
  }, [activeProject, currentGenre, bpm, swing, timeSignature, resolution, stepCount, effectsRackState, drumKit, showToast, t]);
  const handleExportWav = useCallback(async () => {
    const run = beginExport("wav");
    try {
      showToast(t("export_wav_rendering"));
      const pattern = exportPattern();
      const audioLanes = await prepareAudioLaneExport(pattern, () => appCatalogueRuntime.load());
      if (exportRunRef.current !== run) return;
      const result = await exportMasterWav(pattern, currentGenre.id, { bpm, swing, drumKit, ...audioLanes.options, onRenderProgress: progressFor(run, "wav") });
      if (exportRunRef.current !== run) return;
      triggerWavDownload(result.blob, result.filename);
      const base =
        result.workletsUnavailable
          ? t("export_wav_no_worklets", { filename: result.filename })
          : result.gs1HostFailures > 0
            ? t("export_wav_degraded_gs1", { filename: result.filename, count: result.gs1HostFailures })
            : result.limiterKind === "fallback"
              ? t("export_wav_degraded_limiter", { filename: result.filename })
              : t("export_wav_done", { filename: result.filename });
      const lanes = audioLaneNotice(audioLanes);
      showToast(lanes ? `${base} · ${lanes}` : base);
    } catch (err: any) {
      showToast(t("export_wav_failed", { error: describeError(err) }));
    } finally {
      finishExport(run);
    }
  }, [currentGenre.id, bpm, swing, drumKit, exportPattern, audioLaneNotice, t, showToast, beginExport, finishExport, progressFor]);
  const handleExportMp3 = useCallback(async () => {
    const run = beginExport("mp3");
    try {
      showToast(t("export_mp3_rendering"));
      const pattern = exportPattern();
      const audioLanes = await prepareAudioLaneExport(pattern, () => appCatalogueRuntime.load());
      if (exportRunRef.current !== run) return;
      const result = await exportMasterMp3(pattern, currentGenre.id, { bpm, swing, drumKit, ...audioLanes.options, onRenderProgress: progressFor(run, "mp3") });
      if (exportRunRef.current !== run) return;
      triggerWavDownload(result.blob, result.filename);
      const base =
        result.workletsUnavailable
          ? t("export_wav_no_worklets", { filename: result.filename })
          : result.gs1HostFailures > 0
            ? t("export_wav_degraded_gs1", { filename: result.filename, count: result.gs1HostFailures })
            : result.limiterKind === "fallback"
              ? t("export_wav_degraded_limiter", { filename: result.filename })
              : t("export_mp3_done", { filename: result.filename, kbps: result.bitrateKbps });
      const lanes = audioLaneNotice(audioLanes);
      showToast(lanes ? `${base} · ${lanes}` : base);
    } catch (err: any) {
      showToast(t("export_mp3_failed", { error: describeError(err) }));
    } finally {
      finishExport(run);
    }
  }, [currentGenre.id, bpm, swing, drumKit, exportPattern, audioLaneNotice, t, showToast, beginExport, finishExport, progressFor]);
  const handleExportStems = useCallback(async () => {
    const run = beginExport("stems");
    try {
      const seconds = (stepCount / 4) * (60 / Math.max(1, bpm));
      const estimate = estimateExportMemoryBytes({ seconds, sampleRate: 44100, tracks: patternRef.current.tracks.length, stems: true });
      if (estimate.peak > EXPORT_MEMORY_WARN_BYTES) {
        showToast(t("export_stems_memory_warning", { megabytes: String(estimate.megabytes) }));
      }
      showToast(t("export_stems_rendering"));
      const liveStates = getActiveAudioEngine()?.getTrackStates();
      const pattern = patternRef.current;
      const audioLanes = await prepareAudioLaneExport(pattern, () => appCatalogueRuntime.load());
      if (exportRunRef.current !== run) return;
      const result = await exportStemsZip(pattern, currentGenre.id, {
        bpm,
        swing,
        drumKit,
        ...audioLanes.options,
        ...(liveStates && liveStates.length === pattern.tracks.length
          ? { trackStates: liveStates }
          : {}),
        onRenderProgress: progressFor(run, "stems", pattern.tracks.length),
      });
      if (exportRunRef.current !== run) return;
      triggerWavDownload(result.blob, result.filename);
      const base =
        result.workletsUnavailable
          ? t("export_wav_no_worklets", { filename: result.filename })
          : result.gs1HostFailures > 0
            ? t("export_wav_degraded_gs1", { filename: result.filename, count: result.gs1HostFailures })
            : t("export_stems_done", { filename: result.filename });
      const lanes = audioLaneNotice(audioLanes);
      showToast(lanes ? `${base} · ${lanes}` : base);
    } catch (err: any) {
      showToast(t("export_stems_failed", { error: describeError(err) }));
    } finally {
      finishExport(run);
    }
  }, [currentGenre.id, bpm, swing, drumKit, audioLaneNotice, t, showToast, beginExport, finishExport, progressFor]);
  const handleShare = useCallback(() => {
    const result = getShareUrlResult({
      genreId: currentGenre.id,
      bpm,
      swing,
      scale: patternRef.current.scale,
      timeSignature,
      resolution,
      totalSteps: stepCount,
      tracks: patternRef.current.tracks.map(toSharedTrack),
      sections: seqStateRef.current.sections,
    });
    if (!result.url) {
      showToast(result.reason === "too-large" ? t("export_share_too_large") : t("export_share_encode_failed"));
      return;
    }
    navigator.clipboard.writeText(result.url);
    showToast(result.degraded ? t("export_share_copied_degraded") : t("export_share_copied"));
  }, [currentGenre.id, bpm, swing, timeSignature, resolution, stepCount, t, showToast]);
  return { isExportingAudio, exportProgress, cancelExport, handleExportMidi, handleExportAls, handleExportGroove, handleExportWav, handleExportMp3, handleExportStems, handleShare };
}
