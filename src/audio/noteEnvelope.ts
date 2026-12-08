export interface NoteEnvelopeOptions { attackSec?: number; dropMaxSec?: number; releaseMinSec?: number; dropRatio?: number; }
export interface NoteEnvelopeTimes { attackAt: number; dropAt: number; releaseAt: number; stopAt: number; }
export const MIN_DECLICK_SEC = 0.004;
export function noteEnvelopeTimes(now: number, gateSec: number, options: NoteEnvelopeOptions = {}): NoteEnvelopeTimes {
  const attackSec = options.attackSec ?? 0.006;
  const dropMaxSec = options.dropMaxSec ?? 0.22;
  const releaseMinSec = options.releaseMinSec ?? MIN_DECLICK_SEC;
  const gate = Math.max(0, gateSec);
  const attack = Math.min(attackSec, Math.max(MIN_DECLICK_SEC, gate * 0.25));
  const attackAt = now + attack;
  const dropSpan = Math.max(MIN_DECLICK_SEC, Math.min(dropMaxSec, gate - attack - releaseMinSec));
  const dropAt = attackAt + dropSpan;
  const releaseAt = Math.max(dropAt + releaseMinSec, now + gate);
  return { attackAt, dropAt, releaseAt, stopAt: releaseAt + 0.02 };
}
export interface GainParamLike {
  setValueAtTime: (value: number, time: number) => unknown;
  linearRampToValueAtTime: (value: number, time: number) => unknown;
  exponentialRampToValueAtTime: (value: number, time: number) => unknown;
}
export function scheduleNoteEnvelope(
  param: GainParamLike,
  args: { now: number; peak: number; gateSec: number; options?: NoteEnvelopeOptions }
): NoteEnvelopeTimes {
  const { now, peak, gateSec } = args;
  const options = args.options ?? {};
  const times = noteEnvelopeTimes(now, gateSec, options);
  const dropRatio = options.dropRatio ?? 0.58;
  const floor = 0.0001;
  param.setValueAtTime(floor, now);
  param.linearRampToValueAtTime(Math.max(peak, floor), times.attackAt);
  param.exponentialRampToValueAtTime(Math.max(peak * dropRatio, floor), times.dropAt);
  param.exponentialRampToValueAtTime(floor, times.releaseAt);
  return times;
}
