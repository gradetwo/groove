import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useTransportControls } from "../features/sequencer/hooks/useTransportControls";
import { LanguageProvider } from "../i18n/LanguageContext";
import { announcer } from "../platform/announcer";
import { AudioEngine } from "../audio/AudioEngine";
import { installFakeAudioContext } from "./helpers/fakeAudio";
import React from "react";
interface FakeEngine {
  play: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  canReturnToStart: ReturnType<typeof vi.fn<() => boolean>>;
  isAudioBlocked: ReturnType<typeof vi.fn>;
  setBpm: ReturnType<typeof vi.fn>;
  setPattern: ReturnType<typeof vi.fn>;
  setSwing: ReturnType<typeof vi.fn>;
  setTimeSignature: ReturnType<typeof vi.fn>;
  setResolution: ReturnType<typeof vi.fn>;
  setDrumsOnly: ReturnType<typeof vi.fn>;
}
function makeEngine(over: { blocked?: boolean; rejects?: boolean } = {}): FakeEngine {
  let running = false;
  let held = false;
  return {
    play: vi.fn(async () => {
      if (over.rejects) throw new Error("NotAllowedError: play() failed");
      running = true;
    }),
    stop: vi.fn(() => {
      running = false;
      held = false;
    }),
    pause: vi.fn(() => {
      running = false;
      held = true;
    }),
    canReturnToStart: vi.fn(() => running || held),
    isAudioBlocked: vi.fn(() => over.blocked ?? false),
    setBpm: vi.fn(),
    setPattern: vi.fn(),
    setSwing: vi.fn(),
    setTimeSignature: vi.fn(),
    setResolution: vi.fn(),
    setDrumsOnly: vi.fn(),
  };
}
const makeHarness = (over: { blocked?: boolean; rejects?: boolean } = {}) => {
  const engine = makeEngine(over);
  const setIsPlaying = vi.fn();
  const clearPlayhead = vi.fn();
  const showToast = vi.fn();
  const releasePreviewScope = vi.fn();
  const commit = vi.fn();
  const seqState = { current: { isMetronome: false, isCountIn: false, songMode: false, blindTestMode: false } as never };
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(LanguageProvider, null, children);
  const { result } = renderHook(
    () =>
      useTransportControls({
        engineRef: { current: engine as never },
        seqStateRef: seqState,
        isPlaying: false,
        setIsPlaying,
        setIsDrumsOnly: vi.fn(),
        clearPlayhead,
        commit,
        undo: vi.fn(() => null),
        redo: vi.fn(() => null),
        isZh: false,
        showToast,
        releasePreviewScope,
      }),
    { wrapper }
  );
  return { engine, setIsPlaying, clearPlayhead, showToast, releasePreviewScope, commit, seqState, result };
};
beforeEach(() => vi.clearAllMocks());
describe("transport playback truthfulness", () => {
  it("awaits play() before reporting playback as started", async () => {
    const { engine, setIsPlaying, result } = makeHarness();
    await act(async () => {
      await result.current.handleTogglePlay();
    });
    expect(engine.play).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(setIsPlaying).toHaveBeenCalledWith(true));
  });
  it("releases a leftover piano-roll lane scope before the arrangement starts", async () => {
    const { releasePreviewScope, result } = makeHarness();
    expect(releasePreviewScope).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.handleTogglePlay();
    });
    expect(releasePreviewScope).toHaveBeenCalledTimes(1);
  });
  it("stops and reports instead of showing playback when audio is blocked", async () => {
    const { engine, setIsPlaying, clearPlayhead, showToast, result } = makeHarness({ blocked: true });
    await act(async () => {
      await result.current.handleTogglePlay();
    });
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
    expect(setIsPlaying).not.toHaveBeenCalledWith(true);
    expect(engine.stop).toHaveBeenCalled();
    expect(clearPlayhead).toHaveBeenCalled();
    const message = showToast.mock.calls[0][0] as string;
    expect(message.length).toBeGreaterThan(10);
  });
  it("survives a rejected play() without reporting playback", async () => {
    const { setIsPlaying, clearPlayhead, engine, result } = makeHarness({ rejects: true, blocked: true });
    await act(async () => {
      await result.current.handleTogglePlay();
    });
    await waitFor(() => expect(engine.stop).toHaveBeenCalled());
    expect(setIsPlaying).not.toHaveBeenCalledWith(true);
    expect(clearPlayhead).toHaveBeenCalled();
  });
  it("pauses cleanly when toggled off, and holds the playhead", async () => {
    const engine = makeEngine();
    const setIsPlaying = vi.fn();
    const clearPlayhead = vi.fn();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(LanguageProvider, null, children);
    const { result } = renderHook(
      () =>
        useTransportControls({
          engineRef: { current: engine as never },
          seqStateRef: { current: { isMetronome: false, isCountIn: false } as never },
          isPlaying: true,
          setIsPlaying,
          setIsDrumsOnly: vi.fn(),
          clearPlayhead,
          commit: vi.fn(),
          undo: vi.fn(() => null),
          redo: vi.fn(() => null),
          isZh: false,
          showToast: vi.fn(),
        }),
      { wrapper }
    );
    await act(async () => {
      await result.current.handleTogglePlay();
    });
    expect(engine.pause).toHaveBeenCalledTimes(1);
    expect(engine.stop).not.toHaveBeenCalled();
    expect(engine.play).not.toHaveBeenCalled();
    expect(setIsPlaying).toHaveBeenCalledWith(false);
    expect(clearPlayhead).not.toHaveBeenCalled();
  });
  it("says the engine is not ready instead of staying silent", async () => {
    const setIsPlaying = vi.fn();
    const showToast = vi.fn();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(LanguageProvider, null, children);
    const { result } = renderHook(
      () =>
        useTransportControls({
          engineRef: { current: null },
          seqStateRef: { current: { isMetronome: false, isCountIn: false } as never },
          isPlaying: false,
          setIsPlaying,
          setIsDrumsOnly: vi.fn(),
          clearPlayhead: vi.fn(),
          commit: vi.fn(),
          undo: vi.fn(() => null),
          redo: vi.fn(() => null),
          isZh: false,
          showToast,
        }),
      { wrapper }
    );
    await act(async () => {
      await result.current.handleTogglePlay();
    });
    expect(setIsPlaying).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(String(showToast.mock.calls[0][0]).length).toBeGreaterThan(10);
  });
});
describe("transport feedback · a control that does nothing still says something", () => {
  let announced: string[] = [];
  beforeEach(() => {
    announced = [];
    announcer.setListener((message) => announced.push(message));
  });
  afterEach(() => announcer.clearListener());
  it("asks for a second tap on the first tap of tap tempo, and reports the tempo on the second", () => {
    const { result, showToast, commit } = makeHarness();
    act(() => result.current.handleTapTempo());
    expect(commit).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(announced).toHaveLength(1);
    act(() => result.current.handleTapTempo());
    expect(commit).toHaveBeenCalledWith({ type: "SET_BPM", bpm: expect.any(Number) });
    expect(showToast).toHaveBeenCalledTimes(2);
    expect(String(showToast.mock.calls[1][0])).toMatch(/\d/);
    expect(String(showToast.mock.calls[0][0])).not.toBe(String(showToast.mock.calls[1][0]));
    expect(announced).toHaveLength(2);
  });
  it("says there is nothing to undo, and nothing to redo", () => {
    const { result, showToast } = makeHarness();
    act(() => result.current.handleUndo());
    act(() => result.current.handleRedo());
    expect(showToast).toHaveBeenCalledTimes(2);
    expect(String(showToast.mock.calls[0][0])).not.toBe(String(showToast.mock.calls[1][0]));
    expect(announced).toHaveLength(2);
  });
  it("reports the metronome's new state on both edges", () => {
    const { result, showToast, commit, seqState } = makeHarness();
    act(() => result.current.handleToggleMetronome());
    expect(commit).toHaveBeenLastCalledWith({ type: "SET_METRONOME", enabled: true });
    seqState.current = { ...(seqState.current as object), isMetronome: true } as never;
    act(() => result.current.handleToggleMetronome());
    expect(commit).toHaveBeenLastCalledWith({ type: "SET_METRONOME", enabled: false });
    expect(showToast).toHaveBeenCalledTimes(2);
    expect(String(showToast.mock.calls[0][0])).not.toBe(String(showToast.mock.calls[1][0]));
    expect(announced).toHaveLength(2);
  });
  it("reports the count-in's new state on both edges", () => {
    const { result, showToast, commit, seqState } = makeHarness();
    act(() => result.current.handleToggleCountIn());
    expect(commit).toHaveBeenLastCalledWith({ type: "SET_COUNT_IN", enabled: true });
    seqState.current = { ...(seqState.current as object), isCountIn: true } as never;
    act(() => result.current.handleToggleCountIn());
    expect(commit).toHaveBeenLastCalledWith({ type: "SET_COUNT_IN", enabled: false });
    expect(String(showToast.mock.calls[0][0])).not.toBe(String(showToast.mock.calls[1][0]));
    expect(announced).toHaveLength(2);
  });
  it("reports song mode's new state on both edges", () => {
    const { result, showToast, commit, seqState } = makeHarness();
    act(() => result.current.handleToggleSongMode());
    expect(commit).toHaveBeenLastCalledWith({ type: "TOGGLE_SONG_MODE" });
    seqState.current = { ...(seqState.current as object), songMode: true } as never;
    act(() => result.current.handleToggleSongMode());
    expect(showToast).toHaveBeenCalledTimes(2);
    expect(String(showToast.mock.calls[0][0])).not.toBe(String(showToast.mock.calls[1][0]));
    expect(announced).toHaveLength(2);
  });
  it("reports blind compare's new state on both edges", () => {
    const { result, showToast, commit, seqState } = makeHarness();
    act(() => result.current.handleToggleBlindCompare());
    expect(commit).toHaveBeenLastCalledWith({ type: "TOGGLE_BLIND_TEST" });
    seqState.current = { ...(seqState.current as object), blindTestMode: true } as never;
    act(() => result.current.handleToggleBlindCompare());
    expect(showToast).toHaveBeenCalledTimes(2);
    expect(String(showToast.mock.calls[0][0])).not.toBe(String(showToast.mock.calls[1][0]));
    expect(announced).toHaveLength(2);
  });
});
describe("AudioEngine.isAudioBlocked", () => {
  it("reports blocked before audio has ever been initialised", () => {
    const engine = new AudioEngine();
    expect(engine.isAudioBlocked()).toBe(true);
  });
  it("reports not blocked while the context is running", () => {
    const restore = installFakeAudioContext();
    try {
      const engine = new AudioEngine();
      (engine as unknown as { initAudioContext: () => void }).initAudioContext();
      const ctx = (engine as unknown as { ctx: AudioContext }).ctx;
      ctx.resume();
      expect(ctx.state).toBe("running");
      expect(engine.isAudioBlocked()).toBe(false);
    } finally {
      restore();
    }
  });
  it("reports blocked while the context is suspended, which is the silent-switch case", () => {
    const restore = installFakeAudioContext();
    try {
      const engine = new AudioEngine();
      (engine as unknown as { initAudioContext: () => void }).initAudioContext();
      const ctx = (engine as unknown as { ctx: AudioContext }).ctx;
      ctx.suspend();
      expect(ctx.state).toBe("suspended");
      expect(engine.isAudioBlocked()).toBe(true);
    } finally {
      restore();
    }
  });
});
describe("the studio's Stop control", () => {
  it("has nothing to do on a fresh transport, and is live once the transport is running", async () => {
    const { engine, result } = makeHarness();
    expect(result.current.canStop).toBe(false);
    await act(async () => {
      await result.current.handleTogglePlay();
    });
    expect(engine.play).toHaveBeenCalledTimes(1);
    expect(result.current.canStop).toBe(true);
  });
  it("stays live across a pause — the held position is what it returns from — and goes dead after it stops", async () => {
    const engine = makeEngine();
    const setIsPlaying = vi.fn();
    const clearPlayhead = vi.fn();
    const wrapper = ({ children }: { children: React.ReactNode }) =>
      React.createElement(LanguageProvider, null, children);
    const { result } = renderHook(
      () =>
        useTransportControls({
          engineRef: { current: engine as never },
          seqStateRef: { current: { isMetronome: false, isCountIn: false } as never },
          isPlaying: true,
          setIsPlaying,
          setIsDrumsOnly: vi.fn(),
          clearPlayhead,
          commit: vi.fn(),
          undo: vi.fn(() => null),
          redo: vi.fn(() => null),
          isZh: false,
          showToast: vi.fn(),
        }),
      { wrapper }
    );
    await act(async () => {
      await result.current.handleTogglePlay();
    });
    expect(engine.pause).toHaveBeenCalledTimes(1);
    expect(engine.stop).not.toHaveBeenCalled();
    expect(result.current.canStop).toBe(true);
    act(() => {
      result.current.handleStop();
    });
    expect(engine.stop).toHaveBeenCalledTimes(1);
    expect(setIsPlaying).toHaveBeenCalledWith(false);
    expect(clearPlayhead).toHaveBeenCalled();
    expect(result.current.canStop).toBe(false);
  });
});
