export interface TempoPoint { atBar: number; bpm: number; curve?: "jump" | "linear"; }
const BEATS_PER_BAR = 4;
const MIN_BPM = 20;
const MAX_BPM = 300;
export function secondsPerBarAt(bpm: number): number {
  return (BEATS_PER_BAR * 60) / bpm;
}
function usablePoints(song: { bpm: number; tempoTrack?: TempoPoint[] }): TempoPoint[] {
  const raw = song.tempoTrack;
  if (!raw || raw.length === 0) return [];
  const valid: TempoPoint[] = [];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i];
    if (p && Number.isFinite(p.atBar) && Number.isFinite(p.bpm) && p.atBar >= 0 && p.bpm >= MIN_BPM && p.bpm <= MAX_BPM) {
      valid.push(p);
    }
  }
  if (valid.length === 0) return [];
  valid.sort((a, b) => a.atBar - b.atBar);
  const byBar = new Map<number, TempoPoint>();
  for (let i = 0; i < valid.length; i++) byBar.set(Math.floor(valid[i]!.atBar), valid[i]!);
  return [...byBar.values()].sort((a, b) => a.atBar - b.atBar);
}
function bpmFromPoints(baseBpm: number, points: readonly TempoPoint[], bar: number): number {
  const len = points.length;
  if (len === 0) return baseBpm;
  // Binary search last point with atBar <= bar
  let lo = 0;
  let hi = len - 1;
  let prevIdx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid]!.atBar <= bar) {
      prevIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (prevIdx === -1) return baseBpm;
  const previous = points[prevIdx]!;
  if (previous.curve !== "linear") return previous.bpm;
  const next = prevIdx + 1 < len ? points[prevIdx + 1]! : null;
  if (!next) return previous.bpm;
  const span = next.atBar - previous.atBar;
  if (span <= 0) return previous.bpm;
  const travelled = Math.min(1, Math.max(0, (bar - previous.atBar) / span));
  return previous.bpm + (next.bpm - previous.bpm) * travelled;
}
export function bpmAtBar(song: { bpm: number; tempoTrack?: TempoPoint[] }, bar: number): number {
  const points = usablePoints(song);
  return bpmFromPoints(song.bpm, points, bar);
}
export function barSeconds(song: { bpm: number; tempoTrack?: TempoPoint[] }, bar: number): number {
  return secondsPerBarAt(bpmAtBar(song, bar));
}
export function totalSeconds(song: { bpm: number; tempoTrack?: TempoPoint[] }, bars: number): number {
  const count = Math.max(0, Math.floor(bars));
  if (count === 0) return 0;
  const points = usablePoints(song);
  if (points.length === 0) return count * secondsPerBarAt(song.bpm);
  let seconds = 0;
  let ptIdx = -1;
  const pLen = points.length;
  for (let bar = 0; bar < count; bar++) {
    while (ptIdx + 1 < pLen && points[ptIdx + 1]!.atBar <= bar) ptIdx++;
    let bpm = song.bpm;
    if (ptIdx >= 0) {
      const prev = points[ptIdx]!;
      if (prev.curve === "linear" && ptIdx + 1 < pLen) {
        const next = points[ptIdx + 1]!;
        const span = next.atBar - prev.atBar;
        bpm = span > 0 ? prev.bpm + (next.bpm - prev.bpm) * Math.min(1, Math.max(0, (bar - prev.atBar) / span)) : prev.bpm;
      } else {
        bpm = prev.bpm;
      }
    }
    seconds += (BEATS_PER_BAR * 60) / bpm;
  }
  return seconds;
}
export function stepTiming(
  song: { bpm: number; tempoTrack?: TempoPoint[] },
  totalSteps: number,
  stepsPerBar = 16
): { starts: number[]; lengthAt: (step: number) => number; total: number } {
  const stepDur = 60 / song.bpm / 4;
  const points = usablePoints(song);
  if (points.length === 0) {
    const starts = new Array<number>(totalSteps + 1);
    for (let step = 0; step <= totalSteps; step++) starts[step] = step * stepDur;
    return { starts, lengthAt: () => stepDur, total: totalSteps * stepDur };
  }
  const bars = Math.ceil(totalSteps / stepsPerBar);
  const barStarts = new Float64Array(bars + 1);
  const barDurs = new Float64Array(bars + 1);
  let ptIdx = -1;
  const pLen = points.length;
  const invStepsPerBar = 1 / stepsPerBar;
  for (let bar = 0; bar <= bars; bar++) {
    while (ptIdx + 1 < pLen && points[ptIdx + 1]!.atBar <= bar) ptIdx++;
    let bpm = song.bpm;
    if (ptIdx >= 0) {
      const prev = points[ptIdx]!;
      if (prev.curve === "linear" && ptIdx + 1 < pLen) {
        const next = points[ptIdx + 1]!;
        const span = next.atBar - prev.atBar;
        bpm = span > 0 ? prev.bpm + (next.bpm - prev.bpm) * Math.min(1, Math.max(0, (bar - prev.atBar) / span)) : prev.bpm;
      } else {
        bpm = prev.bpm;
      }
    }
    const dur = (BEATS_PER_BAR * 60) / bpm;
    barDurs[bar] = dur;
    if (bar < bars) barStarts[bar + 1] = barStarts[bar]! + dur;
  }
  const starts = new Array<number>(totalSteps + 1);
  for (let step = 0; step <= totalSteps; step++) {
    const bar = Math.floor(step * invStepsPerBar);
    const withinBar = step - bar * stepsPerBar;
    starts[step] = barStarts[bar]! + withinBar * invStepsPerBar * barDurs[bar]!;
  }
  return {
    starts,
    lengthAt: (step: number) => starts[Math.min(step + 1, totalSteps)]! - starts[Math.min(step, totalSteps)]!,
    total: starts[totalSteps]!,
  };
}
