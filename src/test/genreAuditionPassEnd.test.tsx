import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useGenreAudition } from "../hooks/useGenreAudition";
import { GENRES_MAP } from "../data/genres";
const { engineMock, AudioEngineCtor, stepHandler } = vi.hoisted(() => {
  const stepHandler: { current: ((info: { step: number; time: number }) => void) | null } = { current: null };
  const engineMock = {
    setOnStep: vi.fn((cb: (info: { step: number; time: number }) => void) => {
      stepHandler.current = cb;
    }),
    setMetronome: vi.fn(),
    getMetronome: vi.fn(() => false),
    setPattern: vi.fn(),
    setBpm: vi.fn(),
    stop: vi.fn(),
    play: vi.fn().mockResolvedValue(undefined),
    scrubTo: vi.fn(),
    getIsPlaying: vi.fn(() => true),
    setMasterVolume: vi.fn(),
  };
  return { engineMock, AudioEngineCtor: vi.fn(() => engineMock), stepHandler };
});
vi.mock("../audio/AudioEngine", () => ({ AudioEngine: AudioEngineCtor }));
vi.mock("../audio/VinylScrub", () => ({
  createVinylScrub: () => ({ applyBpm: vi.fn(), dispose: vi.fn(), scrubTo: vi.fn() }),
}));
const genre = (id: string) => GENRES_MAP[id] ?? Object.values(GENRES_MAP)[0];
async function patternSteps(id: string): Promise<number> {
  const { patternFromGenre } = await import("../data/genreMix");
  const pattern = patternFromGenre(genre(id));
  return pattern.totalSteps || Math.max(...pattern.tracks.map((track) => track.steps.length));
}
describe("genre audition · a pass ends once, at the end of the pattern", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stepHandler.current = null;
  });
  it("does not call a pattern swap a pass end", async () => {
    const onPatternEnd = vi.fn();
    const { result } = renderHook(() => useGenreAudition({ onPatternEnd }));
    await act(async () => {
      await result.current.toggleAudition(genre("chicago-house"));
    });
    expect(stepHandler.current, "the engine's step callback is wired").toBeTypeOf("function");
    await act(async () => stepHandler.current?.({ step: 12, time: 0 }));
    expect(onPatternEnd).not.toHaveBeenCalled();
    await act(async () => stepHandler.current?.({ step: 0, time: 0 }));
    expect(onPatternEnd).not.toHaveBeenCalled();
    await act(async () => {
      await result.current.toggleAudition(genre("chicago-house"));
      await result.current.toggleAudition(genre("chicago-house"));
    });
    await act(async () => stepHandler.current?.({ step: 0, time: 0 }));
    expect(onPatternEnd).not.toHaveBeenCalled();
  });
  it("fires once when the pattern really wraps", async () => {
    const onPatternEnd = vi.fn();
    const { result } = renderHook(() => useGenreAudition({ onPatternEnd }));
    await act(async () => {
      await result.current.toggleAudition(genre("chicago-house"));
    });
    const total = await patternSteps("chicago-house");
    await act(async () => stepHandler.current?.({ step: total - 2, time: 0 }));
    await act(async () => stepHandler.current?.({ step: total - 1, time: 0 }));
    expect(onPatternEnd).not.toHaveBeenCalled();
    await act(async () => stepHandler.current?.({ step: 0, time: 0 }));
    expect(onPatternEnd).toHaveBeenCalledTimes(1);
    expect(onPatternEnd).toHaveBeenCalledWith("chicago-house");
    await act(async () => stepHandler.current?.({ step: 5, time: 0 }));
    expect(onPatternEnd).toHaveBeenCalledTimes(1);
    act(() => stepHandler.current?.({ step: total - 1, time: 0 }));
    await act(async () => stepHandler.current?.({ step: 0, time: 0 }));
    expect(onPatternEnd).toHaveBeenCalledTimes(2);
  });
  it("does not advance while a mode-agnostic surface plays a second genre", async () => {
    const onPatternEnd = vi.fn();
    const { result } = renderHook(() => useGenreAudition({ onPatternEnd }));
    await act(async () => {
      await result.current.toggleAudition(genre("chicago-house"));
    });
    const first = await patternSteps("chicago-house");
    act(() => stepHandler.current?.({ step: first - 1, time: 0 }));
    await act(async () => stepHandler.current?.({ step: 0, time: 0 }));
    expect(onPatternEnd).toHaveBeenCalledTimes(1);
    await act(async () => {
      await result.current.toggleAudition(genre("deep-house"));
    });
    await act(async () => stepHandler.current?.({ step: 0, time: 0 }));
    expect(onPatternEnd, "the swap after an advance is not a second advance").toHaveBeenCalledTimes(1);
  });
});
describe("genre audition · a track is a song, not one pass of the loop", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stepHandler.current = null;
  });
  it("hands the engine the arrangement, many times the loop's length", async () => {
    const { result } = renderHook(() => useGenreAudition({ arrangement: "club" }));
    await act(async () => {
      await result.current.toggleAudition(genre("chicago-house"));
    });
    const played = engineMock.setPattern.mock.calls.at(-1)![0] as { totalSteps?: number; tracks: { steps: unknown[] }[]; };
    const loopSteps = await patternSteps("chicago-house");
    const songSteps = played.totalSteps || Math.max(0, ...played.tracks.map((t) => t.steps.length));
    expect(songSteps).toBeGreaterThan(loopSteps * 4);
  });
  it("ends the track at the end of the song, not at the end of every pass", async () => {
    const onPatternEnd = vi.fn();
    const { result } = renderHook(() => useGenreAudition({ arrangement: "club", onPatternEnd }));
    await act(async () => {
      await result.current.toggleAudition(genre("chicago-house"));
    });
    const played = engineMock.setPattern.mock.calls.at(-1)![0] as { totalSteps?: number };
    const songSteps = played.totalSteps!;
    await act(async () => stepHandler.current?.({ step: (await patternSteps("chicago-house")) - 1, time: 0 }));
    await act(async () => stepHandler.current?.({ step: 0, time: 0 }));
    expect(onPatternEnd, "a loop pass is not a track").not.toHaveBeenCalled();
    await act(async () => stepHandler.current?.({ step: songSteps - 1, time: 0 }));
    await act(async () => stepHandler.current?.({ step: 0, time: 0 }));
    expect(onPatternEnd).toHaveBeenCalledTimes(1);
  });
});
