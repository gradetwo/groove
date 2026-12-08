import { GenreCategory, SequencerPattern, SequencerTrack } from "../types/genre";
import { resolveMixTrackId } from "./genreMix";
export interface MidFillSetting { padTopCeiling: number; bassWalkFloor: number; maxStackNotes: number; }
export const MID_FILL: MidFillSetting = { padTopCeiling: 72, bassWalkFloor: 3, maxStackNotes: 6 };
export const MID_FILL_EXCEPTIONS: Record<string, Partial<MidFillSetting>> = {};
export function getMidFill(genreId?: string | null): MidFillSetting {
  const exception = genreId ? MID_FILL_EXCEPTIONS[genreId] : undefined;
  return exception ? { ...MID_FILL, ...exception } : MID_FILL;
}
function pitchesOf(track: SequencerTrack): number[] {
  const stacked = (track.pitches ?? []).flatMap((stack) => (Array.isArray(stack) ? stack : []));
  const mono = (track.pitch ?? []).filter((note): note is number => typeof note === "number" && note > 0);
  return [...stacked, ...mono];
}
export function applyMidRangeFill(
  pattern: SequencerPattern,
  genreId: string | undefined | null,
  _category?: GenreCategory
): SequencerPattern {
  if (!genreId) return pattern;
  const setting = getMidFill(genreId);
  let changed = false;
  const tracks = (pattern.tracks ?? []).map((track) => {
    const role = resolveMixTrackId(track);
    if (role === "chords") {
      const padded = padChords(track, setting);
      changed = changed || padded !== track;
      return padded;
    }
    if (role === "bass") {
      const marks = chordMarks(pattern);
      const walked = walkBass(track, setting, marks.steps, marks.roots);
      changed = changed || walked !== track;
      return walked;
    }
    return track;
  });
  return changed ? { ...pattern, tracks } : pattern;
}
function chordMarks(pattern: SequencerPattern): { steps: number[]; roots: Map<number, number> } {
  const chords = (pattern.tracks ?? []).find((track) => resolveMixTrackId(track) === "chords");
  const steps: number[] = [];
  const roots = new Map<number, number>();
  if (!chords) return { steps, roots };
  for (let step = 0; step < (chords.steps ?? []).length; step += 1) {
    if ((chords.steps ?? [])[step] <= 0) continue;
    steps.push(step);
    const stack = chords.pitches?.[step];
    const note = Array.isArray(stack) && stack.length
      ? Math.min(...stack)
      : typeof chords.pitch?.[step] === "number"
        ? (chords.pitch[step] as number)
        : undefined;
    if (typeof note === "number") roots.set(step, note);
  }
  return { steps, roots };
}
function padChords(track: SequencerTrack, setting: MidFillSetting): SequencerTrack {
  const stacks = track.pitches;
  if (!Array.isArray(stacks) || !stacks.some((stack) => Array.isArray(stack) && stack.length)) return track;
  let touched = false;
  const pitches = stacks.map((stack) => {
    if (!Array.isArray(stack) || !stack.length) return stack;
    const top = Math.max(...stack);
    if (top >= setting.padTopCeiling) return stack;
    const doubled = top + 12;
    if (stack.includes(doubled) || stack.length >= setting.maxStackNotes) return stack;
    touched = true;
    return [...stack, doubled];
  });
  return touched ? { ...track, pitches } : track;
}
function walkBass(track: SequencerTrack, setting: MidFillSetting, marks: number[], chordRoots: Map<number, number>): SequencerTrack {
  const steps = track.steps ?? [];
  const onsets: number[] = [];
  for (let step = 0; step < steps.length; step += 1) if (steps[step] > 0) onsets.push(step);
  if (onsets.length < 2) return track;
  const existing = new Set(pitchesOf(track).filter((note) => note > 0));
  if (existing.size >= setting.bassWalkFloor) return track;
  if (!marks.length) return track;
  const stackLane = Array.isArray(track.pitches) && track.pitches.some((stack) => Array.isArray(stack));
  const stack = stackLane ? [...(track.pitches as (number[] | null)[])] : null;
  const mono = track.pitch ? [...track.pitch] : null;
  if (!stack && !mono) return track;
  const spanOf = (step: number): number => {
    let mark = marks[0];
    for (const candidate of marks) {
      if (candidate <= step) mark = candidate;
      else break;
    }
    return mark;
  };
  const inRegister = (chordRoot: number, reference: number): number => {
    let note = chordRoot;
    while (note - reference > 6) note -= 12;
    while (reference - note > 6) note += 12;
    return note;
  };
  let touched = false;
  const spans = new Map<number, number[]>();
  for (const step of onsets) {
    const mark = spanOf(step);
    spans.set(mark, [...(spans.get(mark) ?? []), step]);
  }
  for (const [mark, span] of spans) {
    const chordRoot = chordRoots.get(mark);
    span.forEach((step, index) => {
      const here = stack?.[step] ?? (typeof mono?.[step] === "number" ? [mono[step] as number] : null);
      if (!here || !here.length) return;
      const reference = Math.min(...here);
      const root = typeof chordRoot === "number" ? inRegister(chordRoot, reference) : reference;
      const shift = index === 0 ? 0 : index === span.length - 1 ? 7 : 12;
      const moved = [root + shift];
      if (moved[0] === reference) return;
      if (stack) stack[step] = moved;
      if (mono) mono[step] = moved[0];
      touched = true;
    });
  }
  if (!touched) return track;
  return { ...track, ...(stack ? { pitches: stack } : {}), ...(mono ? { pitch: mono } : {}) };
}
