import type { ArrangementV2, NoteEvent, TrackKindV2, TrackRegion, TrackV2 } from "../types/arrangementV2";
import {
  addTake,
  addTrack,
  addTrackNote,
  changeTrackKind,
  insertTrack,
  moveTrackNote,
  removeTrack,
  renameTrack,
  removeTrackNote,
  replaceTrack,
  selectTrackTake,
  setArrangementBars,
  setArrangementTempo,
  setArrangementTimeSignature,
  setArrangementTempoMap,
  createArrangement,
  setCollapsed,
  setTrackFlag,
  setTrackAutomation,
  setTrackGain,
  setTrackNoteLength,
  setTrackNoteVelocity,
  setTrackPan,
  setTrackRegion,
  setTrackSample,
  setTrackSends,
  toggleStep,
  setTrackInstrument,
  setTrackParent,
  setTrackGs1Patch,
} from "./arrangementEdits";
import type { AutomationLane } from "./automation";
import type { PlannedTake } from "./takePlanning";
export interface ArrangementCommand {
  action: string;
  redo: (arrangement: ArrangementV2) => ArrangementV2;
  undo: (arrangement: ArrangementV2) => ArrangementV2;
}
export interface ArrangementHistory { past: readonly ArrangementCommand[]; future: readonly ArrangementCommand[]; }
export const EMPTY_ARRANGEMENT_HISTORY: ArrangementHistory = { past: [], future: [] };
export const HISTORY_LIMIT = 200;
export function canUndo(history: ArrangementHistory): boolean {
  return history.past.length > 0;
}
export function canRedo(history: ArrangementHistory): boolean {
  return history.future.length > 0;
}
export function nextUndoAction(history: ArrangementHistory): string | undefined {
  return history.past[history.past.length - 1]?.action;
}
export function nextRedoAction(history: ArrangementHistory): string | undefined {
  return history.future[history.future.length - 1]?.action;
}
export function recordCommand(history: ArrangementHistory, command: ArrangementCommand): ArrangementHistory {
  const past = [...history.past, command];
  return { past: past.length > HISTORY_LIMIT ? past.slice(past.length - HISTORY_LIMIT) : past, future: [] };
}
export interface HistoryStep { history: ArrangementHistory; arrangement: ArrangementV2; }
export function undoArrangement(history: ArrangementHistory, arrangement: ArrangementV2): (HistoryStep & { action: string }) | null {
  const command = history.past[history.past.length - 1];
  if (command === undefined) return null;
  return { history: { past: history.past.slice(0, -1), future: [...history.future, command] }, arrangement: command.undo(arrangement), action: command.action };
}
export function redoArrangement(history: ArrangementHistory, arrangement: ArrangementV2): (HistoryStep & { action: string }) | null {
  const command = history.future[history.future.length - 1];
  if (command === undefined) return null;
  return { history: { past: [...history.past, command], future: history.future.slice(0, -1) }, arrangement: command.redo(arrangement), action: command.action };
}
export function command(action: string, redo: ArrangementCommand["redo"], undo: ArrangementCommand["undo"]): ArrangementCommand {
  return { action, redo, undo };
}
export function setterCommand<K>(
  action: string,
  apply: (arrangement: ArrangementV2, value: K) => ArrangementV2,
  before: K,
  after: K
): ArrangementCommand {
  return {
    action,
    redo: (arrangement) => apply(arrangement, after),
    undo: (arrangement) => apply(arrangement, before),
  };
}
export interface AddTrackCommand extends ArrangementCommand { addedTrackId?: string; }
export function addTrackCommand(kind: TrackKindV2, name: string): AddTrackCommand {
  const self: AddTrackCommand = {
    action: "add-track",
    redo: (arrangement) => {
      const next = addTrack(arrangement, kind, name, self.addedTrackId === undefined ? {} : { id: self.addedTrackId });
      if (self.addedTrackId === undefined) self.addedTrackId = next.tracks[next.tracks.length - 1]?.id;
      return next;
    },
    undo: (arrangement) => (self.addedTrackId === undefined ? arrangement : removeTrack(arrangement, self.addedTrackId)),
  };
  return self;
}
export function removeTrackCommand(before: ArrangementV2, trackId: string): ArrangementCommand {
  const after = removeTrack(before, trackId);
  const survivors = new Set(after.tracks.map((track) => track.id));
  const removed = before.tracks
    .map((track, index) => ({ track, index }))
    .filter(({ track }) => !survivors.has(track.id));
  return {
    action: "remove-track",
    redo: (arrangement) => removeTrack(arrangement, trackId),
    undo: (arrangement) =>
      removed.reduce(
        (current, { track, index }) => insertTrack(current, track, before.notesByTrack?.[track.id] ?? [], index),
        arrangement
      ),
  };
}
export function setTrackFlagCommand(trackId: string, flag: "muted" | "soloed" | "armed", value: boolean): ArrangementCommand {
  return setterCommand("track-flag", (arrangement, next: boolean) => setTrackFlag(arrangement, trackId, flag, next), !value, value);
}
export function setCollapsedCommand(trackId: string, collapsed: boolean): ArrangementCommand {
  return setterCommand("collapse", (arrangement, next: boolean) => setCollapsed(arrangement, trackId, next), !collapsed, collapsed);
}
export function setTrackGainCommand(trackId: string, before: number, after: number): ArrangementCommand {
  return setterCommand("gain", (arrangement, next: number) => setTrackGain(arrangement, trackId, next), before, after);
}
export function setTrackAutomationCommand(
  trackId: string,
  before: AutomationLane,
  after: AutomationLane
): ArrangementCommand {
  return setterCommand(
    "automation",
    (arrangement, next: AutomationLane) => setTrackAutomation(arrangement, trackId, next),
    before,
    after
  );
}
export function setTrackPanCommand(trackId: string, before: number, after: number): ArrangementCommand {
  return setterCommand("pan", (arrangement, next: number) => setTrackPan(arrangement, trackId, next), before, after);
}
export function setTrackRegionCommand(trackId: string, before: TrackRegion | undefined, after: TrackRegion | undefined): ArrangementCommand {
  return setterCommand("region", (arrangement, next: TrackRegion | undefined) => setTrackRegion(arrangement, trackId, next), before, after);
}
export function renameTrackCommand(trackId: string, before: string, after: string): ArrangementCommand {
  return setterCommand("renameTrack", (arrangement, next: string) => renameTrack(arrangement, trackId, next), before, after);
}
export function setTrackSendsCommand(
  trackId: string,
  before: { sendA?: number; sendB?: number },
  after: { sendA?: number; sendB?: number }
): ArrangementCommand {
  return setterCommand("trackSends", (arrangement, next: { sendA?: number; sendB?: number }) => setTrackSends(arrangement, trackId, next), before, after);
}
export function setTrackParentCommand(trackId: string, before: string | undefined, after: string | undefined): ArrangementCommand {
  return setterCommand("trackParent", (arrangement, next: string | undefined) => setTrackParent(arrangement, trackId, next), before, after);
}
export function setTrackSampleCommand(trackId: string, before: string, after: string): ArrangementCommand {
  return setterCommand("instrument", (arrangement, next: string) => setTrackSample(arrangement, trackId, next), before, after);
}
export function setTrackInstrumentCommand(trackId: string, before: string, after: string): ArrangementCommand {
  return setterCommand("instrument", (arrangement, next: string) => setTrackInstrument(arrangement, trackId, next), before, after);
}
export function setTrackGs1PatchCommand(trackId: string, before: string, after: string): ArrangementCommand {
  return setterCommand("gs1Patch", (arrangement, next: string) => setTrackGs1Patch(arrangement, trackId, next), before, after);
}
export function setArrangementTempoCommand(before: number, after: number): ArrangementCommand {
  return setterCommand("tempo", setArrangementTempo, before, after);
}
const PROBE_ARRANGEMENT = createArrangement("probe");
export function setArrangementTimeSignatureCommand(before: string, after: string): ArrangementCommand | undefined {
  try {
    setArrangementTimeSignature(PROBE_ARRANGEMENT, after);
    setArrangementTimeSignature(PROBE_ARRANGEMENT, before);
  } catch {
    return undefined;
  }
  return setterCommand("timeSignature", setArrangementTimeSignature, before, after);
}
type TempoPoint = { atBar: number; bpm: number; curve?: "jump" | "linear" };
export function setArrangementTempoMapCommand(
  before: readonly TempoPoint[],
  after: readonly TempoPoint[]
): ArrangementCommand | undefined {
  try {
    setArrangementTempoMap(PROBE_ARRANGEMENT, before);
    setArrangementTempoMap(PROBE_ARRANGEMENT, after);
  } catch {
    return undefined;
  }
  return setterCommand("tempoMap", setArrangementTempoMap, before, after);
}
export function setArrangementBarsCommand(before: number, after: number): ArrangementCommand {
  return setterCommand("bars", setArrangementBars, before, after);
}
export function changeTrackKindCommand(previous: TrackV2, kind: TrackKindV2): ArrangementCommand {
  return {
    action: "track-kind",
    redo: (arrangement) => changeTrackKind(arrangement, previous.id, kind),
    undo: (arrangement) => replaceTrack(arrangement, previous),
  };
}
export function toggleStepCommand(trackId: string, index: number): ArrangementCommand {
  return {
    action: "step",
    redo: (arrangement) => toggleStep(arrangement, trackId, index),
    undo: (arrangement) => toggleStep(arrangement, trackId, index),
  };
}
export function addTrackNoteCommand(trackId: string, note: NoteEvent): ArrangementCommand {
  return {
    action: "add-note",
    redo: (arrangement) => addTrackNote(arrangement, trackId, note),
    undo: (arrangement) => removeTrackNote(arrangement, trackId, { pitch: note.pitch, startBeats: note.startBeats }),
  };
}
export function removeTrackNoteCommand(trackId: string, at: { pitch: number; startBeats: number }, note: NoteEvent | undefined): ArrangementCommand {
  return {
    action: "remove-note",
    redo: (arrangement) => removeTrackNote(arrangement, trackId, at),
    undo: (arrangement) => (note === undefined ? arrangement : addTrackNote(arrangement, trackId, note)),
  };
}
export function moveTrackNoteCommand(
  trackId: string,
  from: { pitch: number; startBeats: number },
  to: { pitch: number; startBeats: number }
): ArrangementCommand {
  return {
    action: "move-note",
    redo: (arrangement) => moveTrackNote(arrangement, trackId, from, to),
    undo: (arrangement) => moveTrackNote(arrangement, trackId, to, from),
  };
}
export function setTrackNoteVelocityCommand(
  trackId: string,
  at: { pitch: number; startBeats: number },
  before: number | undefined,
  after: number
): ArrangementCommand {
  return {
    action: "note-velocity",
    redo: (arrangement) => setTrackNoteVelocity(arrangement, trackId, at, after),
    undo: (arrangement) => (before === undefined ? arrangement : setTrackNoteVelocity(arrangement, trackId, at, before)),
  };
}
export function setTrackNoteLengthCommand(
  trackId: string,
  at: { pitch: number; startBeats: number },
  before: number | undefined,
  after: number
): ArrangementCommand {
  return {
    action: "note-length",
    redo: (arrangement) => setTrackNoteLength(arrangement, trackId, at, after),
    undo: (arrangement) => (before === undefined ? arrangement : setTrackNoteLength(arrangement, trackId, at, before)),
  };
}
export function selectTrackTakeCommand(trackId: string, before: string | undefined, after: string | undefined): ArrangementCommand {
  return setterCommand("take", (arrangement, next: string | undefined) => selectTrackTake(arrangement, trackId, next), before, after);
}
export function addTakeCommand(previous: TrackV2, planned: PlannedTake): ArrangementCommand {
  return {
    action: "record",
    redo: (arrangement) => addTake(arrangement, previous.id, planned),
    undo: (arrangement) => replaceTrack(arrangement, previous),
  };
}
