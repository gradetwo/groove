import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Redo2, Undo2 } from "lucide-react";
import type { AutomationLane } from "../../data/automation";
import type { ArrangementV2, TrackKindV2, TrackRegion } from "../../types/arrangementV2";
import { createArrangementFromTemplate, quantizeArrangementNoteLengths, rampArrangementNoteVelocity, legatoNotesInRect, arpeggiateNotesInRect, stampChordInRect, humanizeArrangementNoteVelocity } from "../../data/arrangementEdits";
import { setterCommand } from "../../data/arrangementHistory";
import { loadGenre } from "../../data/index/loader";
import { arrangementSeededFromGenre } from "../../data/arrangementProjection";
import {
  addTakeCommand,
  addTrackCommand,
  addTrackNoteCommand,
  changeTrackKindCommand,
  moveTrackNoteCommand,
  removeTrackCommand,
  removeTrackNoteCommand,
  selectTrackTakeCommand,
  setArrangementBarsCommand,
  setArrangementTempoCommand,
  setCollapsedCommand,
  setTrackFlagCommand,
  setTrackAutomationCommand,
  setTrackGainCommand,
  setTrackNoteLengthCommand,
  setTrackNoteVelocityCommand,
  setTrackPanCommand,
  setTrackRegionCommand,
  setTrackSampleCommand,
  toggleStepCommand,
} from "../../data/arrangementHistory";
import { useArrangementHistory } from "../../features/arrangement/useArrangementHistory";
import { DEFAULT_SAMPLER_ASSET } from "../../data/defaultContent";
import type { CaptureOutcome } from "../../audio/captureTake";
import { DEFAULT_PX_PER_BAR, MAX_PX_PER_BAR, MIN_PX_PER_BAR } from "./ArrangementRulerV2";
import { TrackListV2, type InstrumentChoice } from "./TrackListV2";
import { TakeSelectorV2 } from "./TakeSelectorV2";
import { RecordButtonV2 } from "./RecordButtonV2";
import { ArrangementKeyboardV2 } from "./ArrangementKeyboardV2";
import { PianoRollV2 } from "./PianoRollV2";
import { ScoreV2 } from "./ScoreV2";
import { ArrangementRulerV2 } from "./ArrangementRulerV2";
import { ArrangementLaneV2 } from "./ArrangementLaneV2";
import { AutomationLaneV2, AUTOMATION_LANE_HEIGHT } from "./AutomationLaneV2";
import type { AutomationParameter } from "../../data/automation";
import { TrackHeaderV2 } from "./TrackHeaderV2";
import { TempoMapEditor } from "./TempoMapEditor";
import { LoopBraceV2 } from "./LoopBraceV2";
import { loopRangeAt, type LoopRange } from "../../data/arrangementLoop";
import { compileArrangementToPattern } from "../../data/arrangementCompile";
import { loopStepsFor } from "../../features/arrangement/loopSteps";
import { useLanguage } from "../../i18n/LanguageContext";
import { NewProjectPanelV2 } from "./NewProjectPanelV2";
import { KIND_LABEL_KEY, TRACK_KIND_ORDER } from "./kindLabels";
import { ArrangementFileEntriesV2 } from "./ArrangementFileEntriesV2";
import { VocalLyricsPanelV2 } from "./VocalLyricsPanelV2";
import { ImportInstrumentMappingV2 } from "./ImportInstrumentMappingV2";
import { useArrangementFileActions } from "../../features/arrangement/useArrangementFileActions";
import { playArrangementV2, type ArrangementPlayer, type ArrangementTransportState } from "../../audio/playArrangementV2";
import { stepsPerBarFor, STEPS_PER_BAR, STEPS_PER_BEAT } from "../../data/noteEvents";
import { announcer } from "../../platform/announcer";
import { applyForm } from "../../data/arrangementFormPlan";
import { transposeNotesInRange } from "../../data/arrangementEdits";
import { useInitialAutoPlay } from "../../features/sequencer/hooks/useInitialAutoPlay";
import { useSyncExternalStore } from "react";
import { SaveIndicator } from "../sequencer/SaveIndicator";
import { getArrangementSaveStatusSnapshot, subscribeArrangementSaveStatus } from "../../features/sequencer/projectDb";
import type { AudioEngine, EffectsRackState } from "../../audio/AudioEngine";
import { mergeEffectsOverrides } from "../../data/effectsOverrides";
import { DEFAULT_FX_STATE } from "../../audio/EffectsRack";
import { generateEuclidean } from "../../audio/Euclidean";
import { useDensityPreference } from "../../hooks/useDensityPreference";
import { useGs1Setting } from "../../features/sequencer/useGs1Setting";
import { DEFAULT_SYNTH_PRESETS } from "../../audio/PolySynth";
import { renameTrackCommand, setArrangementTempoMapCommand, setTrackParentCommand, setArrangementTimeSignatureCommand, setTrackGs1PatchCommand, setTrackInstrumentCommand } from "../../data/arrangementHistory";
import { SYNTH_PRESETS } from "../../data/synthPresets.generated";
import { UserPresetList } from "./UserPresetList";
import { Gs1PresetPreview } from "../../audio/gs1/Gs1PresetPreview";
import { deleteUserPreset, exportUserPreset, renameUserPreset, saveUserPreset } from "../../data/userPresets";
import type { UserPreset } from "../../data/userPresets";
import { loadUserPresets, updateUserPresets } from "../../features/arrangement/userPresetStore";
const SYNTH_PRESET_KEYS = Object.keys(DEFAULT_SYNTH_PRESETS);
import { FirstRunPrompt } from "../onboarding/FirstRunPrompt";
import { ArrangementClickTrackV2 } from "./ArrangementClickTrackV2";
import { useFirstRunPrompt } from "../../features/sequencer/hooks/useFirstRunPrompt";
import { addTrackNotes, varyArrangementNotes } from "../../data/arrangementEdits";
import { useMidiInput } from "../../features/sequencer/hooks/useMidiInput";
export
const TIME_SIGNATURES = ["4/4", "3/4", "5/4", "6/8", "7/8", "12/8"] as const;
const SNAP_VALUES = ["1/1", "1/2", "1/4", "1/8", "1/16", "1/32"] as const;
export type SnapValue = (typeof SNAP_VALUES)[number];
const DEFAULT_SNAP: SnapValue = "1/1";
export const SNAP_BARS: Record<SnapValue, number> = { "1/1": 1, "1/2": 0.5, "1/4": 0.25, "1/8": 0.125, "1/16": 0.0625, "1/32": 0.03125 };
const ZOOM_FACTOR = 1.5;
const noEngineRef: React.MutableRefObject<AudioEngine | null> = { current: null };
export interface ArrangementViewV2Props {
  songId: string;
  capture: () => Promise<CaptureOutcome>;
  initialArrangement?: ArrangementV2;
  onArrangementChange?: (arrangement: ArrangementV2) => void;
  onCreateProject?: (name: string, arrangement: ArrangementV2) => void;
  loadProblem?: string;
  bar?: number;
  player?: ArrangementPlayer;
  instruments?: readonly InstrumentChoice[];
  playheadBar?: number;
  initialAutoPlay?: boolean;
  onClearInitialAutoPlay?: () => void;
  currentSong?: () => { chain: string[]; sections: unknown[] } | undefined;
  engineRef?: React.MutableRefObject<AudioEngine | null>;
  onOpenHelp?: (chapterId?: string) => void;
  setTransportLoopRange?: (range: [number, number] | null) => void;
  seekTransport?: (step: number) => number | undefined;
}
function ToolbarDivider({ label }: { label: string }) {
  return (
    <span aria-hidden="true" data-toolbar-divider={label} className="mx-1 flex shrink-0 items-center gap-1.5 self-stretch">
      <span className="h-6 w-px bg-[rgb(var(--d-line))]" />
      <span className="text-[9px] uppercase tracking-widest text-text opacity-45">{label}</span>
    </span>
  );
}
export function ArrangementViewV2({ currentSong, songId, capture, bar = 0, player, instruments, playheadBar, initialArrangement, onArrangementChange, onCreateProject, loadProblem, setTransportLoopRange, seekTransport, initialAutoPlay, onClearInitialAutoPlay, engineRef , onOpenHelp }: ArrangementViewV2Props) {
  const { t, isZh } = useLanguage();
  useDensityPreference();
  const [choosing, setChoosing] = useState(initialArrangement === undefined);
  const [arrangement, setArrangement] = useState<ArrangementV2>(() => initialArrangement ?? createArrangementFromTemplate(songId, undefined, "synth"));
  const { commit, undo: undoEdit, redo: redoEdit, canUndo, canRedo, undoAction, redoAction } = useArrangementHistory(arrangement, setArrangement);
  const [selectedTrackId, setSelectedTrackId] = useState<string | undefined>(undefined);
  const previewRef = useRef<{ play: (code: string) => Promise<{ sounded: boolean; problem?: string }>; stop: () => void; dispose: () => void } | null>(null);
  const [previewProblem, setPreviewProblem] = useState<string | undefined>(undefined);
  useEffect(() => {
    const context = engineRef?.current?.audioContext ?? null;
    const dest = engineRef?.current?.musicDestination ?? null;
    if (context === null || dest === null) return undefined;
    const yard = new Gs1PresetPreview({ context, dest, role: "lead", genreId: null });
    previewRef.current = yard;
    return () => {
      previewRef.current = null;
      yard.dispose();
    };
  }, [engineRef]);
  const onAuditionPreset = useCallback((preset: { shareCode: string }) => {
    const yard = previewRef.current;
    if (yard === null) {
      setPreviewProblem(t("user_preset_audition_failed"));
      return;
    }
    setPreviewProblem(undefined);
    void yard.play(preset.shareCode).then((outcome) => {
      if (!outcome.sounded) setPreviewProblem(outcome.problem ?? t("user_preset_audition_failed"));
    });
  }, [t]);
  const onTempoMapChange = useCallback(
    (before: readonly { atBar: number; bpm: number; curve?: "jump" | "linear" }[], after: readonly { atBar: number; bpm: number; curve?: "jump" | "linear" }[]) => {
      const command = setArrangementTempoMapCommand(before, after);
      if (command !== undefined) commit(command);
      return command !== undefined;
    },
    [commit]
  );
  const folderOptionsFor = useCallback(
    (track: { id: string; parentId?: string }): { id: string; name: string }[] => {
      const forbidden = new Set<string>([track.id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const row of arrangement.tracks) {
          if (row.parentId !== undefined && forbidden.has(row.parentId) && !forbidden.has(row.id)) {
            forbidden.add(row.id);
            grew = true;
          }
        }
      }
      return arrangement.tracks
        .filter((row) => row.kind === "folder" && !forbidden.has(row.id))
        .map((row) => ({ id: row.id, name: row.name }));
    },
    [arrangement.tracks]
  );
  const userPresetTrack = useMemo(() => {
    const chosen = selectedTrackId === undefined ? undefined : arrangement.tracks.find((row) => row.id === selectedTrackId);
    if (chosen?.kind === "synth") return chosen;
    return arrangement.tracks.find((track) => track.kind === "synth");
  }, [arrangement.tracks, selectedTrackId]);
  const [devicePresets, setDevicePresets] = useState<UserPreset[]>([]);
  useEffect(() => {
    let live = true;
    void loadUserPresets()
      .then((rows) => {
        if (live) setDevicePresets(rows);
      })
      // A storage failure leaves the list empty rather than breaking the view; the console reports storage health elsewhere.
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);
  const [openAutomationFor, setOpenAutomationFor] = useState<string[]>([]);
  const [automationParameterFor, setAutomationParameterFor] = useState<Record<string, string>>({});
  const [rollSelection, setRollSelection] = useState<readonly { pitch: number; startBeats: number }[]>([]);
  const [semitones, setSemitones] = useState(12);
  const [stripBar, setStripBar] = useState(0);
  const [editor, setEditor] = useState<"roll" | "score">("roll");
  const [pixelsPerBar, setPixelsPerBar] = useState(DEFAULT_PX_PER_BAR);
  const [snap, setSnap] = useState<SnapValue>(DEFAULT_SNAP);
  const editableTrackId =
    selectedTrackId ??
    arrangement.tracks.find((track) => (arrangement.notesByTrack?.[track.id]?.length ?? 0) > 0)?.id;
  const setSelectionVelocity = (velocity: number) => {
    if (editableTrackId === undefined || rollSelection.length === 0) return;
    for (const mark of rollSelection) {
      const before = (arrangement.notesByTrack?.[editableTrackId] ?? []).find(
        (note) => note.pitch === mark.pitch && note.startBeats === mark.startBeats
      )?.velocity;
      commit(setTrackNoteVelocityCommand(editableTrackId, mark, before, velocity));
    }
  };
  const selectionVelocity = (() => {
    const first = rollSelection[0];
    if (editableTrackId === undefined || first === undefined) return 100;
    const note = (arrangement.notesByTrack?.[editableTrackId] ?? []).find(
      (candidate) => candidate.pitch === first.pitch && candidate.startBeats === first.startBeats
    );
    return note?.velocity ?? 100;
  })();
  const [snapOn, setSnapOn] = useState(true);
  const [loopRange, setLoopRange] = useState<LoopRange | undefined>(undefined);
  const [euclideanPulses, setEuclideanPulses] = useState(3);
  const [fxState, setFxState] = useState<EffectsRackState | undefined>(undefined);
  useEffect(() => {
    const rack = engineRef?.current?.getMasterFxRack();
    if (rack) setFxState(rack.getState());
  }, [engineRef, player]);
  const patchEffectsRack = useCallback(
    (patch: Partial<EffectsRackState>) => {
      const current = fxState ?? DEFAULT_FX_STATE;
      const next = { ...current, ...patch };
      const engineNow = engineRef?.current;
      if (engineNow) {
        engineNow.setMasterFilter(next.filterEnabled, next.filterCutoff, next.filterQ, next.filterType);
        engineNow.setMasterSaturation(next.saturationEnabled, next.saturationDrive);
        engineNow.setMasterChorus(next.chorusEnabled, next.chorusMix, next.chorusRate);
        engineNow.setMasterBitcrusher(next.bitcrusherEnabled, next.bitDepth);
        engineNow.setEffectsOverrides(mergeEffectsOverrides(engineNow.getEffectsOverrides(), { rack: { ...next } }));
      }
      setFxState(next);
    },
    [engineRef, fxState]
  );
  const toggleFx = useCallback(
    (key: "filterEnabled" | "saturationEnabled" | "chorusEnabled" | "bitcrusherEnabled") => {
      const engineNow = engineRef?.current;
      if (!engineNow) return;
      const current = fxState ?? DEFAULT_FX_STATE;
      const on = !current[key];
      if (key === "filterEnabled") engineNow.setMasterFilter(on, current.filterCutoff, current.filterQ, current.filterType);
      else if (key === "saturationEnabled") engineNow.setMasterSaturation(on, current.saturationDrive);
      else if (key === "chorusEnabled") engineNow.setMasterChorus(on, current.chorusMix, current.chorusRate);
      else engineNow.setMasterBitcrusher(on, current.bitDepth);
      setFxState({ ...current, [key]: on });
    },
    [engineRef, fxState]
  );
  const [playStartBar, setPlayStartBar] = useState(0);
  const [openLibraryFor, setOpenLibraryFor] = useState<string | undefined>(undefined);
  const [played, setPlayed] = useState<number | undefined>(undefined);
  const noteEventCount = useMemo(
    () => Object.values(arrangement.notesByTrack ?? {}).reduce((total, notes) => total + notes.length, 0),
    [arrangement.notesByTrack]
  );
  const [playProblem, setPlayProblem] = useState<string | undefined>(undefined);
  const [preparing, setPreparing] = useState(false);
  const [midiNotice, setMidiNotice] = useState<string | undefined>(undefined);
  const midiPattern = useMemo(
    () => compileArrangementToPattern(arrangement, arrangement.notesByTrack ?? {}),
    [arrangement]
  );
  useMidiInput({ pattern: midiPattern, engineRef: engineRef ?? noEngineRef, isZh, showToast: setMidiNotice, isKeyboardMode: true });
  const saveStatus = useSyncExternalStore(subscribeArrangementSaveStatus, getArrangementSaveStatusSnapshot);
  const bars = arrangement.bars ?? 8;
  const headerBars = arrangement.tracks.length === 0 ? 0 : bars;
  const laneWidth = Math.max(1, headerBars) * pixelsPerBar;
  const trackFor = (trackId: string) => arrangement.tracks.find((candidate) => candidate.id === trackId);
  const noteFor = (trackId: string, at: { pitch: number; startBeats: number }) =>
    (arrangement.notesByTrack?.[trackId] ?? []).find((note) => note.pitch === at.pitch && note.startBeats === at.startBeats);
  const onAddTrack = useCallback(
    (kind: TrackKindV2, name: string) => {
      const command = addTrackCommand(kind, name);
      commit(command);
      setSelectedTrackId(command.addedTrackId);
    },
    [commit]
  );
  const selected = useMemo(() => arrangement.tracks.find((track) => track.id === selectedTrackId), [arrangement, selectedTrackId]);
  const scoreNotes = useMemo(() => (selected ? (arrangement.notesByTrack?.[selected.id] ?? []) : []), [arrangement, selected]);
  const files = useArrangementFileActions({
    arrangement,
    onArrangement: setArrangement,
    scoreNotes,
    scoreBars: bars,
    ...(selected ? { scoreTitle: selected.name } : {}),
    ...(currentSong === undefined ? {} : { currentSong }),
  });
  const toggleLoop = useCallback(() => {
    setLoopRange((current) => (current ? undefined : loopRangeAt(bars, stripBar)));
  }, [bars, stripBar]);
  const onRegionChange = useCallback(
    (trackId: string, before: TrackRegion, after: TrackRegion) => {
      commit(setTrackRegionCommand(trackId, before, after));
    },
    [commit]
  );
  const [playing, setPlaying] = useState(false);
  const firstRunPrompt = useFirstRunPrompt({ isPlaying: playing });
  const [gs1Enabled, setGs1Enabled] = useGs1Setting(engineRef?.current ?? null);
  const [hasPosition, setHasPosition] = useState(false);
  const playheadRef = useRef<HTMLSpanElement | null>(null);
  const positionRef = useRef<HTMLSpanElement | null>(null);
  const playheadBarRef = useRef(playheadBar ?? 0);
  const transport = player?.transport;
  const liveTransport = transport !== undefined;
  const stepsPerBar = stepsPerBarFor(arrangement.timeSignature);
  const seekPatternSteps = useMemo(() => {
    if (seekTransport === undefined) return undefined;
    return midiPattern.totalSteps ?? midiPattern.tracks[0]?.steps.length ?? STEPS_PER_BAR;
  }, [seekTransport, midiPattern]);
  const onRulerSelect = useCallback(
    (next: number) => {
      setStripBar(next);
      const limit = seekPatternSteps === undefined ? Number.POSITIVE_INFINITY : Math.max(0, seekPatternSteps - 1);
      const target = Math.min(next * stepsPerBar, limit);
      const landed = seekTransport?.(target);
      setPlayStartBar(Math.floor((landed ?? target) / stepsPerBar));
      player?.pause?.();
    },
    [stepsPerBar, seekPatternSteps, seekTransport, player]
  );
  const transportLoopRange = useMemo(() => {
    if (setTransportLoopRange === undefined || loopRange === undefined) return null;
    const patternSteps = midiPattern.totalSteps ?? midiPattern.tracks[0]?.steps.length ?? STEPS_PER_BAR;
    return loopStepsFor(loopRange, stepsPerBar, patternSteps);
  }, [setTransportLoopRange, loopRange, stepsPerBar, midiPattern]);
  useEffect(() => {
    setTransportLoopRange?.(transportLoopRange);
  }, [setTransportLoopRange, transportLoopRange]);
  useEffect(() => {
    if (transport === undefined) return;
    let lastLeftPx = Number.NaN;
    let lastBarNumber = -1;
    let lastBeatNumber = -1;
    const apply = ({ step, playing: running }: ArrangementTransportState) => {
      const bar = step / stepsPerBar;
      playheadBarRef.current = bar;
      const line = playheadRef.current;
      const leftPx = bar * pixelsPerBar;
      if (line && leftPx !== lastLeftPx) {
        lastLeftPx = leftPx;
        line.style.left = `${leftPx}px`;
      }
      const readout = positionRef.current;
      if (readout) {
        const barNumber = Math.floor(bar) + 1;
        const beatNumber = Math.floor((step % stepsPerBar) / STEPS_PER_BEAT) + 1;
        if (barNumber !== lastBarNumber || beatNumber !== lastBeatNumber) {
          lastBarNumber = barNumber;
          lastBeatNumber = beatNumber;
          readout.textContent = `${barNumber}.${beatNumber}`;
          readout.title = t("arrangement_position_value", { bar: String(barNumber), beat: String(beatNumber) });
        }
      }
      setPlaying((current) => (current === running ? current : running));
      const returnable = running || step > 0;
      setHasPosition((current) => (current === returnable ? current : returnable));
    };
    apply(transport.read());
    return transport.subscribe(apply);
    /**
     * ⭐ `choosing` is a dependency because **the two nodes do not exist until the project panel is dismissed** — the arrangement is behind Logic's "Choose a Project", and an effect that ran only at mount would write to two null refs and never be
     * given another chance until the first step of a play. That is the difference between a readout that says bar one and a readout that says nothing at all.
     */
  }, [transport, pixelsPerBar, stepsPerBar, choosing, t]);
  const reportArrangement = onArrangementChange;
  useEffect(() => {
    if (reportArrangement === undefined) return;
    reportArrangement(arrangement);
  }, [arrangement, reportArrangement]);
  const handleUndo = useCallback(() => {
    announcer.announce(t(undoEdit() ? "transport_undo_done" : "transport_nothing_to_undo"));
  }, [undoEdit, t]);
  const handleRedo = useCallback(() => {
    announcer.announce(t(redoEdit() ? "transport_redo_done" : "transport_nothing_to_redo"));
  }, [redoEdit, t]);
  useEffect(() => {
    const isTextEntryTarget = (el: HTMLElement | null): boolean => {
      if (!el || typeof el.closest !== "function") return false;
      if (el.isContentEditable) return true;
      const editableHost = el.closest<HTMLElement>("[contenteditable]");
      if (editableHost && editableHost.isContentEditable) return true;
      const control = el.closest<HTMLElement>("input, textarea, select");
      if (!control) return false;
      if (control.tagName === "TEXTAREA" || control.tagName === "SELECT") return true;
      const type = (control as HTMLInputElement).type?.toLowerCase() || "text";
      return type !== "range";
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (typeof document !== "undefined" && document.querySelector('[role="dialog"][aria-modal="true"]') !== null) return;
      if (isTextEntryTarget(event.target as HTMLElement | null)) return;
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "z") {
        event.preventDefault();
        if (event.shiftKey) handleRedo();
        else handleUndo();
      } else if (key === "y") {
        event.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleUndo, handleRedo]);
  const play = useCallback(async () => {
    if (player === undefined) return;
    setPreparing(true);
    setTransportLoopRange?.(transportLoopRange);
    const result = await playArrangementV2(arrangement, arrangement.notesByTrack ?? {}, player);
    setPreparing(false);
    setPlayed(result.planned);
    setPlayProblem(result.reason ?? result.problems?.join("; "));
    if (result.reason === undefined) announcer.announce(t("transport_playback_started"));
  }, [arrangement, player, t, setTransportLoopRange, transportLoopRange]);
  useInitialAutoPlay({
    requested: Boolean(initialAutoPlay),
    ready: Boolean(player),
    play,
    onConsumed: () => onClearInitialAutoPlay?.(),
  });
  const stop = useCallback(() => {
    player?.stop?.();
    setPlayed(undefined);
    setPlayProblem(undefined);
    announcer.announce(t("transport_playback_stopped"));
  }, [player, t]);
  const pause = useCallback(() => {
    player?.pause();
    announcer.announce(t("transport_playback_paused"));
  }, [player, t]);
  const togglePlay = useCallback(() => {
    const running = player?.transport?.read().playing ?? playing;
    if (running) {
      pause();
      return;
    }
    void play();
  }, [player, playing, play, pause]);
  const auditioned = useRef<number | undefined>(undefined);
  const releaseAudition = useCallback(() => {
    const midi = auditioned.current;
    auditioned.current = undefined;
    if (midi !== undefined) player?.releaseNote?.({ midi, trackId: selectedTrackId });
  }, [player, selectedTrackId]);
  useEffect(() => releaseAudition, [releaseAudition]);
  if (choosing) {
    return (
      <div className="flex flex-col gap-2">
        {/**
         * ⭐ **A stored project this build could not read is said out loud, above the chooser.**
         *
         * `docs/OPEN_WORK.md` §27.2 draws the line exactly here: refusing to read an arrangement whose track kind no
         * longer exists is not a compatibility cost, it is "do not hide a breakage". The sentence names the field
         * (it comes from the validator), so the alternative — a chooser drawn in silence over work that is still on
         * disk — is not what a person sees.
         */}
        {loadProblem !== undefined && (
          <p data-testid="arrangement-load-problem" role="alert" className="p-3 text-xs text-text">
            {`${t("arrangement_load_problem")}: ${loadProblem}`}
          </p>
        )}
        <NewProjectPanelV2
          onCreate={async (templateId, blankKind, name, genreId) => {
            const chosenGenre = genreId === undefined ? undefined : await loadGenre(genreId);
            const created = chosenGenre
              ? arrangementSeededFromGenre(songId, chosenGenre)
              : createArrangementFromTemplate(songId, templateId, blankKind);
            setArrangement(created);
            setSelectedTrackId(undefined);
            setChoosing(false);
            onCreateProject?.(name, created);
          }}
        />
      </div>
    );
  }
  const toolButton =
    "h-11 shrink-0 rounded border border-[rgb(var(--d-line))] px-2 text-xs text-text transition-colors hover:border-[rgb(var(--d-accent))]/60 hover:bg-white/5 disabled:opacity-50";
  const toolButtonActive =
    "h-11 shrink-0 rounded border border-[rgb(var(--d-accent))] bg-[rgb(var(--d-accent))] px-2 text-xs font-bold text-[rgb(var(--d-on-accent))] disabled:opacity-50";
  const toolButtonIcon =
    "flex h-11 w-11 shrink-0 items-center justify-center rounded border border-[rgb(var(--d-line))] text-text disabled:opacity-50";
  return (
    <div data-testid="arrangement-view-v2" className="flex flex-col gap-2 p-2 text-text">
      {/**
       * ⭐ **One global toolbar** (§8 item 1), 44 px tall. Live's Control Bar is the model: transport, position,
       * tempo, grid and zoom in one strip rather than scattered over the surface, because a person adjusting the
       * grid should not have to find which panel owns it today.
       *
       * It is one row of controls at `--arr-toolbar-h` and may wrap on a narrow window; wrapping is the right failure
       * here, because the alternative is shrinking a target below the 44 px the surface is held to.
       */}
      {/**
        * ⭐ **The first-run hint gets its own row, above the toolbar** (reported: with it visible, Import/Export dropped to
        * a line of its own — reproduced at 1469 CSS px, the width of the reporter's own screenshot).
        *
        * The toolbar's own note says wrapping is its right failure rather than shrinking a target below 44 px, and that
        * stance is kept here: the newcomer yields, not the controls. Inside the transport group the hint took ~506 px of a
        * wrapping row, so every group after it moved down one; as a row of its own it costs the toolbar nothing and still
        * sits directly above Play, which is where it points.
        */}
      <FirstRunPrompt visible={firstRunPrompt.visible} onDismiss={firstRunPrompt.dismiss} />
      <div data-testid="arrangement-toolbar" role="toolbar" aria-label={t("arrangement_toolbar_label")} className="flex flex-wrap items-center gap-1" style={{ minHeight: "var(--arr-toolbar-h)" }}>
        {/**
          * ⭐ **The two editing actions the studio's grid had.** A ramp is craft and a quantiser is time-keeping. Both act on
          * the selected track, or on the first track that actually carries notes, so an arrangement with music in it is never
          * a dead end when nothing is selected.
          */}
        <span className="flex items-center gap-1">
        <ToolbarDivider label={t("arrangement_group_edit")} />
        <button
          type="button"
          data-testid="arrangement-ramp-velocity"
          className="px-2 py-1 rounded text-xs text-text opacity-90 min-h-11 sm:min-h-0"
          disabled={editableTrackId === undefined}
          onClick={() => {
            if (editableTrackId === undefined) return;
            commit(setterCommand("Ramp velocity", (_current, value) => value, arrangement, rampArrangementNoteVelocity(arrangement, editableTrackId)));
          }}
        >
          {t("arrangement_ramp_velocity")}
        </button>
        <button
          type="button"
          data-testid="arrangement-quantize-lengths"
          className="px-2 py-1 rounded text-xs text-text opacity-90 min-h-11 sm:min-h-0"
          disabled={editableTrackId === undefined}
          onClick={() => {
            if (editableTrackId === undefined) return;
            const divisor = Number(snap.split("/")[1]) || 16;
            commit(setterCommand("Quantise lengths", (_current, value) => value, arrangement, quantizeArrangementNoteLengths(arrangement, editableTrackId, 4 / divisor)));
          }}
        >
          {t("arrangement_quantise_lengths")}
        </button>
        {/**
          * ⭐ **A copy placed by the selection's own length.** One command, so one undo, and the notes it lands on are the
          * notes it wrote — read from the arrangement rather than from the mark, which carries a pitch and a start and no more.
          */}
        {/**
          * ⭐ **One note's velocity, acting on the roll's own selection.**
          *
          * The measurement behind it: a note element carried `data-length` and no velocity, and the only velocity
          * controls were the slider for notes **not yet written** and the whole-track ramp — so "the strings are too
          * loud on beat 3" had no answer. This follows the neighbours' idiom (the copy and quantise actions act on
          * `rollSelection`, and an edit goes through the command path so one press is one undo), and it is disabled
          * until something is selected rather than silently doing nothing.
          */}
        <label className="flex items-center gap-1 text-xs text-text opacity-90">
          <span className="font-mono text-[10px] uppercase tracking-widest text-text-sub">Velocity</span>
          <input
            type="range"
            min={1}
            max={127}
            data-testid="arrangement-selection-velocity"
            className="h-1 w-20 accent-accent"
            disabled={editableTrackId === undefined || rollSelection.length === 0}
            value={selectionVelocity}
            onChange={(event) => setSelectionVelocity(Number(event.target.value))}
          />
        </label>
        <button
          type="button"
          data-testid="arrangement-copy-selection"
          className="px-2 py-1 rounded text-xs text-text opacity-90 min-h-11 sm:min-h-0"
          disabled={editableTrackId === undefined || rollSelection.length === 0}
          onClick={() => {
            if (editableTrackId === undefined || rollSelection.length === 0) return;
            const from = Math.min(...rollSelection.map((mark) => mark.startBeats));
            const to = Math.max(...rollSelection.map((mark) => mark.startBeats));
            const delta = to > from ? to - from : 1;
            const notes = arrangement.notesByTrack?.[editableTrackId] ?? [];
            const marked = new Set(rollSelection.map((mark) => `${mark.pitch}@${mark.startBeats}`));
            const copies = notes
              .filter((note) => marked.has(`${note.pitch}@${note.startBeats}`))
              .map((note) => ({ ...note, startBeats: note.startBeats + delta }));
            const landed = new Set(copies.map((note) => `${note.pitch}@${note.startBeats}`));
            const kept = notes.filter((note) => !landed.has(`${note.pitch}@${note.startBeats}`));
            const after = { ...arrangement, notesByTrack: { ...arrangement.notesByTrack, [editableTrackId]: [...kept, ...copies] } };
            commit(setterCommand("Copy selection", (_current, value) => value, arrangement, after));
          }}
        >
          {t("arrangement_copy_selection")}
        </button>
        {/**
          * ⭐ **Legato: each marked note reaches the next one.** The model's own rule, committed as one command so one press is
          * one undo. It acts on the rectangle the marks cover, which is exactly the marks themselves after a drag.
          */}
        <button
          type="button"
          data-testid="arrangement-legato-selection"
          className="px-2 py-1 rounded text-xs text-text opacity-90 min-h-11 sm:min-h-0"
          disabled={editableTrackId === undefined || rollSelection.length === 0}
          onClick={() => {
            if (editableTrackId === undefined || rollSelection.length === 0) return;
            const marks = rollSelection;
            const rect = {
              fromBeats: Math.min(...marks.map((mark) => mark.startBeats)),
              toBeats: Math.max(...marks.map((mark) => mark.startBeats)),
              pitchFrom: Math.min(...marks.map((mark) => mark.pitch)),
              pitchTo: Math.max(...marks.map((mark) => mark.pitch)),
            };
            const after = legatoNotesInRect(arrangement, editableTrackId, rect, { loopEndBeats: bars * 4, only: marks });
            commit(setterCommand("Legato", (_current, value) => value, arrangement, after));
          }}
        >
          Legato
        </button>
        {/**
          * ⭐ **The two shapes the older grid could stamp.** Both act on the marks, so a note nobody marked is left alone, and
          * both commit one command so one press is one undo. Directions and chord types come next; today each takes its default.
          */}
        <button
          type="button"
          data-testid="arrangement-arpeggiate-selection"
          className="px-2 py-1 rounded text-xs text-text opacity-90 min-h-11 sm:min-h-0"
          disabled={editableTrackId === undefined || rollSelection.length === 0}
          onClick={() => {
            if (editableTrackId === undefined || rollSelection.length === 0) return;
            const marks = rollSelection;
            const rect = {
              fromBeats: Math.min(...marks.map((mark) => mark.startBeats)),
              toBeats: Math.max(...marks.map((mark) => mark.startBeats)),
              pitchFrom: Math.min(...marks.map((mark) => mark.pitch)),
              pitchTo: Math.max(...marks.map((mark) => mark.pitch)),
            };
            const after = arpeggiateNotesInRect(arrangement, editableTrackId, rect, { only: marks });
            commit(setterCommand("Arpeggiate", (_current, value) => value, arrangement, after));
          }}
        >
          Arpeggio
        </button>
        {/**
          * ⭐ **Humanise — the one feature of the three that the live editor did not have.** Chord stamping and arpeggiation
          * were already exposed (`stampChordInRect`, `arpeggiateNotesInRect`), and the arrangement's velocity *ramp* is a
          * crescendo rather than a humanisation. This varies each marked note's velocity by a deterministic offset derived
          * from its position and pitch, so the same bars humanise the same way every time — which is what makes it one
          * reproducible undo step rather than a roll of the dice.
          *
          * With marks it touches exactly those notes; with none it humanises the whole lane, which is what a person means by
          * "humanise this track". One press, one command, one undo.
          */}
        <button
          type="button"
          data-testid="arrangement-humanize-selection"
          className="px-2 py-1 rounded text-xs text-text opacity-90 min-h-11 sm:min-h-0"
          disabled={editableTrackId === undefined}
          title={t("arrangement_humanize_hint")}
          onClick={() => {
            if (editableTrackId === undefined) return;
            const after = humanizeArrangementNoteVelocity(arrangement, editableTrackId, { ...(rollSelection.length === 0 ? {} : { only: rollSelection }) });
            commit(setterCommand("Humanise velocity", (_current, value) => value, arrangement, after));
          }}
        >
          {t("arrangement_humanize")}
        </button>
        {/* Inspire Me: the same part, varied. Chance lives in the function's default source, not in this call. */}
        <button
          type="button"
          data-testid="arrangement-inspire-me"
          className="px-2 py-1 rounded text-xs text-text opacity-90 min-h-11 sm:min-h-0"
          disabled={selectedTrackId === undefined}
          onClick={() => {
            if (selectedTrackId === undefined) return;
            const after = varyArrangementNotes(arrangement, selectedTrackId, { intensity: "medium" });
            if (after === arrangement) return;
            commit(setterCommand("Inspire Me", (_current, value) => value, arrangement, after));
          }}
        >
          Inspire Me
        </button>
        {/* Euclidean: a rhythm spread as evenly as its pulse count allows, written as notes. */}
        <label className="flex items-center gap-1 text-xs text-text-sub">
          <input
            type="number"
            min={1}
            max={16}
            value={euclideanPulses}
            onChange={(e) => setEuclideanPulses(Math.max(1, Math.min(16, Number(e.target.value) || 1)))}
            data-testid="arrangement-euclidean-pulses"
            aria-label={t("arrangement_euclidean_pulses")}
            className="min-h-11 sm:min-h-0 w-10 rounded border border-white/10 bg-transparent px-1 py-0.5 text-text"
          />
          <button
            type="button"
            data-testid="arrangement-euclidean"
            className="px-2 py-1 rounded text-xs text-text opacity-90 min-h-11 sm:min-h-0"
            disabled={selectedTrackId === undefined}
            onClick={() => {
              if (selectedTrackId === undefined) return;
              const grid = 4 / stepsPerBar;
              const steps = (arrangement.bars ?? 1) * stepsPerBar;
              const pattern = generateEuclidean(steps, Math.min(euclideanPulses, steps), 0);
              const notes = pattern.flatMap((on, index) =>
                on === 0 ? [] : [{ pitch: 60, startBeats: index * grid, lengthBeats: grid, velocity: 100 }]
              );
              if (notes.length === 0) return;
              commit(setterCommand("Euclidean", (_current, value) => value, arrangement, addTrackNotes(arrangement, selectedTrackId, notes)));
            }}
          >
            Euclidean
          </button>
        </label>
        {/**
          * ⭐ **The three forms, at the arrangement layer.** A form is a decision about the arrangement's length, so each button
          * commits the same command the length field does — one command, one undo — and the notes are left exactly as they are,
          * which is what makes picking one form and picking another reversible.
          */}
        </span>
        <span className="flex items-center gap-1">
        <ToolbarDivider label={t("arrangement_group_form")} />
        <button
          type="button"
          data-testid="arrangement-form-loop"
          className="px-2 py-1 rounded text-xs text-text opacity-90 min-h-11 sm:min-h-0"
          onClick={() =>
            commit(
              setterCommand("Form: loop", (_current, value) => value, arrangement, applyForm(arrangement, "loop"))
            )
          }
        >
          Loop
        </button>
        <button
          type="button"
          data-testid="arrangement-form-club"
          className="px-2 py-1 rounded text-xs text-text opacity-90 min-h-11 sm:min-h-0"
          onClick={() =>
            commit(
              setterCommand("Form: club", (_current, value) => value, arrangement, applyForm(arrangement, "club"))
            )
          }
        >
          Club
        </button>
        <button
          type="button"
          data-testid="arrangement-form-song"
          className="px-2 py-1 rounded text-xs text-text opacity-90 min-h-11 sm:min-h-0"
          onClick={() =>
            commit(
              setterCommand("Form: song", (_current, value) => value, arrangement, applyForm(arrangement, "song"))
            )
          }
        >
          Song
        </button>
        {/**
          * ⭐ **Transposing a marked span.** The older editor moved a section by a stated interval, and this is the same idea at
          * this layer: the marks give the span, the field gives the interval, and one command moves it — so one press is one
          * undo, and transposing by the negative interval brings the music back exactly.
          */}
        </span>
        <span className="flex items-center gap-1">
        <ToolbarDivider label={t("arrangement_group_harmony")} />
        <label className="flex items-center gap-1 text-xs text-text opacity-90">
          ±
          <input
            type="number"
            aria-label="semitones"
            data-testid="arrangement-transpose-semitones"
            value={semitones}
            onChange={(event) => setSemitones(Number(event.target.value))}
            className="min-h-11 h-11 sm:h-6 w-12 rounded border border-[rgb(var(--d-line))] bg-transparent px-1 font-['JetBrains_Mono'] text-[10px]"
          />
        </label>
        <button
          type="button"
          data-testid="arrangement-transpose-apply"
          className="px-2 py-1 rounded text-xs text-text opacity-90 min-h-11 sm:min-h-0"
          disabled={editableTrackId === undefined || rollSelection.length === 0}
          onClick={() => {
            if (editableTrackId === undefined || rollSelection.length === 0) return;
            const marks = rollSelection;
            const rect = {
              fromBeats: Math.min(...marks.map((mark) => mark.startBeats)),
              toBeats: Math.max(...marks.map((mark) => mark.startBeats)),
            };
            const after = transposeNotesInRange(arrangement, editableTrackId, rect.fromBeats, rect.toBeats, semitones);
            commit(setterCommand("Transpose", (_current, value) => value, arrangement, after));
          }}
        >
          Transpose
        </button>
        <button
          type="button"
          data-testid="arrangement-stamp-chord"
          className="px-2 py-1 rounded text-xs text-text opacity-90 min-h-11 sm:min-h-0"
          disabled={editableTrackId === undefined || rollSelection.length === 0}
          onClick={() => {
            if (editableTrackId === undefined || rollSelection.length === 0) return;
            const marks = rollSelection;
            const root = marks[0]!.pitch;
            const rect = {
              fromBeats: Math.min(...marks.map((mark) => mark.startBeats)),
              toBeats: Math.max(...marks.map((mark) => mark.startBeats)),
              pitchFrom: Math.min(...marks.map((mark) => mark.pitch)),
              pitchTo: Math.max(...marks.map((mark) => mark.pitch)),
            };
            const after = stampChordInRect(arrangement, editableTrackId, rect, { type: "triad", rootMidi: root, only: marks });
            commit(setterCommand("Stamp chord", (_current, value) => value, arrangement, after));
          }}
        >
          Chord
        </button>
        {/**
         * ⭐ **The transport, with the state the owner reported as missing.**
         *
         * Play follows the studio's own convention rather than inventing one: `Toolbar.tsx` draws the same control as a
         * Play/Pause toggle — its word swaps between `toolbar_play` and `toolbar_pause` and its fill swaps with
         * `isPlaying` — and `useTransportControls.handleTogglePlay` pauses the transport when it is already running. So
         * the word, the fill, `aria-pressed` and the accessible name all change together, and there is no press that
         * does nothing, which is the rule U7 states: "a control that does nothing must say so."
         *
         * ⭐ **The fill is `--d-on-accent` for the ink**, the token that means "the ink that goes on a fill". The
         * neighbouring Loop and Snap buttons use `--d-accent-ink`, which the editor tabs below record as degenerate:
         * in five of the six skins it *is* `--d-accent`, so an accent-ink word on an accent fill measures 1:1. A label
         * nobody can read is the opposite of the indication this change is about.
         */}
        </span>
        <span className="flex items-center gap-1">
        <ToolbarDivider label={t("arrangement_group_transport")} />
        <button
          type="button"
          data-testid="arrangement-play"
          aria-pressed={playing}
          aria-label={playing ? t("arrangement_pause") : t("arrangement_play")}
          title={playing ? t("arrangement_pause") : t("arrangement_play")}
          className={playing ? toolButtonActive : toolButton}
          disabled={player === undefined}
          onClick={togglePlay}
        >
          {playing ? t("arrangement_pause") : t("arrangement_play")}
        </button>
        {/**
         * **Stop, because the sampler's notes are started on the audio clock and the engine's transport cannot reach them.** Without it, pressing play on a piano arrangement and then wanting it to
         * stop left every scheduled note ringing — the arrangement player is the only object that holds those voices, so only this button can silence them.
         *
         * ⭐ **And the other half, which was missing** — see `playerFromEngine.stopTransport`: the button spliced those
         * voices and never called `AudioEngine.stop()`, so the lane voices kept sounding and no `CLOCK_STOP` was ever
         * published. Both halves are one call now.
         *
         * ⭐ Its disabled state is the transport's rather than a guess: **when the player can report its position, this is
         * live exactly while a stop would return the transport somewhere** — running, *or* paused on a position it
         * holds (see `hasPosition`; a real pause is what made that second case load-bearing). A player that cannot
         * report (an engine-shaped object with `stop` and no `transport`) leaves it enabled, because "unknown" is not
         * "stopped".
         */}
        <button
          type="button"
          data-testid="arrangement-stop"
          aria-label={t("arrangement_stop")}
          title={t("arrangement_stop")}
          className={toolButton}
          disabled={player?.stop === undefined || (liveTransport && !hasPosition)}
          onClick={stop}
        >
          {t("arrangement_stop")}
        </button>
        {/*
          Record, which used to be buried in the detail panel: the brief's item 1 puts it in the transport. Disabled
          with no track selected, because a take recorded with nowhere to go is captured and dropped — the failure the
          `onTake` seam exists to prevent, and one the toolbar makes easier to hit than the old panel did.
        */}
        <RecordButtonV2 capture={capture} disabled={selected === undefined} onTake={(planned) => selected !== undefined && commit(addTakeCommand(selected, planned))} />
        {/**
         * ⭐ **The transport's own report**: the position, and — when there is no engine — why the play button is
         * disabled. It kept its own `data-testid` through the rebuild because these two facts are what the
         * arrangement says about playing, and the criterion that reads them is about the engine seam rather than the
         * layout. It is a sibling of the position readout rather than its container: the position is a value the
         * toolbar draws, and the report is what the transport is doing, and nesting one inside the other made the
         * readout's text look like part of the report.
         */}
        <span data-testid="arrangement-transport" className="flex items-center gap-1">
          {/* ⭐ Said rather than clicked into nothing: without an engine the button is disabled and this explains why. */}
          {player === undefined && <span className="text-[10px] text-text opacity-70">(audio engine not connected yet)</span>}
          {/**
            * ⭐ **"Steps", not "events"** (third evaluation, F13).
            *
            * This read "planned N lane event(s)", and the number is the count of **non-zero steps** — so on a piece where
            * several notes share an onset it is legitimately smaller than the arrangement's note count. The evaluation
            * compared 1,528 against 1,620 offline events and read the difference as 92 missing notes; it was 138 string
            * notes spread over 46 chord onsets, all of them playing. An agent checking itself against this number would
            * have concluded the same wrong thing, so the label names what is counted and the notes are shown beside it.
            */}
          {played !== undefined && (
            <span data-testid="arrangement-played" className="text-[10px] text-text opacity-70">
              {played === 1
                ? t("arrangement_played_step_single", { steps: played })
                : t("arrangement_played_step_plural", { steps: played })}{" "}
              ·{" "}
              {noteEventCount === 1
                ? t("arrangement_played_note_single", { notes: noteEventCount })
                : t("arrangement_played_note_plural", { notes: noteEventCount })}
            </span>
          )}
          {preparing && (
            <span data-testid="arrangement-preparing" className="font-mono text-[10px] uppercase tracking-widest text-text-sub">{t("arrangement_preparing")}</span>
          )}
          <SaveIndicator visible status={saveStatus} />
          {midiNotice !== undefined && (
            <span data-testid="arrangement-midi-notice" className="font-mono text-[10px] uppercase tracking-widest text-text-sub">{midiNotice}</span>
          )}
          {playProblem !== undefined && <span data-testid="arrangement-play-problem" className="text-[10px] text-text opacity-70">{playProblem}</span>}
        </span>
        <span className="flex items-center gap-1">
          <span className="text-[10px] text-text opacity-70">{t("arrangement_position")}</span>
          {/**
           * ⭐ **The transport's position, not the bar the ruler was clicked on — and with a real beat.**
           *
           * It used to be `{stripBar + 1}.1`: the beat was a literal `1` that could never be anything else, and the bar
           * was the *view's* selected bar rather than the transport's, which is the conflation §8 item 4 exists to
           * avoid — "where playback is" and "where the view is looking" are two facts, and this readout is named
           * Position.
           *
           * With a live transport the text is written **per step** by the effect above and there is no React child to
           * fight it. Without one there is no transport position to report, so the selected bar is the honest answer
           * and a host that injects `playheadBar` still gets a readout that agrees with it.
           */}
          <span ref={positionRef} data-testid="arrangement-position" className="rounded border border-[rgb(var(--d-line))] px-1 font-['JetBrains_Mono'] text-xs">
            {liveTransport ? undefined : `${stripBar + 1}.1`}
          </span>
        </span>
        {/**
         * ⭐ **Undo and Redo, in the toolbar, disabled when there is nothing to do.**
         *
         * The shape is the studio toolbar's own undo/redo pair (`Toolbar.tsx`, `data-toolbar-id="undo"`): the same two
         * `lucide` glyphs, the same accessible names from the same dictionary keys (`toolbar_undo_title`,
         * `toolbar_redo_title`), and the same rule that the control is **disabled rather than inert** when its stack is
         * empty. Two surfaces teaching two vocabularies for one action is the thing this avoids.
         *
         * ⭐ **The `disabled` state is the stack's, not a guess**: `canUndo`/`canRedo` are React state inside
         * `useArrangementHistory` (the studio's history records what happens when they are read off refs during render —
         * the button silently never updates), so "nothing to undo" is a control that cannot be pressed rather than one
         * that is pressed and does nothing. Logic's list and Ableton's are the same statement in their own words.
         *
         * `data-undo-action` publishes what the press would undo, which is how the readout "2. Change note length" in
         * Logic's Undo History window is available here at all — and it makes the action-stack model checkable from the
         * DOM rather than only from the words in a tooltip.
         */}
        <span className="ml-2 flex shrink-0 items-center gap-1">
          <button
            type="button"
            data-testid="arrangement-undo"
            data-undo-action={undoAction ?? ""}
            aria-label={t("toolbar_undo_title")}
            title={t("toolbar_undo_title")}
            disabled={!canUndo}
            onClick={handleUndo}
            className={toolButtonIcon}
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="arrangement-redo"
            data-redo-action={redoAction ?? ""}
            aria-label={t("toolbar_redo_title")}
            title={t("toolbar_redo_title")}
            disabled={!canRedo}
            onClick={handleRedo}
            className={toolButtonIcon}
          >
            <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </span>
        </span>
        <span className="flex items-center gap-1">
        <ToolbarDivider label={t("arrangement_group_grid")} />
        {/* Tempo and bars: the arrangement's own declared length and speed, editable where the transport is. */}
        <label className="flex items-center gap-1 text-[10px] text-text opacity-80">
          {t("arrangement_tempo")}
          <input
            type="number"
            min={20}
            max={300}
            aria-label={t("arrangement_tempo_bpm")}
            data-testid="arrangement-tempo"
            value={arrangement.bpm ?? 120}
            onChange={(event) => commit(setArrangementTempoCommand(arrangement.bpm ?? 120, Number(event.target.value)))}
            className="min-h-11 h-11 sm:h-6 w-14 rounded border border-[rgb(var(--d-line))] bg-transparent px-1 font-['JetBrains_Mono'] text-xs text-text"
          />
        </label>
        <label className="flex items-center gap-1 text-[10px] text-text opacity-80">
          {t("arrangement_bars")}
          <input
            type="number"
            min={1}
            max={128}
            aria-label={t("arrangement_bars")}
            data-testid="arrangement-bars"
            value={bars}
            onChange={(event) => commit(setArrangementBarsCommand(bars, Number(event.target.value)))}
            className="min-h-11 h-11 sm:h-6 w-12 rounded border border-[rgb(var(--d-line))] bg-transparent px-1 font-['JetBrains_Mono'] text-xs text-text"
          />
        </label>
        {/**
         * ⭐ **The time signature, which no interface could set** (Web-reachability ledger). A select over the signatures
         * a person actually writes rather than a free-text field: the model *throws* on `"waltz"` on purpose (an
         * assumption must not look like a reading), and a control that can produce a value the model refuses would be a
         * button that fails only after being pressed.
         *
         * `timeSignatureFor` supplies the current value so the select is never blank: an older arrangement has no field
         * at all and means 4/4, which is what every existing file already assumes.
         */}
        <label className="flex items-center gap-1 text-[10px] text-text opacity-80">
          {t("arrangement_time_signature")}
          <select
            aria-label={t("arrangement_time_signature")}
            data-testid="arrangement-time-signature"
            value={arrangement.timeSignature ?? "4/4"}
            onChange={(event) => {
              const command = setArrangementTimeSignatureCommand(arrangement.timeSignature ?? "4/4", event.target.value);
              if (command !== undefined) commit(command);
            }}
            className="min-h-11 h-11 sm:h-6 rounded border border-[rgb(var(--d-line))] bg-[rgb(var(--d-panel))] px-1 font-['JetBrains_Mono'] text-xs text-text"
          >
            {TIME_SIGNATURES.map((signature) => (
              <option key={signature} value={signature}>{signature}</option>
            ))}
          </select>
        </label>
        {/**
         * ⭐ **The tempo map, which no interface could write** (Web-reachability ledger: `setArrangementTempoMap`).
         *
         * The model, the projection into the song input and the renderer have all carried `tempoTrack` — Muse composed a
         * nine-movement piece that had to be split into nine arrangements and stitched outside, because an arrangement could
         * state only one tempo. The single BPM input above stays: it is what an arrangement *without* a map means, and a map
         * is the statement that one number is not enough.
         *
         * ⚠️ **A foldable list rather than a marker lane on the ruler.** A lane is the better surface eventually, but it is a
         * large piece of interaction (drag a marker, snap it, delete it) and what was missing is *stating* a map at all.
         * This states it, testably, without pretending the drag editing exists.
         */}
        {onTempoMapChange && <TempoMapEditor points={arrangement.tempoTrack ?? []} fallbackBpm={arrangement.bpm ?? 120} onCommit={onTempoMapChange} />}
        {/**
         * ⭐ **The snap value is visible text, and the toggle is separate from it** (§8 item 6, §3). Live shows the
         * grid spacing in the ruler's corner for the same reason: a switch that says only "on" answers a question
         * nobody asked, because the question is *on what*. The button that changes the value is therefore not the
         * button that turns snapping on and off.
         */}
        <button
          type="button"
          data-testid="arrangement-snap-cycle"
          aria-label={t("arrangement_snap_cycle")}
          onClick={() => setSnap((current) => SNAP_VALUES[(SNAP_VALUES.indexOf(current) + 1) % SNAP_VALUES.length]!)}
          className="h-11 shrink-0 rounded border border-[rgb(var(--d-line))] px-1 font-['JetBrains_Mono'] text-xs text-text"
        >
          <span className="text-[10px] opacity-70">{t("arrangement_snap")}</span>{" "}
          <span data-testid="arrangement-snap-value">{snap}</span>
        </button>
        <button
          type="button"
          data-testid="arrangement-snap-toggle"
          aria-label={t("arrangement_snap_toggle")}
          title={t("arrangement_snap_toggle")}
          aria-pressed={snapOn}
          onClick={() => setSnapOn((current) => !current)}
          className={`h-11 w-11 shrink-0 rounded border text-xs ${snapOn ? "border-[rgb(var(--d-accent))] bg-[rgb(var(--d-accent))] text-[rgb(var(--d-accent-ink))]" : "border-[rgb(var(--d-line))] text-text"}`}
        >
          #
        </button>
        {/* GS-1: the engine's own setting, through the shared hook. */}
        <button
          type="button"
          data-testid="arrangement-gs1"
          aria-label={t("arrangement_gs1")}
          aria-pressed={gs1Enabled}
          onClick={() => setGs1Enabled(!gs1Enabled)}
          className={`h-11 shrink-0 rounded border px-2 text-xs ${gs1Enabled ? "border-[rgb(var(--d-accent))] bg-[rgb(var(--d-accent))]/15 text-text" : "border-white/10 text-text-sub"}`}
        >
          GS-1
        </button>
        {/* Help. `App` owns the panel; this is the entry that reaches it. */}
        {onOpenHelp !== undefined && (
          <button
            type="button"
            data-testid="toolbar-help"
            aria-label={t("arrangement_help")}
            title={t("arrangement_help")}
            onClick={() => onOpenHelp("sequencer")}
            className="h-11 shrink-0 rounded border border-white/10 px-2 text-xs text-text-sub"
          >
            ?
          </button>
        )}
        {/* Loop: the switch, and — when it is on — the brace in the ruler. */}
        <button
          type="button"
          data-testid="arrangement-loop"
          aria-label={t("arrangement_loop")}
          title={t("arrangement_loop")}
          aria-pressed={loopRange !== undefined}
          onClick={toggleLoop}
          className={`h-11 shrink-0 rounded border px-2 text-xs ${loopRange !== undefined ? "border-[rgb(var(--d-accent))] bg-[rgb(var(--d-accent))] text-[rgb(var(--d-accent-ink))]" : "border-[rgb(var(--d-line))] text-text"}`}
        >
          ⟲
        </button>
        <ArrangementClickTrackV2 engineRef={engineRef} />
        </span>
        <span className="flex items-center gap-1">
        <ToolbarDivider label={t("arrangement_group_fx")} />
        {/* Master rack: the four blocks the engine builds, each with its own switch. Parameters come after. */}
        {(["filterEnabled", "saturationEnabled", "chorusEnabled", "bitcrusherEnabled"] as const).map((key) => {
          const on = (fxState ?? DEFAULT_FX_STATE)[key];
          const labelKey = `arrangement_fx_${key.replace("Enabled", "")}` as const;
          return (
            <button
              key={key}
              type="button"
              data-testid={`arrangement-${key.replace("Enabled", "").toLowerCase()}`}
              aria-label={t(labelKey)}
              aria-pressed={on}
              onClick={() => toggleFx(key)}
              className={`h-11 shrink-0 rounded border px-2 text-[10px] uppercase tracking-wider ${on ? "border-[rgb(var(--d-accent))] bg-[rgb(var(--d-accent))]/15 text-text" : "border-white/10 text-text-sub"}`}
            >
              {t(labelKey)}
            </button>
          );
        })}
        {/* ⭐ Progressive disclosure: reveal parameters only for active master FX to prevent toolbar overload. */}
        {(() => {
          const activeFx = fxState ?? DEFAULT_FX_STATE;
          if (!activeFx.filterEnabled && !activeFx.saturationEnabled && !activeFx.chorusEnabled && !activeFx.bitcrusherEnabled) {
            return null;
          }
          return (
            <span className="flex flex-wrap shrink-0 items-center gap-1.5" data-testid="arrangement-fx-params">
              {activeFx.filterEnabled && (
                <>
                  <label className="flex items-center gap-1 text-[10px] text-text-sub">
                    <span>{t("arrangement_fx_cutoff")}</span>
                    <input
                      type="range"
                      min={20}
                      max={20000}
                      step={10}
                      value={activeFx.filterCutoff}
                      aria-label={t("arrangement_fx_cutoff")}
                      title={t("arrangement_fx_cutoff")}
                      data-testid="arrangement-filter-cutoff"
                      onChange={(event) => patchEffectsRack({ filterCutoff: Number(event.target.value) })}
                      className="w-20"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-[10px] text-text-sub">
                    <span>{t("arrangement_fx_q")}</span>
                    <input
                      type="range"
                      min={0.5}
                      max={15}
                      step={0.1}
                      value={activeFx.filterQ}
                      aria-label={t("arrangement_fx_q")}
                      title={t("arrangement_fx_q")}
                      data-testid="arrangement-filter-q"
                      onChange={(event) => patchEffectsRack({ filterQ: Number(event.target.value) })}
                      className="w-14"
                    />
                  </label>
                  <select
                    value={activeFx.filterType}
                    aria-label={t("arrangement_fx_type")}
                    title={t("arrangement_fx_type")}
                    data-testid="arrangement-filter-type"
                    onChange={(event) => patchEffectsRack({ filterType: event.target.value as BiquadFilterType })}
                    className="h-11 sm:h-7 shrink-0 rounded border border-[rgb(var(--d-line))] bg-[rgb(var(--d-panel))] px-1 text-[10px] text-text"
                  >
                    {(["lowpass", "highpass", "bandpass", "lowshelf", "highshelf", "peaking", "notch", "allpass"] as const).map((type) => (
                      <option key={type} value={type}>{type}</option>
                    ))}
                  </select>
                </>
              )}
              {activeFx.saturationEnabled && (
                <label className="flex items-center gap-1 text-[10px] text-text-sub">
                  <span>{t("arrangement_fx_drive")}</span>
                  <input
                    type="range"
                    min={1}
                    max={6}
                    step={0.05}
                    value={activeFx.saturationDrive}
                    aria-label={t("arrangement_fx_drive")}
                    title={t("arrangement_fx_drive")}
                    data-testid="arrangement-saturation-drive"
                    onChange={(event) => patchEffectsRack({ saturationDrive: Number(event.target.value) })}
                    className="w-14"
                  />
                </label>
              )}
              {activeFx.chorusEnabled && (
                <>
                  <label className="flex items-center gap-1 text-[10px] text-text-sub">
                    <span>{t("arrangement_fx_mix")}</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={activeFx.chorusMix}
                      aria-label={t("arrangement_fx_mix")}
                      title={t("arrangement_fx_mix")}
                      data-testid="arrangement-chorus-mix"
                      onChange={(event) => patchEffectsRack({ chorusMix: Number(event.target.value) })}
                      className="w-14"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-[10px] text-text-sub">
                    <span>{t("arrangement_fx_rate")}</span>
                    <input
                      type="range"
                      min={0.2}
                      max={5}
                      step={0.05}
                      value={activeFx.chorusRate}
                      aria-label={t("arrangement_fx_rate")}
                      title={t("arrangement_fx_rate")}
                      data-testid="arrangement-chorus-rate"
                      onChange={(event) => patchEffectsRack({ chorusRate: Number(event.target.value) })}
                      className="w-14"
                    />
                  </label>
                </>
              )}
              {activeFx.bitcrusherEnabled && (
                <label className="flex items-center gap-1 text-[10px] text-text-sub">
                  <span>{t("arrangement_fx_bits")}</span>
                  <input
                    type="range"
                    min={4}
                    max={16}
                    step={1}
                    value={activeFx.bitDepth}
                    aria-label={t("arrangement_fx_bits")}
                    title={t("arrangement_fx_bits")}
                    data-testid="arrangement-bit-depth"
                    onChange={(event) => patchEffectsRack({ bitDepth: Number(event.target.value) })}
                    className="w-14"
                  />
                </label>
              )}
            </span>
          );
        })()}
        </span>
        <span className="flex items-center gap-1">
        <ToolbarDivider label={t("arrangement_group_zoom")} />
        {/* Zoom. The same control the ruler's own manual gestures answer to, and the reason the labels subdivide. */}
        <span className="flex shrink-0 items-center">
          <button
            type="button"
            data-testid="arrangement-zoom-out"
            aria-label={t("arrangement_zoom_out")}
            title={t("arrangement_zoom_out")}
            onClick={() => setPixelsPerBar((current) => Math.max(MIN_PX_PER_BAR, Math.round(current / ZOOM_FACTOR)))}
            className={toolButton}
          >
            −
          </button>
          <button
            type="button"
            data-testid="arrangement-zoom-in"
            aria-label={t("arrangement_zoom_in")}
            title={t("arrangement_zoom_in")}
            onClick={() => setPixelsPerBar((current) => Math.min(MAX_PX_PER_BAR, Math.round(current * ZOOM_FACTOR)))}
            className={toolButton}
          >
            +
          </button>
          <span
            data-testid="arrangement-zoom-value"
            title={t("arrangement_zoom_value", { pixels: pixelsPerBar })}
            aria-label={t("arrangement_zoom_value", { pixels: pixelsPerBar })}
            className="w-8 text-right font-['JetBrains_Mono'] text-[10px] text-text opacity-70"
          >
            {pixelsPerBar}
          </span>
        </span>
        </span>
        {/**
         * The editor tabs, on the right (§8 item 1). They read as Logic's do, and they are what makes "look at the
         * score" something a person discovers rather than a setting they have to find. Only for a track that has
         * notes to read: an effect or folder track is told why rather than given tabs that would show nothing.
         */}
        {selected !== undefined && selected.kind !== "fx" && selected.kind !== "folder" && (
          <div data-testid="arrangement-editor-tabs" role="tablist" className="ml-auto flex gap-1 pl-2">
            {(["roll", "score"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="tab"
                data-testid={`arrangement-editor-${value}`}
                aria-selected={editor === value}
                onClick={() => setEditor(value)}
                className={`h-11 rounded px-3 text-xs ${editor === value ? "bg-[rgb(var(--d-accent))] text-[rgb(var(--d-on-accent))]" : "text-text opacity-70"}`}
              >
                {value === "roll" ? t("view_piano_roll") : t("view_score")}
              </button>
            ))}
          </div>
        )}
        {/**
         * ⭐ **The file entries, at the right end of the toolbar and after Zoom** — the position the brief names, and
         * the one place on this route where a person looks for "get this out of here" or "bring that in". Same six
         * export words as the workbench toolbar, so the two surfaces do not teach two vocabularies.
         */}
        <span className="flex items-center gap-1">
        <ToolbarDivider label={t("arrangement_group_file")} />
        <ArrangementFileEntriesV2
          busy={files.busy}
          onExportMidi={files.exportMidi}
          onExportAls={files.exportAls}
          onExportMusicXml={files.exportMusicXml}
          onExportLogic={files.exportLogic}
          onExportGroove={files.exportGroove}
          onExportWav={files.exportWav}
          onExportMp3={files.exportMp3}
          onExportStems={files.exportStems}
          onImportFile={files.importFile}
          {...(files.exportingKind === undefined ? {} : { exportingKind: files.exportingKind })}
          {...(files.exportProgress === undefined ? {} : { exportProgress: files.exportProgress })}
          {...(files.exportStopping ? { exportStopping: true } : {})}
          onCancelExport={files.cancelExport}
        />
        </span>
        {/** Lyrics editor for the selected track — the Web entry for vocal melody binding. */}
        {editableTrackId && (
        <span className="relative flex items-center gap-1">
          <VocalLyricsPanelV2 arrangement={arrangement} trackId={editableTrackId} trackName={arrangement.tracks.find((tr) => tr.id === editableTrackId)?.name ?? editableTrackId} commit={commit} t={t} />
        </span>
        )}
      </div>
      {/**
       * What the last file entry did — an export's own report and an import's refusal alike. Shown rather than
       * swallowed, which is the half of the owner's report that was about silence: a button that fails quietly is worse
       * than one that is not there.
       */}
      {files.report !== undefined && (
        <p data-testid="arrangement-file-report" className="text-[10px] text-text opacity-80">{files.report}</p>
      )}
      {/**
       * The track picker: a row of names, one press each, for the times the header column is scrolled away or a
       * person is reading the detail dock. It kept its own `data-testid` through the layout rebuild because it is the
       * second reading of "which track is selected" — the header shows it too, and both are addressed by criteria.
       */}
      <ul data-testid="arrangement-track-picker" className="flex flex-wrap gap-1">
        {arrangement.tracks.map((track) => (
          <li key={track.id}>
            <button type="button" className="h-11 rounded border border-[rgb(var(--d-line))] px-2 text-xs text-text" onClick={() => setSelectedTrackId(track.id)} aria-pressed={track.id === selectedTrackId}>
              {track.name}
            </button>
          </li>
        ))}
      </ul>
      {/**
       * ⭐ **The grid: a fixed header column beside a lane area** (§8 item 2). The structure is what makes three
       * things true at once, and each is a criterion:
       *
       * - the **header column has no ruler** — the ruler is inside the lane column, so there is nowhere for one to be;
       * - the **ruler scrolls horizontally with the lanes** — they are in one `overflow-x` container, not two
       *   containers kept in step by a scroll listener, which is the version that drifts by a pixel;
       * - the **headers scroll vertically with the lanes** — likewise one `overflow-y` container, with the header
       *   column pinned horizontally by `sticky left-0`, which is how the user's own layout convention is usually
       *   implemented, and is why the ruler needs an offset equal to the header width rather than a separate rail.
       */}
      <div data-testid="arrangement-grid" data-header-width="240" className="relative max-h-[60vh] overflow-y-auto rounded border border-[rgb(var(--d-line))]">
        <div data-testid="arrangement-track-space" className="flex min-w-max flex-col">
          {/* The ruler's row. The lane column begins after a spacer the width of the header column, so the ruler's
              bar 1 sits exactly above the lane's bar 1. The header column has no ruler because this row is inside the
              lane column rather than above the whole grid. */}
          <div className="flex items-stretch border-b border-[rgb(var(--d-line))]">
            {/* A spacer where the header column is — the ruler starts after it. */}
            <span data-testid="arrangement-ruler-offset" aria-hidden="true" style={{ width: "var(--arr-head-w)" }} className="shrink-0 border-r border-[rgb(var(--d-line))]" />
            <div className="sticky left-0 min-w-0 flex-1 overflow-x-auto">
              <div className="relative" style={{ width: laneWidth }}>
                <ArrangementRulerV2 bars={bars} currentBar={stripBar} onSelectBar={onRulerSelect} pixelsPerBar={pixelsPerBar} snapLabel={snapOn ? snap : undefined} />
                {/* The loop brace lives in the ruler, which is where Live and Bitwig draw it. */}
                {loopRange !== undefined && (
                  <LoopBraceV2 loop={loopRange} pixelsPerBar={pixelsPerBar} bars={bars} onChange={setLoopRange} />
                )}
                {/* ⭐ Two indicators, not one (§8 item 4). The play-start is a triangle in the ruler — Bitwig's own
                    shape — and the playhead is the line below, in the lanes. They are separate elements with
                    separate values, so "where a play begins" and "where playback is" can never be the same fact. */}
                <span
                  data-testid="arrangement-play-start"
                  aria-label={t("play_start_label")}
                  role="img"
                  className="absolute bottom-0 z-20 h-0 w-0 border-x-4 border-b-4 border-x-transparent border-b-[rgb(var(--d-accent))]"
                  style={{ left: playStartBar * pixelsPerBar - 4 }}
                />
              </div>
            </div>
          </div>
          {/**
           * ⭐ **The add-track row is its own row above the two columns, not the header column's first child.**
           *
           * Inside the header column it pushed every header 101 px below the lane column, so the first lane sat
           * beside the add buttons and each header was a row out of step with its own region — the measured defect
           * this row's position is the fix for. Above both columns they start at the same y by construction.
           */}
          <div data-testid="track-list-add-header" className="flex flex-wrap items-center gap-1 border-b border-[rgb(var(--d-line))] p-1">
            {TRACK_KIND_ORDER.map((kind) => (
              <button key={kind} type="button" data-testid={`track-add-${kind}`} className="min-h-[44px] rounded border border-[rgb(var(--d-line))] px-1 text-[10px] text-text" onClick={() => onAddTrack(kind, kind)}>
                + {t(KIND_LABEL_KEY[kind])}
              </button>
            ))}
          </div>
          {/* Track rows. One flex row per track: the header (sticky, so it stays while the lanes scroll sideways) and
              the lane. Headers and lanes are siblings inside one vertical scroller, so their heights cannot drift. */}
          <div data-testid="arrangement-header-column" aria-label={t("arrangement_tracks_label")} className="flex min-w-max">
            <div className="sticky left-0 z-10 shrink-0 border-r border-[rgb(var(--d-line))] bg-[rgb(var(--d-bg))]" style={{ width: "var(--arr-head-w)" }}>
              {arrangement.tracks.map((track) => (
                <div
                  key={track.id}
                  data-testid={`arrangement-header-row-${track.id}`}
                  onFocusCapture={() => setSelectedTrackId(track.id)}
                  onPointerDown={() => setSelectedTrackId(track.id)}
                  style={{ height: "var(--arr-track-h, 96px)", boxShadow: "inset 0 -1px 0 rgb(var(--d-line))" }}
                  className={track.id === selectedTrackId ? "bg-white/5" : ""}
                >
                  <TrackHeaderV2
                    track={track}
                    depth={depthOf(track, arrangement)}
                    libraryOpen={openLibraryFor === track.id}
                    onLibraryOpenChange={(trackId, open) => setOpenLibraryFor(open ? trackId : undefined)}
                    instruments={instruments}
                    {...(instruments !== undefined
                      ? {
                          onChangeInstrument: (trackId, assetId) =>
                            commit(setTrackSampleCommand(trackId, trackFor(trackId)?.sample?.assetId ?? DEFAULT_SAMPLER_ASSET, assetId)),
                        }
                      : {})}
                    onToggle={(trackId, flag, value) => commit(setTrackFlagCommand(trackId, flag, value))}
                    onToggleArm={(trackId, armed) => commit(setTrackFlagCommand(trackId, "armed", armed))}
                    onChangeGain={(trackId, gainDb) => commit(setTrackGainCommand(trackId, trackFor(trackId)?.gainDb ?? 0, gainDb))}
                    onChangeKind={(trackId, kind) => {
                      const previous = trackFor(trackId);
                      if (previous !== undefined) commit(changeTrackKindCommand(previous, kind));
                    }}
                    onToggleCollapse={(trackId, collapsed) => commit(setCollapsedCommand(trackId, collapsed))}
                    onRenameTrack={(trackId, name) =>
                      commit(renameTrackCommand(trackId, trackFor(trackId)?.name ?? "", name))
                    }
                    onSelectTrack={(trackId) => setSelectedTrackId(trackId)}
                    selected={selectedTrackId === track.id}
                    parentId={track.parentId}
                    folderOptions={folderOptionsFor(track)}
                    onChangeParent={(trackId, parentId) =>
                      commit(setTrackParentCommand(trackId, trackFor(trackId)?.parentId, parentId))
                    }
                    automationOpen={openAutomationFor.includes(track.id)}
                    onToggleAutomation={(trackId, open) =>
                      setOpenAutomationFor((current) =>
                        open ? [...current, trackId] : current.filter((id) => id !== trackId)
                      )
                    }
                    automationParameter={automationParameterFor[track.id] ?? "gainDb"}
                    onAutomationParameterChange={(trackId, parameter) =>
                      setAutomationParameterFor((current) => ({ ...current, [trackId]: parameter }))
                    }
                    onRemoveTrack={(trackId) => {
                      commit(removeTrackCommand(arrangement, trackId));
                      setSelectedTrackId((current) => (current === trackId ? undefined : current));
                    }}
                  />
                </div>
              ))}
              {/**
                * ⭐ **A spacer per open curve, so the two columns keep one baseline.**
                *
                * The header column and the lane column are siblings in one flex row, and a curve row exists only in the
                * lane column — so without this the lane column grows taller than the header column and every region
                * below drifts out of step with the track it belongs to. That drift is the defect this grid already
                * records once (the add-track row used to sit inside the header column and push every header 101 px
                * down), and a spacer of the curve's own height is the same remedy in the other direction: the curve is
                * a row *below* the regions, so the header column reserves its height at the bottom.
                */}
              {openAutomationFor.map((trackId) => (
                <div key={`automation-spacer-${trackId}`} aria-hidden="true" style={{ height: AUTOMATION_LANE_HEIGHT }} />
              ))}
            </div>
            {/* The lane column. Its width is bars × pixels-per-bar — the ruler's own number.
                The bar lines are a repeating background rather than one element per bar: they have to run the full
                height of the lanes so a region can be read against the ruler **between** tracks as well as inside
                one, and a node per bar per track would be `bars × tracks` elements for a line the zoom already
                implies. It sits behind the regions, so a region block is still the thing a press lands on. */}
            <div
              className="relative flex-1"
              style={{
                width: laneWidth,
                backgroundImage: `repeating-linear-gradient(to right, rgb(var(--d-line)) 0 1px, transparent 1px ${pixelsPerBar}px)`,
              }}
            >
              <ArrangementLaneV2
                arrangement={arrangement}
                pixelsPerBar={pixelsPerBar}
                {...(selectedTrackId !== undefined ? { selectedTrackId } : {})}
                onSelectTrack={setSelectedTrackId}
                {...(snapOn ? { snapBars: SNAP_BARS[snap] } : {})}
                onRegionChange={onRegionChange}
              />
              {/**
                  * The curve rows, one per track that has its lane open, **in the same column as the regions** so the two
                  * share one time axis: the points are laid out with the lane's own `pixelsPerBar`, which is what stops a
                  * point sitting at one beat in the curve and a different one under the ruler.
                  *
                  * One edit per gesture: `onChange` carries the whole curve, and the command stores it whole, so a drag is
                  * a single press of undo — the rule `setTrackAutomationCommand` was written for.
                  */}
                {arrangement.tracks.map((track) => {
                  if (!openAutomationFor.includes(track.id)) return null;
                  const parameter = (automationParameterFor[track.id] ?? "gainDb") as AutomationParameter;
                  const lanePoints = track.automation?.find((entry) => entry.parameter === parameter)?.points ?? [];
                  return (
                    <AutomationLaneV2
                      key={`automation-${track.id}-${parameter}`}
                      trackName={track.name}
                      parameter={parameter}
                      points={lanePoints}
                      pixelsPerBar={pixelsPerBar}
                      width={laneWidth}
                      onChange={(points) => {
                        const before: AutomationLane = { parameter, points: lanePoints };
                        commit(setTrackAutomationCommand(track.id, before, { parameter, points }));
                      }}
                      testId={`automation-lane-${track.id}`}
                    />
                  );
                })}
              {/**
               * The playhead: the second of the two indicators. A line over the lanes, positioned in bar space.
               *
               * ⭐ **`playheadBarRef`, not the prop, when a live transport exists.** The effect moves this node per step without re-rendering — but a re-render for any other reason still passes through here, and React would then
               * write the prop again and rewind the picture to bar one until the next step. Reading the last reported bar closes that hole, which matters most on a zoom change: the same re-render changes `pixelsPerBar`, so the
               * line has to be re-placed from the *current* bar at the new scale, not from the starting one.
               */}
              <span
                ref={playheadRef}
                data-testid="arrangement-playhead"
                aria-label={t("playhead_label")}
                role="img"
                className="pointer-events-none absolute inset-y-0 z-20 w-px bg-text"
                style={{ left: (liveTransport ? playheadBarRef.current : (playheadBar ?? 0)) * pixelsPerBar }}
              />
            </div>
          </div>
        </div>
      </div>
      {/**
       * ⭐ **The detail dock**, below the grid. The brief keeps the editor tabs' *content* out of the global toolbar
       * (§6.2): one `NoteEvent[]`, two readings, one at a time, and switching views must not move the playhead, scroll
       * the arrangement or change the selection. What is above is the switch; this is the editor.
       */}
      <div data-testid="arrangement-detail" className="flex flex-col gap-2 rounded border border-[rgb(var(--d-line))] bg-white/5 p-3">
        {selected === undefined ? (
          <p>{t("arrangement_detail_empty")}</p>
        ) : (
          <>
            <TakeSelectorV2 track={selected} bar={bar} onSelect={(takeId) => commit(selectTrackTakeCommand(selected.id, selected.selectedTakeId, takeId))} />
            {/**
             * **The roll, for a track that plays pitches.** It is here rather than in a separate editor because the owner's complaint was having to leave the arrangement to enter notes; the keyboard below plays, this writes, and both act on the selected track.
             */}
            {selected.kind !== "fx" && selected.kind !== "folder" && editor === "score" && (
              <ScoreV2
                notes={arrangement.notesByTrack?.[selected.id] ?? []}
                bars={bars}
                kind={selected.kind}
                title={`${selected.name} — ${t("view_score")}`}
                onExportMusicXml={files.exportMusicXml}
                onExportLogic={files.exportLogic}
                onImportMusicXml={files.importMusicXml}
                musicXmlBusy={files.busy}
              />
            )}
            {selected.kind !== "fx" && selected.kind !== "folder" && editor === "roll" && (
              <PianoRollV2
                notes={arrangement.notesByTrack?.[selected.id] ?? []}
                beats={bars * 4}
                onSetBars={(next) => commit(setArrangementBarsCommand(bars, next))}
                onAddNote={(note) => commit(addTrackNoteCommand(selected.id, note))}
                onSelectionChange={setRollSelection}
                selectionVelocity={selectionVelocity}
                onSetSelectionVelocity={setSelectionVelocity}
                onRemoveNote={(at) => commit(removeTrackNoteCommand(selected.id, at, noteFor(selected.id, at)))}
                onRemoveSelection={(at) => {
                  const drop = new Set(at.map((note) => `${note.pitch}@${note.startBeats}`));
                  const kept = (arrangement.notesByTrack?.[selected.id] ?? []).filter(
                    (note) => !drop.has(`${note.pitch}@${note.startBeats}`)
                  );
                  const after = { ...arrangement, notesByTrack: { ...arrangement.notesByTrack, [selected.id]: kept } };
                  commit(setterCommand("Remove selection", (_current, value) => value, arrangement, after));
                }}
                onMoveNote={(from, to) => commit(moveTrackNoteCommand(selected.id, from, to))}
                onResizeNote={(at, lengthBeats) => commit(setTrackNoteLengthCommand(selected.id, at, noteFor(selected.id, at)?.lengthBeats, lengthBeats))}
                onAudition={
                  selected.kind === "sampler" && selected.sample
                    ? (midi) => {
                        releaseAudition();
                        void player?.audition?.({ assetId: selected.sample!.assetId, midi, trackId: selected.id, gainDb: selected.gainDb })?.then((result) => {
                          setPlayProblem(result && result.ok === false ? result.reason : undefined);
                        });
                        auditioned.current = midi;
                      }
                    : undefined
                }
                onToggleTransport={togglePlay}
              />
            )}
            {selected.kind === "sampler" && selected.sample ? (
              <ArrangementKeyboardV2
                onNoteOn={(midi, velocity) => {
                  void player?.audition?.({ assetId: selected.sample!.assetId, midi, trackId: selected.id, gainDb: selected.gainDb })?.then((result) => {
                    setPlayProblem(result && result.ok === false ? result.reason : undefined);
                  });
                }}
                onNoteOff={(midi) => {
                  player?.releaseNote?.({ midi, trackId: selected.id });
                }}
              />
            ) : (
              <p className="text-xs text-text opacity-70">
                {t(selected.kind === "sampler" ? "keyboard_needs_instrument" : selected.kind === "drumkit" ? "keyboard_needs_drumkit" : "keyboard_needs_sampler")}
              </p>
            )}
          </>
        )}
      </div>
      {/**
       * The old row-based list, kept as a report of the arrangement rather than as the editing surface.
       *
       * It is here because it still carries what the grid's header deliberately does not: **one bar of steps** per
       * track, plus the pan control, and both live nowhere else on this route.
       *
       * ⭐ **Behind a disclosure, because on the released build it read as a second arrangement.** Measured at
       * 1820×918, the page showed the same eight tracks three times: the picker chips, the grid's headers, and this
       * list — a wall of duplicate rows under the editor. The list is worth keeping until the step strip and pan have
       * a home in the grid, but it does not need to be open to be reachable; the summary states what is inside and
       * how many tracks it holds.
       */}
      <details data-testid="arrangement-track-list" className="rounded border border-[rgb(var(--d-line))]">
        <summary className="cursor-pointer list-none px-3 py-2 text-xs text-text opacity-80">{t("arrangement_track_list_summary", { count: arrangement.tracks.length })}</summary>
        <TrackListV2
        arrangement={arrangement}
        onAddTrack={onAddTrack}
        onRemoveTrack={(trackId) => {
          commit(removeTrackCommand(arrangement, trackId));
          setSelectedTrackId((current) => (current === trackId ? undefined : current));
        }}
        onToggle={(trackId, flag, value) => commit(setTrackFlagCommand(trackId, flag, value))}
        onToggleCollapse={(trackId, collapsed) => commit(setCollapsedCommand(trackId, collapsed))}
        onChangeKind={(trackId, kind) => {
          const previous = trackFor(trackId);
          if (previous !== undefined) commit(changeTrackKindCommand(previous, kind));
        }}
        instruments={instruments}
        onChangeInstrument={(trackId, assetId) => commit(setTrackSampleCommand(trackId, trackFor(trackId)?.sample?.assetId ?? DEFAULT_SAMPLER_ASSET, assetId))}
        onAudition={(assetId) => void player?.audition?.({ assetId, midi: 60 })}
        presets={SYNTH_PRESET_KEYS}
        onChangePreset={(trackId, preset) => commit(setTrackInstrumentCommand(trackId, trackFor(trackId)?.instrument ?? "", preset))}
        synthPresets={SYNTH_PRESETS}
        onChangeSynthPreset={(trackId, presetId) => {
          const preset = SYNTH_PRESETS.find((row) => row.id === presetId);
          if (preset === undefined) return;
          commit(setTrackGs1PatchCommand(trackId, trackFor(trackId)?.gs1Patch ?? "", preset.shareCode));
        }}
        onToggleStep={(trackId, index) => commit(toggleStepCommand(trackId, index))}
        bar={stripBar}
        onChangeGain={(trackId, gainDb) => commit(setTrackGainCommand(trackId, trackFor(trackId)?.gainDb ?? 0, gainDb))}
        onChangePan={(trackId, pan) => commit(setTrackPanCommand(trackId, trackFor(trackId)?.pan ?? 0, pan))}
        />
        {/**
         * ⭐ **The project's own saved sounds, beside the sounds they were made from.**
         *
         * ⭐ **Which lane it acts on is the selected one** (`userPresetTrack`), and that is now a choice the person makes
         * rather than a fixed answer: pressing a track's name selects it, which is what that control was added for. Saving
         * is inherently per-lane — it captures one track's code and overrides — while the *list* belongs to the device. The
         * label names the lane, so the button is never ambiguous about what it will capture, and with nothing selected it
         * falls back to the first synth lane rather than becoming a control that cannot act.
         */}
        {userPresetTrack !== undefined && (
          <div className="border-t border-[rgb(var(--d-line))] px-2 py-2">
            <UserPresetList
              presets={devicePresets}
              selectedId={devicePresets.find((preset) => preset.shareCode === userPresetTrack.gs1Patch)?.id ?? ""}
              trackName={userPresetTrack.name}
              currentCode={userPresetTrack.gs1Patch}
              onSave={(name) => {
                void updateUserPresets((current) =>
                  saveUserPreset(current, { name, shareCode: userPresetTrack.gs1Patch ?? "", ...(userPresetTrack.gs1PatchOverrides === undefined ? {} : { overrides: userPresetTrack.gs1PatchOverrides }) })
                ).then((result) => setDevicePresets(result.presets));
              }}
              onApply={(preset) =>
                commit(setTrackGs1PatchCommand(userPresetTrack.id, userPresetTrack.gs1Patch ?? "", preset.shareCode))
              }
              onRename={(id, name) => {
                void updateUserPresets((current) => ({ presets: renameUserPreset(current, id, name) })).then((result) => setDevicePresets(result.presets));
              }}
              onDelete={(id) => {
                void updateUserPresets((current) => ({ presets: deleteUserPreset(current, id) })).then((result) => setDevicePresets(result.presets));
              }}
              onAudition={onAuditionPreset}
              {...(previewProblem === undefined ? {} : { problem: previewProblem })}
              onExport={(preset) => {
                const out = exportUserPreset(preset);
                void navigator.clipboard?.writeText(out.shareCode);
              }}
              idPrefix="arrangement-user-presets"
            />
          </div>
        )}
      </details>
      {/**
       * ⭐ **The per-part instrument mapping, when a multi-part MIDI file was chosen.**
       *
       * The data layer could already take `{ instruments }` keyed by part index and nothing asked for one, which is
       * the whole of the owner's report one layer up ("有些是功能有了，页面没做入口"). The hook owns *whether* the
       * question is open and what the answer does; this only draws it, with the catalogue this session loaded so an
       * option can be labelled with the instrument's real name rather than only the table's key.
       *
       * It is the last thing in the view so it draws over everything, exactly like the arrangement panel's own modal.
       */}
      {files.pendingMapping !== undefined && (
        <ImportInstrumentMappingV2 filename={files.pendingMapping.filename} parts={files.pendingMapping.parts} catalogue={instruments} onConfirm={files.confirmMapping} onSkip={files.skipMapping} />
      )}
    </div>
  );
}
function depthOf(track: { id: string; parentId?: string }, arrangement: ArrangementV2, seen = new Set<string>()): number {
  if (!track.parentId || seen.has(track.id)) return 0;
  seen.add(track.id);
  const parent = arrangement.tracks.find((candidate) => candidate.id === track.parentId);
  return parent ? 1 + depthOf(parent, arrangement, seen) : 0;
}
