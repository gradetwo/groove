import { RENDER_BUDGET_MS, RENDER_PROGRESS_HEARTBEAT_MS } from "./budget";
export interface ProgressReporter {
  report(progressMs: number, message: string): void;
  reportOf(progress: number, total: number | undefined, message: string): void;
}
export type ProgressSink = (token: string | number, progress: number, total: number | undefined, message: string) => void;
export function createRenderProgress(token: string | number | undefined, notify: ProgressSink): ProgressReporter | undefined {
  if (token === undefined) return undefined;
  let last = -1;
  let lastOwn = -1;
  let lastMessage: string | undefined;
  const send = (progress: number, total: number | undefined, message: string): void => {
    try {
      notify(token, progress, total, message);
    } catch {
      // The client hung up or the transport is gone; a render must not fail because it could not narrate itself.
    }
  };
  return {
    report(progressMs, message) {
      if (!Number.isFinite(progressMs) || progressMs <= last) return;
      last = progressMs;
      send(Math.round(progressMs), RENDER_BUDGET_MS, message);
    },
    reportOf(progress, total, message) {
      if (!Number.isFinite(progress)) return;
      if (total !== undefined && (!Number.isFinite(total) || total < progress)) return;
      if (progress < lastOwn || (progress === lastOwn && message === lastMessage)) return;
      lastOwn = progress;
      lastMessage = message;
      send(progress, total, message);
    },
  };
}
export function createFrameProgress(
  reporter: ProgressReporter | undefined,
  message: (frames: number, total: number) => string,
  now: () => number = Date.now
): (frames: number, total: number) => void {
  let lastAt = Number.NEGATIVE_INFINITY;
  return (frames, total) => {
    if (!reporter) return;
    if (!Number.isFinite(frames) || !Number.isFinite(total) || total <= 0) return;
    const at = now();
    if (at - lastAt < RENDER_PROGRESS_HEARTBEAT_MS) return;
    lastAt = at;
    const bounded = Math.max(0, Math.min(frames, total));
    reporter.reportOf(bounded, total, message(bounded, total));
  };
}
export async function runWithProgress<T>(
  reporter: ProgressReporter | undefined,
  phase: string,
  work: () => Promise<T>
): Promise<T> {
  if (!reporter) return work();
  const startedAt = Date.now();
  reporter.report(0, phase);
  const timer = setInterval(() => {
    reporter.report(Date.now() - startedAt, `${phase} — still working`);
  }, RENDER_PROGRESS_HEARTBEAT_MS);
  timer.unref?.();
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}
