import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { NewProjectView } from "../views/NewProjectView";
import { LanguageProvider } from "../i18n/LanguageContext";
import { AudioEngine } from "../audio/AudioEngine";
import { createArrangementPlayer } from "../audio/playerFromEngine";
import { getActiveAudioEngine, setActiveAudioEngine } from "../audio/activeEngine";
import { loopStepsFor } from "../features/arrangement/loopSteps";
import { stepsPerBarFor } from "../data/noteEvents";
import { createArrangementFromTemplate } from "../data/arrangementEdits";
import type { ArrangementV2 } from "../types/arrangementV2";
import { FakeAudioContext, installFakeAudioContext } from "./helpers/fakeAudio";
const noCapture = () => new Promise<never>(() => undefined);
const renderView = (props: Partial<React.ComponentProps<typeof ArrangementViewV2>> = {}) => {
  localStorage.setItem("groove_language", "en");
  return render(
    <LanguageProvider>
      <ArrangementViewV2 songId="s" capture={noCapture} {...props} />
    </LanguageProvider>
  );
};
const chooseThrough = () => fireEvent.click(screen.getByRole("button", { name: "Create" }));
describe("the brace's unit against the transport's", () => {
  it("converts bars into the compile's steps, and a 3/4 bar is twelve of them rather than sixteen", () => {
    expect(stepsPerBarFor("4/4")).toBe(16);
    expect(loopStepsFor([1, 3], stepsPerBarFor("4/4"), 128)).toEqual([16, 48]);
    expect(stepsPerBarFor("3/4")).toBe(12);
    expect(loopStepsFor([1, 3], stepsPerBarFor("3/4"), 96)).toEqual([12, 36]);
    expect(loopStepsFor(undefined, 16, 128)).toBeNull();
  });
  it("refuses a brace the pattern does not reach, rather than handing over a window that fires nothing", () => {
    expect(loopStepsFor([0, 8], 16, 16)).toEqual([0, 16]);
    expect(loopStepsFor([4, 8], 16, 16)).toBeNull();
    expect(loopStepsFor([2, 4], 16, 16)).toBeNull();
    expect(loopStepsFor([0, 4], 16, 16)).toEqual([0, 16]);
    expect(loopStepsFor([1, 4], 16, 32)).toEqual([16, 32]);
  });
});
describe("the brace reaching the transport", () => {
  it("hands it over when the brace moves, and clears it when the brace is switched off", () => {
    const sink = vi.fn();
    renderView({ setTransportLoopRange: sink });
    chooseThrough();
    expect(sink).toHaveBeenLastCalledWith(null);
    fireEvent.click(screen.getByTestId("arrangement-loop"));
    expect(sink).toHaveBeenLastCalledWith([0, 64]);
    fireEvent.keyDown(screen.getByTestId("loop-brace-move"), { key: "ArrowRight" });
    expect(sink).toHaveBeenLastCalledWith([16, 80]);
    fireEvent.click(screen.getByTestId("arrangement-loop"));
    expect(sink).toHaveBeenLastCalledWith(null);
  });
});
describe("the transport wrapping inside the brace, on a real engine", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore?.();
    restore = null;
    vi.restoreAllMocks();
  });
  function advance(engine: AudioEngine, ctx: FakeAudioContext, seconds: number, tickSeconds = 0.025) {
    const ticks = Math.max(1, Math.round(seconds / tickSeconds));
    const scheduler = engine as unknown as { schedulerLoop: () => void };
    const seen: number[] = [];
    for (let i = 0; i < ticks; i++) {
      ctx.currentTime += tickSeconds;
      scheduler.schedulerLoop();
      seen.push(engine.getCurrentStep());
    }
    return seen;
  }
  const wrapsIn = (seen: number[]) => seen.reduce((count, step, index) => (index > 0 && step < seen[index - 1]! ? count + 1 : count), 0);
  it("keeps the playhead in the brace, and leaving the brace off is what lets it out", async () => {
    const engine = new AudioEngine();
    engine.setBpm(120);
    const player = createArrangementPlayer({ engine, loadCatalogue: async () => ({ assets: [] }) });
    renderView({ player, setTransportLoopRange: (range) => engine.setLoopRange(range) });
    chooseThrough();
    fireEvent.click(screen.getByTestId("arrangement-loop"));
    fireEvent.keyDown(screen.getByTestId("loop-brace-move"), { key: "ArrowRight" });
    expect(engine.getLoopRange()).toEqual([16, 80]);
    await act(async () => {
      fireEvent.click(screen.getByTestId("arrangement-play"));
    });
    expect(engine.getIsPlaying()).toBe(true);
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    let inside: number[] = [];
    act(() => {
      inside = advance(engine, ctx, 20);
    });
    const insideDistinct = [...new Set(inside)].sort((a, b) => a - b);
    const insideWraps = wrapsIn(inside);
    const insideOut = inside.filter((step) => step < 16 || step >= 80);
    fireEvent.click(screen.getByTestId("arrangement-loop"));
    expect(engine.getLoopRange()).toBeNull();
    let outside: number[] = [];
    act(() => {
      outside = advance(engine, ctx, 5);
    });
    const outsideMax = Math.max(...outside);
    // eslint-disable-next-line no-console -- the readings are the evidence this criterion exists to produce
    console.log(
      "LOOP_WRAP_READINGS",
      JSON.stringify({
        loopRange: [16, 80],
        inside: { distinct: insideDistinct, outOfWindow: insideOut.length, wraps: insideWraps },
        cleared: { max: outsideMax, distinct: [...new Set(outside)].sort((a, b) => a - b).slice(0, 8) },
      })
    );
    expect(insideOut).toHaveLength(0);
    expect(insideDistinct[0]).toBeGreaterThanOrEqual(16);
    expect(insideDistinct[insideDistinct.length - 1]).toBeLessThan(80);
    expect(insideWraps).toBeGreaterThanOrEqual(2);
    expect(outsideMax).toBeGreaterThanOrEqual(80);
    engine.destroy();
  });
  it("does not silence a playing arrangement when the brace sits past the pattern's own end", async () => {
    const engine = new AudioEngine();
    engine.setBpm(120);
    const player = createArrangementPlayer({ engine, loadCatalogue: async () => ({ assets: [] }) });
    const stated = createArrangementFromTemplate("s", undefined, "synth");
    const unstated: ArrangementV2 = { ...stated };
    delete unstated.bars;
    renderView({ player, initialArrangement: unstated, setTransportLoopRange: (range) => engine.setLoopRange(range) });
    fireEvent.click(screen.getByTestId("arrangement-loop"));
    fireEvent.keyDown(screen.getByTestId("loop-brace-move"), { key: "ArrowRight", shiftKey: true });
    expect(screen.getByTestId("loop-brace").dataset.loopStart).toBe("4");
    expect(screen.getByTestId("loop-brace").dataset.loopEnd).toBe("8");
    expect(engine.getLoopRange()).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByTestId("arrangement-play"));
    });
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    let seen: number[] = [];
    act(() => {
      seen = advance(engine, ctx, 6);
    });
    const seenMax = Math.max(...seen);
    const seenDistinct = [...new Set(seen)].sort((a, b) => a - b);
    // eslint-disable-next-line no-console -- the readings are the evidence this criterion exists to produce
    console.log("LOOP_CLAMP_READINGS", JSON.stringify({ braceBars: [4, 8], patternSteps: 16, loopRange: engine.getLoopRange(), seenMax, seenDistinct }));
    expect(seenMax).toBeLessThan(16);
    expect(seenMax).toBeGreaterThan(0);
    expect(wrapsIn(seen)).toBeGreaterThanOrEqual(2);
    engine.destroy();
  });
});
describe("the /new route, where the engine actually is", () => {
  beforeEach(() => {
    setActiveAudioEngine(null);
  });
  afterEach(() => {
    setActiveAudioEngine(null);
  });
  it("hands the brace to its own engine, and clears it when the brace is switched off", async () => {
    const restore = installFakeAudioContext();
    try {
      render(
        <LanguageProvider>
          <NewProjectView capture={noCapture} />
        </LanguageProvider>
      );
      fireEvent.click(await screen.findByRole("button", { name: "Create" }));
      const engine = getActiveAudioEngine();
      expect(engine).not.toBeNull();
      expect(engine!.getLoopRange()).toBeNull();
      fireEvent.click(screen.getByTestId("arrangement-loop"));
      expect(engine!.getLoopRange()).toEqual([0, 64]);
      fireEvent.click(screen.getByTestId("arrangement-loop"));
      expect(engine!.getLoopRange()).toBeNull();
    } finally {
      restore();
    }
  });
});
