export interface TempoPoint { atBar: number; bpm: number; curve?: "jump" | "linear"; }
const BEATS_PER_BAR = 4;
const MIN_BPM = 20;
const MAX_BPM = 300;
export function secondsPerBarAt(bpm: number): number {
  return (BEATS_PER_BAR * 60) / bpm;
}
function usablePoints(song: { bpm: number; tempoTrack?: TempoPoint[] }): TempoPoint[] {
  const points = (song.tempoTrack ?? [])
    .filter((point) => Number.isFinite(point?.atBar) && Number.isFinite(point?.bpm))
    .filter((point) => point.atBar >= 0 && point.bpm >= MIN_BPM && point.bpm <= MAX_BPM)
    .sort((a, b) => a.atBar - b.atBar);
  const byBar = new Map<number, TempoPoint>();
  for (const point of points) byBar.set(Math.floor(point.atBar), point);
  return [...byBar.values()].sort((a, b) => a.atBar - b.atBar);
}
export function bpmAtBar(song: { bpm: number; tempoTrack?: TempoPoint[] }, bar: number): number {
  const points = usablePoints(song);
  if (points.length === 0) return song.bpm;
  let previous: TempoPoint | null = null;
  for (const point of points) {
    if (point.atBar > bar) break;
    previous = point;
  }
  if (!previous) return song.bpm;
  if (previous.curve !== "linear") return previous.bpm;
  const next = points.find((point) => point.atBar > previous!.atBar) ?? null;
  if (!next) return previous.bpm;
  const span = next.atBar - previous.atBar;
  if (span <= 0) return previous.bpm;
  const travelled = Math.min(1, Math.max(0, (bar - previous.atBar) / span));
  return previous.bpm + (next.bpm - previous.bpm) * travelled;
}
export function barSeconds(song: { bpm: number; tempoTrack?: TempoPoint[] }, bar: number): number {
  return secondsPerBarAt(bpmAtBar(song, bar));
}
export function totalSeconds(song: { bpm: number; tempoTrack?: TempoPoint[] }, bars: number): number {
  let seconds = 0;
  for (let bar = 0; bar < Math.max(0, Math.floor(bars)); bar += 1) seconds += barSeconds(song, bar);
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
    const starts: number[] = [];
    for (let step = 0; step <= totalSteps; step += 1) starts.push(step * stepDur);
    return { starts, lengthAt: () => stepDur, total: totalSteps * stepDur };
  }
  const bars = Math.ceil(totalSteps / stepsPerBar);
  const barStarts: number[] = [0];
  for (let bar = 0; bar < bars; bar += 1) barStarts.push(barStarts[bar]! + barSeconds(song, bar));
  const starts: number[] = [];
  for (let step = 0; step <= totalSteps; step += 1) {
    const bar = Math.floor(step / stepsPerBar);
    const withinBar = step - bar * stepsPerBar;
    starts.push(barStarts[bar]! + (withinBar / stepsPerBar) * barSeconds(song, bar));
  }
  return {
    starts,
    lengthAt: (step: number) => starts[Math.min(step + 1, totalSteps)]! - starts[Math.min(step, totalSteps)]!,
    total: starts[totalSteps]!,
  };
}
