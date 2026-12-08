import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { Header } from "../components/Header";
import { LanguageProvider } from "../i18n/LanguageContext";
type FrameCallback = (now: number) => void;
interface FrameScheduler {
  requestFrame: (cb: FrameCallback) => number;
  cancelFrame: (id: number) => void;
  tick: (intervalMs: number) => number;
  calls: () => number;
  pending: () => number;
}
function installFrameScheduler(): FrameScheduler {
  let nextId = 0;
  let tickIndex = 0;
  let calls = 0;
  const pending = new Map<number, FrameCallback>();
  const requestFrame = (cb: FrameCallback): number => {
    const id = ++nextId;
    pending.set(id, cb);
    return id;
  };
  const cancelFrame = (id: number): void => {
    pending.delete(id);
  };
  const tick = (intervalMs: number): number => {
    const now = ++tickIndex * intervalMs;
    const due = [...pending.values()];
    pending.clear();
    act(() => {
      for (const cb of due) {
        calls += 1;
        cb(now);
      }
    });
    return now;
  };
  return { requestFrame, cancelFrame, tick, calls: () => calls, pending: () => pending.size };
}
const originalRaf = globalThis.requestAnimationFrame;
const originalCaf = globalThis.cancelAnimationFrame;
function installRecordingCanvas() {
  const ctx = { clearRect: vi.fn(), fillRect: vi.fn(), fillStyle: "" };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  return ctx;
}
function makeAnalyser() {
  return {
    frequencyBinCount: 1024,
    getByteFrequencyData: vi.fn((data: Uint8Array) => {
      for (let i = 0; i < data.length; i++) data[i] = (i * 7) % 256;
    }),
  } as unknown as AnalyserNode;
}
function renderHeader(opts: { isPlaying: boolean; analyser: AnalyserNode | null }) {
  return render(
    <LanguageProvider>
      <Header currentTab="studio" onSelectTab={vi.fn()} onOpenSearch={vi.fn()} onRandomGenre={vi.fn()} analyser={opts.analyser} isPlaying={opts.isPlaying} />
    </LanguageProvider>
  );
}
beforeEach(() => {
  localStorage.setItem("groove_language", "zh");
});
afterEach(() => {
  globalThis.requestAnimationFrame = originalRaf;
  globalThis.cancelAnimationFrame = originalCaf;
  cleanup();
  vi.restoreAllMocks();
});
describe("visualiser frame throttle · the 25 ms floor does not kill the loop", () => {
  it("re-arms every tick while playing and throttles the draw to the ~40 FPS floor", () => {
    const scheduler = installFrameScheduler();
    globalThis.requestAnimationFrame = scheduler.requestFrame;
    globalThis.cancelAnimationFrame = scheduler.cancelFrame;
    const ctx = installRecordingCanvas();
    renderHeader({ isPlaying: true, analyser: makeAnalyser() });
    const INTERVAL_MS = 8.33;
    const TICKS = 120;
    const THROTTLE_MS = 25;
    for (let i = 0; i < TICKS; i++) scheduler.tick(INTERVAL_MS);
    const draws = ctx.clearRect.mock.calls.length;
    const calls = scheduler.calls();
    expect(calls).toBe(TICKS);
    expect(scheduler.pending()).toBe(1);
    const maxDraws = Math.ceil((TICKS * INTERVAL_MS) / THROTTLE_MS) + 1;
    const minDraws = Math.floor(maxDraws / 3);
    expect(draws).toBeGreaterThanOrEqual(minDraws);
    expect(draws).toBeLessThanOrEqual(maxDraws);
    expect(draws).toBeLessThan(TICKS);
    expect(draws).toBe(30);
  });
  it("stops re-arming when idle and draws the static bars exactly once", () => {
    const scheduler = installFrameScheduler();
    globalThis.requestAnimationFrame = scheduler.requestFrame;
    globalThis.cancelAnimationFrame = scheduler.cancelFrame;
    const ctx = installRecordingCanvas();
    renderHeader({ isPlaying: false, analyser: null });
    const TICKS = 60;
    for (let i = 0; i < TICKS; i++) scheduler.tick(8.33);
    expect(scheduler.calls()).toBe(1);
    expect(scheduler.pending()).toBe(0);
    expect(ctx.clearRect).toHaveBeenCalledTimes(1);
    expect(ctx.fillRect).toHaveBeenCalledTimes(32);
  });
});
