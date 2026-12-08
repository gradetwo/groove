import { useCallback, useMemo, useRef, useState } from "react";
import type { ArrangementV2 } from "../../types/arrangementV2";
import {
  EMPTY_ARRANGEMENT_HISTORY,
  canRedo as canRedoHistory,
  canUndo as canUndoHistory,
  nextRedoAction,
  nextUndoAction,
  recordCommand,
  redoArrangement,
  undoArrangement,
  type ArrangementCommand,
  type ArrangementHistory,
} from "../../data/arrangementHistory";
export interface UseArrangementHistoryResult {
  commit: (command: ArrangementCommand) => void;
  undo: () => boolean;
  redo: () => boolean;
  canUndo: boolean;
  canRedo: boolean;
  undoAction: string | undefined;
  redoAction: string | undefined;
}
export function useArrangementHistory(
  arrangement: ArrangementV2,
  setArrangement: (arrangement: ArrangementV2) => void
): UseArrangementHistoryResult {
  const historyRef = useRef<ArrangementHistory>(EMPTY_ARRANGEMENT_HISTORY);
  const arrangementRef = useRef(arrangement);
  arrangementRef.current = arrangement;
  const [flags, setFlags] = useState<{ canUndo: boolean; canRedo: boolean; undoAction?: string; redoAction?: string }>({ canUndo: false, canRedo: false });
  const sync = useCallback(() => {
    const history = historyRef.current;
    const next = { canUndo: canUndoHistory(history), canRedo: canRedoHistory(history), undoAction: nextUndoAction(history), redoAction: nextRedoAction(history) };
    setFlags((current) =>
      current.canUndo === next.canUndo &&
      current.canRedo === next.canRedo &&
      current.undoAction === next.undoAction &&
      current.redoAction === next.redoAction
        ? current
        : next
    );
  }, []);
  const apply = useCallback(
    (next: ArrangementV2) => {
      arrangementRef.current = next;
      setArrangement(next);
    },
    [setArrangement]
  );
  const commit = useCallback(
    (command: ArrangementCommand) => {
      historyRef.current = recordCommand(historyRef.current, command);
      sync();
      apply(command.redo(arrangementRef.current));
    },
    [apply, sync]
  );
  const undo = useCallback(() => {
    const step = undoArrangement(historyRef.current, arrangementRef.current);
    if (step === null) return false;
    historyRef.current = step.history;
    sync();
    apply(step.arrangement);
    return true;
  }, [apply, sync]);
  const redo = useCallback(() => {
    const step = redoArrangement(historyRef.current, arrangementRef.current);
    if (step === null) return false;
    historyRef.current = step.history;
    sync();
    apply(step.arrangement);
    return true;
  }, [apply, sync]);
  return useMemo(
    () => ({ commit, undo, redo, canUndo: flags.canUndo, canRedo: flags.canRedo, undoAction: flags.undoAction, redoAction: flags.redoAction }),
    [commit, undo, redo, flags]
  );
}
