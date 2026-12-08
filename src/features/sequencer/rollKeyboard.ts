export interface RollCursor { stepIdx: number; midi: number; }
export interface RollKeyboardBounds { stepCount: number; barSteps: number; loMidi: number; hiMidi: number; }
export type RollKeyboardIntent =
  | { kind: "move"; cursor: RollCursor }
  | { kind: "toggle" }
  | { kind: "delete" }
  | { kind: "velocity"; delta: number }
  | { kind: "length"; delta: number };
const SEMITONES_PER_OCTAVE = 12;
const VELOCITY_STEP = 1;
const VELOCITY_STEP_LARGE = 10;
const LENGTH_STEP = 1;
const LENGTH_STEP_LARGE = 4;
const KEYBOARD_DEFAULT_GATE = 0.8;
export function clampCursor(cursor: RollCursor, bounds: RollKeyboardBounds): RollCursor {
  const loMidi = Math.min(bounds.loMidi, bounds.hiMidi);
  const hiMidi = Math.max(bounds.loMidi, bounds.hiMidi);
  const lastStep = Math.max(0, bounds.stepCount - 1);
  return { stepIdx: Math.min(Math.max(0, Math.round(cursor.stepIdx)), lastStep), midi: Math.min(Math.max(loMidi, Math.round(cursor.midi)), hiMidi) };
}
export function rollKeyboardIntent(
  key: string,
  modifiers: { shift?: boolean; meta?: boolean; ctrl?: boolean },
  cursor: RollCursor,
  bounds: RollKeyboardBounds
): RollKeyboardIntent | null {
  if (modifiers.meta || modifiers.ctrl) return null;
  const shift = Boolean(modifiers.shift);
  const move = (dStep: number, dMidi: number): RollKeyboardIntent => ({ kind: "move", cursor: clampCursor( { stepIdx: cursor.stepIdx + dStep, midi: cursor.midi + dMidi }, bounds ) });
  switch (key) {
    case "ArrowLeft":
      return move(-(shift ? bounds.barSteps : 1), 0);
    case "ArrowRight":
      return move(shift ? bounds.barSteps : 1, 0);
    case "ArrowUp":
      return move(0, shift ? SEMITONES_PER_OCTAVE : 1);
    case "ArrowDown":
      return move(0, shift ? -SEMITONES_PER_OCTAVE : -1);
    case "Home":
      return { kind: "move", cursor: clampCursor({ ...cursor, stepIdx: 0 }, bounds) };
    case "End":
      return { kind: "move", cursor: clampCursor({ ...cursor, stepIdx: bounds.stepCount - 1 }, bounds) };
    case "Enter":
    case " ":
      return { kind: "toggle" };
    case "Delete":
    case "Backspace":
      return { kind: "delete" };
    case "+":
    case "=":
      return { kind: "velocity", delta: shift ? VELOCITY_STEP_LARGE : VELOCITY_STEP };
    case "-":
    case "_":
      return { kind: "velocity", delta: shift ? -VELOCITY_STEP_LARGE : -VELOCITY_STEP };
    case "[":
      return { kind: "length", delta: shift ? -LENGTH_STEP_LARGE : -LENGTH_STEP };
    case "]":
      return { kind: "length", delta: shift ? LENGTH_STEP_LARGE : LENGTH_STEP };
    default:
      return null;
  }
}
export interface KeybedBounds { loMidi: number; hiMidi: number; }
export type KeybedIntent =
  | { kind: "move"; midi: number }
  /** Sound the key that already has focus. */
  | { kind: "audition"; midi: number };
export function keybedIntent(
  key: string,
  modifiers: { shift?: boolean; meta?: boolean; ctrl?: boolean },
  midi: number,
  bounds: KeybedBounds
): KeybedIntent | null {
  if (modifiers.meta || modifiers.ctrl) return null;
  const shift = Boolean(modifiers.shift);
  const lo = Math.min(bounds.loMidi, bounds.hiMidi);
  const hi = Math.max(bounds.loMidi, bounds.hiMidi);
  const to = (target: number): KeybedIntent => ({ kind: "move", midi: Math.min(hi, Math.max(lo, Math.round(target))) });
  switch (key) {
    case "ArrowUp":
      return to(midi + (shift ? SEMITONES_PER_OCTAVE : 1));
    case "ArrowDown":
      return to(midi - (shift ? SEMITONES_PER_OCTAVE : 1));
    case "PageUp":
      return to(midi + SEMITONES_PER_OCTAVE);
    case "PageDown":
      return to(midi - SEMITONES_PER_OCTAVE);
    case "Home":
      return to(lo);
    case "End":
      return to(hi);
    case "Enter":
    case " ":
      return { kind: "audition", midi: Math.min(hi, Math.max(lo, Math.round(midi))) };
    default:
      return null;
  }
}
export interface RollRevealInput {
  stepIdx: number;
  rowIdx: number;
  cellW: number;
  rowH: number;
  viewW: number;
  viewH: number;
  scrollLeft: number;
  scrollTop: number;
}
export function scrollToRevealCursor(input: RollRevealInput): { left: number; top: number } {
  const { cellW, rowH, viewW, viewH, scrollLeft, scrollTop } = input;
  if (viewW <= 0 || viewH <= 0) return { left: scrollLeft, top: scrollTop };
  const cellLeft = input.stepIdx * cellW;
  const cellRight = cellLeft + cellW;
  const cellTop = input.rowIdx * rowH;
  const cellBottom = cellTop + rowH;
  let left = scrollLeft;
  let top = scrollTop;
  if (cellLeft < scrollLeft + cellW) left = Math.max(0, cellLeft - cellW);
  else if (cellRight > scrollLeft + viewW - cellW) left = Math.max(0, cellRight + cellW - viewW);
  if (cellTop < scrollTop + rowH) top = Math.max(0, cellTop - rowH);
  else if (cellBottom > scrollTop + viewH - rowH) top = Math.max(0, cellBottom + rowH - viewH);
  return { left, top };
}
