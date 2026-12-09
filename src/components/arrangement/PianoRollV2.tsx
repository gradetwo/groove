import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { STEPS_PER_BEAT, STEP_BEATS } from "../../data/noteEvents";
import type { NoteEvent } from "../../types/arrangementV2";
import { DEFAULT_NOTE_CONVENTION, noteName as sharedNoteName, type NoteConvention } from "../../data/pitchTruth";
export interface PianoRollV2Props {
  notes: readonly NoteEvent[];
  onAddNote: (note: NoteEvent) => void;
  onRemoveNote: (at: { pitch: number; startBeats: number }) => void;
  onMoveNote?: (from: { pitch: number; startBeats: number }, to: { pitch: number; startBeats: number }) => void;
  onResizeNote?: (at: { pitch: number; startBeats: number }, lengthBeats: number) => void;
  beats?: number;
  onSetBars?: (bars: number) => void;
  lowPitch?: number;
  highPitch?: number;
  onAudition?: (midi: number) => void;
  onSelectionChange?: (at: readonly { pitch: number; startBeats: number }[]) => void;
  onRemoveSelection?: (at: readonly { pitch: number; startBeats: number }[]) => void;
  selectionVelocity?: number;
  onSetSelectionVelocity?: (velocity: number) => void;
  onToggleTransport?: () => void;
}
const DEFAULT_VISIBLE_STEPS = 64;
const VISIBLE_MARGIN_STEPS = 4;
const CELL = 12;
const ROW_HEIGHT = 16;
function isTextEntryTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element || typeof element.closest !== "function") return false;
  if (element.isContentEditable) return true;
  const editableHost = element.closest<HTMLElement>("[contenteditable]");
  if (editableHost && editableHost.isContentEditable) return true;
  const control = element.closest<HTMLElement>("input, textarea, select");
  if (!control) return false;
  if (control.tagName === "TEXTAREA" || control.tagName === "SELECT") return true;
  const type = (control as HTMLInputElement).type?.toLowerCase() || "text";
  return type !== "range";
}
function pitchRows(low: number, high: number): number[] {
  return Array.from({ length: high - low + 1 }, (_, index) => high - index);
}
export function noteName(pitch: number, convention: NoteConvention = DEFAULT_NOTE_CONVENTION): string {
  return sharedNoteName(pitch, convention);
}
const isBlackKey = (pitch: number) => ((0b010101001010 >> (((pitch % 12) + 12) % 12)) & 1) !== 0;
export const PianoRollV2 = memo(function PianoRollV2({ notes, onAddNote, onRemoveNote, onMoveNote, onResizeNote, beats = 16, onSetBars, lowPitch = 48, highPitch = 84, onAudition, onSelectionChange, onRemoveSelection, onToggleTransport, selectionVelocity, onSetSelectionVelocity }: PianoRollV2Props) {
  const { t } = useLanguage();
  const [lengthBeats, setLengthBeats] = useState(1);
  const [velocity, setVelocity] = useState(100);
  const [selected, setSelected] = useState<readonly { pitch: number; startBeats: number }[]>([]);
  const choose = (next: readonly { pitch: number; startBeats: number }[]) => {
    setSelected(next);
    onSelectionChange?.(next);
  };
  const selectedKeySet = useMemo(() => {
    const set = new Set<string>();
    for (let i = 0; i < selected.length; i++) set.add(`${selected[i]!.pitch}:${selected[i]!.startBeats}`);
    return set;
  }, [selected]);
  const isSelected = (pitch: number, startBeats: number) => selectedKeySet.has(`${pitch}:${startBeats}`);
  const drag = useRef<{ kind: "move" | "resize"; from: { pitch: number; startBeats: number }; to: { pitch: number; startBeats: number } } | undefined>(undefined);
  const pressed = useRef<{ pitch: number; step: number } | undefined>(undefined);
  const panel = useRef<HTMLDivElement | null>(null);
  const scroller = useRef<HTMLDivElement | null>(null);
  const [visibleSteps, setVisibleSteps] = useState<{ from: number; to: number }>({ from: 0, to: DEFAULT_VISIBLE_STEPS });
  useEffect(() => {
    const clear = () => {
      drag.current = undefined;
      pressed.current = undefined;
    };
    window.addEventListener("pointerup", clear);
    window.addEventListener("pointercancel", clear);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("pointerup", clear);
      window.removeEventListener("pointercancel", clear);
      window.removeEventListener("blur", clear);
    };
  }, []);
  const steps = Math.round(beats * STEPS_PER_BEAT);
  const rows = useMemo(() => {
    let lowest = lowPitch;
    let highest = highPitch;
    for (const note of notes) {
      if (note.pitch < lowest) lowest = note.pitch;
      if (note.pitch > highest) highest = note.pitch;
    }
    return pitchRows(lowest, highest);
  }, [lowPitch, highPitch, notes]);
  useEffect(() => {
    const element = scroller.current;
    const measure = () => {
      const width = element?.clientWidth ?? 0;
      const scrollLeft = element?.scrollLeft ?? 0;
      const from = Math.max(0, Math.floor(scrollLeft / CELL) - VISIBLE_MARGIN_STEPS);
      const count = width > 0 ? Math.ceil(width / CELL) + VISIBLE_MARGIN_STEPS * 2 : DEFAULT_VISIBLE_STEPS;
      const nextTo = Math.max(from, Math.min(steps, from + count));
      setVisibleSteps((prev) => (prev.from === from && prev.to === nextTo ? prev : { from, to: nextTo }));
    };
    measure();
    element?.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure, { passive: true });
    return () => {
      element?.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [steps]);
  const byRow = useMemo(() => {
    const map = new Map<number, NoteEvent[]>();
    for (const note of notes) {
      const step = Math.round(note.startBeats / STEP_BEATS);
      if (step < 0 || step >= steps) continue;
      const list = map.get(note.pitch) ?? [];
      list.push(note);
      map.set(note.pitch, list);
    }
    return map;
  }, [notes, steps]);
  const commitMove = useCallback(
    (from: { pitch: number; startBeats: number }, to: { pitch: number; startBeats: number }) => {
      onMoveNote?.(from, to);
      if (to.pitch !== from.pitch) onAudition?.(to.pitch);
    },
    [onMoveNote, onAudition]
  );
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    if (isTextEntryTarget(event.target)) return;
    if (event.code === "Space" || event.key === " ") {
      const button = (event.target as HTMLElement | null)?.closest?.("button");
      if (button && button.dataset.note === undefined) return;
      if (onToggleTransport === undefined) return;
      event.preventDefault();
      onToggleTransport();
      return;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      if (selected.length === 0) return;
      const doomed = notes.filter((candidate) => isSelected(candidate.pitch, candidate.startBeats));
      if (doomed.length === 0) return;
      event.preventDefault();
      choose([]);
      if (onRemoveSelection) {
        onRemoveSelection(doomed.map((note) => ({ pitch: note.pitch, startBeats: note.startBeats })));
      } else {
        for (const note of doomed) onRemoveNote({ pitch: note.pitch, startBeats: note.startBeats });
      }
    }
  };
  return (
    <div ref={panel} data-testid="piano-roll-v2" tabIndex={-1} onKeyDown={handleKeyDown} className="flex flex-col gap-2 p-3 rounded border border-[rgb(var(--d-line))]">
      <div className="flex flex-wrap items-center gap-3 text-xs text-text opacity-80">
        <span>{t("roll_hint")}</span>
        <label className="flex items-center gap-2">
          {t("roll_length")}
          <input
            type="number"
            min={STEP_BEATS}
            max={8}
            step={STEP_BEATS}
            value={lengthBeats}
            aria-label={t("roll_length")}
            onChange={(event) => setLengthBeats(Math.max(STEP_BEATS, Number(event.target.value)))}
            className="w-16 px-1 py-0.5 rounded bg-transparent border border-[rgb(var(--d-line))] text-text"
          />
        </label>
        {onSetBars && (
          <span className="flex items-center gap-1">
            <button
              type="button"
              data-testid="roll-remove-bar"
              aria-label={t("roll_remove_bar")}
              onClick={() => onSetBars(Math.max(1, Math.round(beats / 4) - 1))}
              className="px-2 py-0.5 rounded border border-[rgb(var(--d-line))] text-text"
            >
              −
            </button>
            <span data-testid="roll-bars" className="font-['JetBrains_Mono']">{Math.round(beats / 4)} {t("roll_bars_unit")}</span>
            <button type="button" data-testid="roll-add-bar" aria-label={t("roll_add_bar")} onClick={() => onSetBars(Math.round(beats / 4) + 1)} className="px-2 py-0.5 rounded border border-[rgb(var(--d-line))] text-text">
              +
            </button>
          </span>
        )}
        <label className="flex items-center gap-2">
          {t("keyboard_velocity")}
          <input type="range" min={1} max={127} value={velocity} aria-label={t("keyboard_velocity")} onChange={(event) => setVelocity(Number(event.target.value))} className="w-24" />
          <span data-testid="roll-velocity-value" className="w-8 text-right font-['JetBrains_Mono']">{velocity}</span>
        </label>
        {/**
          * ⭐ **The selected notes' own velocity, here rather than only in the panel's toolbar.**
          *
          * Finding D4 from the independent evaluation: with a note selected there was no reading and no way to change
          * it — the slider beside this one is for notes not yet written, which is why a probe (and a person) looking
          * *inside the roll* found nothing. Shown only when something is selected, so it cannot be mistaken for the
          * new-note control next to it.
          */}
        {selected.length > 0 && onSetSelectionVelocity !== undefined && (
          <label data-testid="selected-note-velocity" className="flex items-center gap-2 text-[10px] uppercase tracking-widest text-text-sub">
            {t("roll_selection_velocity")}
            <input
              type="range"
              min={1}
              max={127}
              value={selectionVelocity ?? velocity}
              aria-label={t("roll_selection_velocity")}
              data-testid="roll-selection-velocity"
              onChange={(event) => onSetSelectionVelocity(Number(event.target.value))}
              className="w-24"
            />
            <span data-testid="roll-selection-velocity-value" className="w-8 text-right font-['JetBrains_Mono']">{selectionVelocity ?? velocity}</span>
          </label>
        )}
      </div>
      <div className="overflow-x-auto" ref={scroller}>
        <div className="flex flex-col" style={{ minWidth: steps * CELL + 48 }} data-testid="roll-grid">
          {rows.map((pitch) => {
            const rowNotes = byRow.get(pitch) ?? [];
            const visibleRowNotes = rowNotes.filter((note) => {
              const startStep = Math.round(note.startBeats / STEP_BEATS);
              const endStep = startStep + Math.ceil(note.lengthBeats / STEP_BEATS);
              return startStep < visibleSteps.to && endStep > visibleSteps.from;
            });
            return (
              <div key={pitch} className="flex items-stretch">
                <span
                  className={`w-12 shrink-0 pr-1 text-right font-['JetBrains_Mono'] text-[9px] leading-4 ${
                    pitch % 12 === 0 ? "text-text" : "text-text-sub"
                  }`}
                  style={{ height: ROW_HEIGHT }}
                >
                  {noteName(pitch)}
                </span>
                {/* One positioned layer per row: the cells are the click grid, and the notes sit above them without moving any of them. */}
                <div className="relative" style={{ width: steps * CELL, height: ROW_HEIGHT }}>
                  <div className="absolute inset-0">
                    {Array.from({ length: Math.max(0, visibleSteps.to - visibleSteps.from) }, (_, index) => visibleSteps.from + index).map((step) => (
                      <button
                        key={step}
                        type="button"
                        data-testid={`roll-cell-${pitch}-${step}`}
                        data-note="false"
                        aria-label={t("roll_add_note", { note: noteName(pitch) })}
                        onPointerDown={() => {
                          pressed.current = { pitch, step };
                          panel.current?.focus({ preventScroll: true });
                        }}
                        onPointerEnter={() => {
                          if (drag.current) drag.current = { ...drag.current, to: { pitch, startBeats: step * STEP_BEATS } };
                        }}
                        onPointerUp={() => {
                          const started = drag.current;
                          drag.current = undefined;
                          if (started) {
                            if (started.to.pitch !== started.from.pitch || Math.round(started.to.startBeats / STEP_BEATS) !== Math.round(started.from.startBeats / STEP_BEATS)) {
                              commitMove(started.from, { pitch, startBeats: step * STEP_BEATS });
                            }
                            return;
                          }
                          const from = pressed.current;
                          pressed.current = undefined;
                          if (from && from.pitch === pitch && from.step === step) {
                            onAddNote({ pitch, startBeats: step * STEP_BEATS, lengthBeats, velocity });
                            choose([{ pitch, startBeats: step * STEP_BEATS }]);
                            onAudition?.(pitch);
                          } else if (from) {
                            const s0 = Math.min(from.step, step), s1 = Math.max(from.step, step);
                            const p0 = Math.min(from.pitch, pitch), p1 = Math.max(from.pitch, pitch);
                            choose(
                              notes
                                .filter((n) => n.startBeats >= s0 * STEP_BEATS && n.startBeats <= s1 * STEP_BEATS && n.pitch >= p0 && n.pitch <= p1)
                                .map((n) => ({ pitch: n.pitch, startBeats: n.startBeats }))
                            );
                          }
                        }}
                        style={{ position: "absolute", left: step * CELL, width: CELL, height: ROW_HEIGHT }}
                        className={`border-r border-b border-[rgb(var(--d-line))] ${
                          isBlackKey(pitch) ? "bg-[var(--d-panel2,rgba(255,255,255,0.06))]" : "bg-transparent"
                        } ${step % STEPS_PER_BEAT === 0 ? "border-l border-l-[rgb(var(--d-line))]" : ""}`}
                      />
                    ))}
                  </div>
                  {visibleRowNotes.map((note) => {
                    const step = Math.round(note.startBeats / STEP_BEATS);
                    return (
                      <div
                        key={`${note.pitch}-${note.startBeats}`}
                        data-testid={`roll-note-${pitch}-${step}`}
                        data-note="true"
                        data-length={note.lengthBeats}
                        data-velocity={note.velocity}
                        data-selected={isSelected(note.pitch, note.startBeats) ? "true" : "false"}
                        tabIndex={-1}
                        aria-label={t("roll_remove_note", { note: noteName(pitch) })}
                        onPointerDown={() => {
                          drag.current = { kind: "move", from: { pitch, startBeats: note.startBeats }, to: { pitch, startBeats: note.startBeats } };
                          choose([{ pitch, startBeats: note.startBeats }]);
                          panel.current?.focus({ preventScroll: true });
                        }}
                        onPointerEnter={() => {
                          if (drag.current) drag.current = { ...drag.current, to: { pitch, startBeats: step * STEP_BEATS } };
                        }}
                        onPointerUp={() => {
                          const started = drag.current;
                          drag.current = undefined;
                          if (!started) return;
                          const samePlace = started.to.pitch === pitch && Math.round(started.to.startBeats / STEP_BEATS) === step;
                          if (samePlace) onRemoveNote({ pitch, startBeats: note.startBeats });
                          else commitMove(started.from, { pitch, startBeats: step * STEP_BEATS });
                        }}
                        style={{ left: step * CELL, width: Math.max(CELL, (note.lengthBeats / STEP_BEATS) * CELL), height: ROW_HEIGHT }}
                        className={`absolute top-0 z-10 cursor-grab rounded-sm bg-[rgb(var(--d-accent))] ${
                          isSelected(note.pitch, note.startBeats) ? "outline outline-2 outline-[rgb(var(--d-on-accent))]" : ""
                        }`}
                      >
                        {onResizeNote && (
                          <span
                            data-testid={`roll-resize-${pitch}-${step}`}
                            aria-label={t("roll_resize_note", { note: noteName(pitch) })}
                            onPointerDown={(event) => {
                              event.stopPropagation();
                              drag.current = { kind: "resize", from: { pitch, startBeats: note.startBeats }, to: { pitch, startBeats: note.startBeats } };
                              choose([{ pitch, startBeats: note.startBeats }]);
                              panel.current?.focus({ preventScroll: true });
                            }}
                            onPointerEnter={() => {
                              if (drag.current?.kind === "resize") drag.current = { ...drag.current, to: { pitch, startBeats: step * STEP_BEATS } };
                            }}
                            onPointerUp={(event) => {
                              event.stopPropagation();
                              const started = drag.current;
                              drag.current = undefined;
                              if (!started || started.kind !== "resize") return;
                              if (started.to.startBeats <= note.startBeats) return;
                              onResizeNote(note, Math.round((started.to.startBeats - note.startBeats) / STEP_BEATS) * STEP_BEATS);
                            }}
                            style={{ width: 4, height: ROW_HEIGHT }}
                            className="absolute right-0 top-0 cursor-col-resize bg-[var(--d-ink,rgba(0,0,0,0.4))]"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
});
