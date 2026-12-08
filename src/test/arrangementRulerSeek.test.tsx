import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { LanguageProvider } from "../i18n/LanguageContext";
import { AudioEngine } from "../audio/AudioEngine";
import { createArrangementPlayer } from "../audio/playerFromEngine";
import { createArrangementFromTemplate } from "../data/arrangementEdits";
import { DEFAULT_SAMPLER_ASSET } from "../data/defaultContent";
import { stepsPerBarFor } from "../data/noteEvents";
import type { ArrangementV2 } from "../types/arrangementV2";
import { FakeAudioContext, installFakeAudioContext } from "./helpers/fakeAudio";
const { samplerPlayMock, samplerStopMock } = vi.hoisted(() => ({
  samplerPlayMock: vi.fn(async () => undefined),
  samplerStopMock: vi.fn(() => 0),
}));
vi.mock("../audio/samplerLanePlayback", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../audio/samplerLanePlayback")>();
  return {
    ...actual,
    createSamplerLanePlayback: vi.fn(() => ({ play: samplerPlayMock, stop: samplerStopMock })),
  };
});
const noCapture = () => new Promise<never>(() => undefined);
const renderView = (props: Partial<React.ComponentProps<typeof ArrangementViewV2>> = {}) => {
  localStorage.setItem("groove_language", "en");
  return render(
    <LanguageProvider>
      <ArrangementViewV2 songId="s" capture={noCapture} {...props} />
    </LanguageProvider>
  );
};
const eightBars = (templateId?: string): ArrangementV2 => {
  const base = createArrangementFromTemplate("s", templateId, "synth");
  return { ...base, bars: 8 };
};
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
describe("⭐ the engine's own seek, which the ruler had no way to reach", () => {
  const patternOf = (steps: number) => ({ genre_id: "probe", bpm: 120, scale: "chromatic", totalSteps: steps, tracks: [{ track_id: "lead", name: "Lead", steps: new Array(steps).fill(0) }] });
  it("lands inside the pattern, and leaves a position the Stop control can return from", () => {
    const engine = new AudioEngine();
    engine.setPattern(patternOf(128) as never);
    expect(stepsPerBarFor("4/4")).toBe(16);
    expect(engine.seek(6 * stepsPerBarFor("4/4"))).toBe(96);
    expect(engine.getCurrentStep()).toBe(96);
    expect(engine.canReturnToStart(), "a seek left no position for play() to resume from").toBe(true);
    expect(engine.seek(99999)).toBe(127);
    expect(engine.seek(-5)).toBe(0);
    expect(engine.getCurrentStep()).toBe(0);
    engine.setPattern(patternOf(96) as never);
    expect(stepsPerBarFor("3/4")).toBe(12);
    expect(engine.seek(6 * stepsPerBarFor("3/4"))).toBe(72);
    engine.destroy();
  });
});
describe("⭐ clicking the ruler moves the transport, on a real engine", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    restore = installFakeAudioContext();
    samplerPlayMock.mockClear();
    samplerStopMock.mockClear();
  });
  afterEach(() => {
    restore?.();
    restore = null;
    vi.restoreAllMocks();
  });
  it("starts the next pass at the bar that was clicked, not at bar one", async () => {
    const engine = new AudioEngine();
    engine.setBpm(120);
    const player = createArrangementPlayer({ engine, loadCatalogue: async () => ({ assets: [] }) });
    const seekTransport = vi.fn((step: number) => engine.seek(step));
    renderView({ player, seekTransport, initialArrangement: eightBars() });
    fireEvent.click(screen.getByTestId("ruler-bar-6"));
    expect(seekTransport).toHaveBeenCalledWith(96);
    expect(engine.getCurrentStep()).toBe(96);
    expect(screen.getByTestId("arrangement-play-start").style.left).toBe(`${6 * 64 - 4}px`);
    await act(async () => {
      fireEvent.click(screen.getByTestId("arrangement-play"));
    });
    expect(engine.getIsPlaying()).toBe(true);
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    let seen: number[] = [];
    act(() => {
      seen = advance(engine, ctx, 3);
    });
    const distinct = [...new Set(seen)].sort((a, b) => a - b);
    // eslint-disable-next-line no-console -- the readings are the evidence this criterion exists to produce
    console.log("RULER_SEEK_READINGS", JSON.stringify({ seeked: 96, distinctFirst: distinct.slice(0, 6), min: distinct[0], max: distinct.at(-1) }));
    expect(distinct[0], "the transport did not start at the bar that was clicked").toBeGreaterThanOrEqual(96);
    expect(Math.max(...seen)).toBeLessThan(128);
    expect(seen.every((step) => step >= 96)).toBe(true);
    engine.destroy();
  });
  it("⭐ tells the recorded lanes as well, because the engine reaching bar 7 while they play bar 1 is a silent defect", async () => {
    const engine = new AudioEngine();
    engine.setBpm(120);
    const player = createArrangementPlayer({
      engine,
      loadCatalogue: async () => ({
        assets: [
          {
            assetId: DEFAULT_SAMPLER_ASSET,
            name: "Default sampler",
            kind: "one-shot" as const,
            seconds: 1,
            url: "https://example.test/kit.wav",
          },
        ],
      }),
    });
    const seekTransport = vi.fn((step: number) => engine.seek(step));
    const stop = vi.spyOn(engine, "stop");
    renderView({ player, seekTransport, initialArrangement: eightBars("samplers") });
    fireEvent.click(screen.getByTestId("ruler-bar-6"));
    expect(engine.getCurrentStep()).toBe(96);
    await act(async () => {
      fireEvent.click(screen.getByTestId("arrangement-play"));
    });
    expect(stop, "the play that followed the seek stopped the engine, which is the position being erased").not.toHaveBeenCalled();
    expect(samplerPlayMock, "the recorded lanes were never planned").toHaveBeenCalled();
    const [, samplerOptions] = samplerPlayMock.mock.calls.at(-1) as unknown as [number, { fromStep?: number }];
    // eslint-disable-next-line no-console -- the readings are the evidence this criterion exists to produce
    console.log("RULER_SEEK_SAMPLER_READINGS", JSON.stringify({ engineStep: engine.getCurrentStep(), samplerOptions }));
    expect(samplerOptions.fromStep, "the recordings were planned from the top of the piece").toBe(96);
    engine.destroy();
  });
  it("draws the play-start where the transport actually landed when the ruler asked for a bar the pattern does not have", () => {
    const engine = new AudioEngine();
    engine.setBpm(120);
    const seekTransport = vi.fn((step: number) => engine.seek(step));
    const stated = createArrangementFromTemplate("s", "drums-bass", "synth");
    const unstated: ArrangementV2 = { ...stated };
    delete unstated.bars;
    renderView({ seekTransport, initialArrangement: unstated });
    fireEvent.click(screen.getByTestId("ruler-bar-6"));
    const landed = engine.getCurrentStep();
    // eslint-disable-next-line no-console -- the reading is the evidence this criterion exists to produce
    console.log("RULER_SEEK_CLAMP_READING", JSON.stringify({ requested: 96, oneBarPatternSteps: 16, landed }));
    expect(landed).toBe(15);
    expect(screen.getByTestId("arrangement-play-start").style.left).toBe(`${0 * 64 - 4}px`);
    engine.destroy();
  });
  it("⭐ a template project seeks to the bar it names, because its ruler and its transport are one length", () => {
    const engine = new AudioEngine();
    engine.setBpm(120);
    const seekTransport = vi.fn((step: number) => engine.seek(step));
    renderView({ seekTransport, initialArrangement: createArrangementFromTemplate("s", "drums-bass", "synth") });
    expect(screen.getByTestId("ruler-bar-6").getAttribute("aria-label")).toBe("Go to bar 7");
    fireEvent.click(screen.getByTestId("ruler-bar-6"));
    // eslint-disable-next-line no-console -- the reading is the evidence this criterion exists to produce
    console.log("RULER_SEEK_TEMPLATE_READING", JSON.stringify({ requested: 96, landed: engine.getCurrentStep() }));
    expect(engine.getCurrentStep(), "a template project's ruler still names bars the transport does not have").toBe(96);
    expect(screen.getByTestId("arrangement-play-start").style.left).toBe(`${6 * 64 - 4}px`);
    engine.destroy();
  });
});
