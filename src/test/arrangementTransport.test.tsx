import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { LanguageProvider } from "../i18n/LanguageContext";
import { createArrangementPlayer } from "../audio/playerFromEngine";
import { AudioEngine } from "../audio/AudioEngine";
import { ecosystemBus } from "../audio/ecosystemBus";
import { FakeAudioContext, installFakeAudioContext } from "./helpers/fakeAudio";
import type { ArrangementPlayer, ArrangementTransport, ArrangementTransportState } from "../audio/playArrangementV2";
const noCapture = () => new Promise<never>(() => undefined);
const NOTES = {};
function makeTransport() {
  let state: ArrangementTransportState = { step: 0, playing: false };
  const listeners = new Set<(next: ArrangementTransportState) => void>();
  const transport: ArrangementTransport = {
    read: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return {
    transport,
    emit: (next: ArrangementTransportState) => {
      state = next;
      for (const listener of listeners) listener(next);
    },
    listeners: () => listeners.size,
  };
}
function renderTransportView(player: Omit<ArrangementPlayer, "pause"> & { pause?: ArrangementPlayer["pause"] }) {
  localStorage.setItem("groove_language", "en");
  const withPause: ArrangementPlayer = { pause: vi.fn(() => 0), ...player };
  const rendered = render(
    <LanguageProvider>
      <ArrangementViewV2 songId="s" capture={noCapture} player={withPause} />
    </LanguageProvider>
  );
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  return rendered;
}
describe("the transport's state, on the buttons that own it", () => {
  it("starts stopped, with Stop disabled rather than a second live button that would do nothing", () => {
    const { transport } = makeTransport();
    renderTransportView({ play: vi.fn(async () => ({ planned: 1 })), stop: vi.fn(() => 0), transport });
    const play = screen.getByTestId("arrangement-play") as HTMLButtonElement;
    expect(play.getAttribute("aria-pressed")).toBe("false");
    expect(play.textContent).toBe("Play");
    expect(play.disabled).toBe(false);
    expect((screen.getByTestId("arrangement-stop") as HTMLButtonElement).disabled).toBe(true);
  });
  it("says it is playing — pressed, renamed, filled with the accent — and hands Stop the live state", () => {
    const { transport, emit } = makeTransport();
    renderTransportView({ play: vi.fn(async () => ({ planned: 1 })), stop: vi.fn(() => 0), transport });
    const play = screen.getByTestId("arrangement-play") as HTMLButtonElement;
    const stop = screen.getByTestId("arrangement-stop") as HTMLButtonElement;
    const before = play.className;
    act(() => emit({ step: 0, playing: true }));
    expect(play.getAttribute("aria-pressed")).toBe("true");
    expect(play.textContent).toBe("Pause");
    expect(play.getAttribute("aria-label")).toBe("Pause");
    expect(play.className).not.toBe(before);
    expect(play.className).toContain("rgb(var(--d-accent))");
    expect(play.className).toContain("rgb(var(--d-on-accent))");
    expect(stop.disabled).toBe(false);
    act(() => emit({ step: 0, playing: false }));
    expect(play.getAttribute("aria-pressed")).toBe("false");
    expect(play.textContent).toBe("Play");
    expect(play.className).toBe(before);
    expect(stop.disabled).toBe(true);
  });
  it("moves the playhead and the timecode from the transport's own steps, and gives the beat a real number", () => {
    const { transport, emit } = makeTransport();
    renderTransportView({ play: vi.fn(async () => ({ planned: 1 })), stop: vi.fn(() => 0), transport });
    const playhead = screen.getByTestId("arrangement-playhead");
    const position = screen.getByTestId("arrangement-position");
    expect(position.textContent).toBe("1.1");
    act(() => emit({ step: 36, playing: true }));
    expect(position.textContent).toBe("3.2");
    expect(playhead.style.left).toBe(`${(36 / 16) * 64}px`);
    expect(position.getAttribute("title")).toBe("Bar 3.2");
    act(() => emit({ step: 37, playing: true }));
    expect(playhead.style.left).toBe(`${(37 / 16) * 64}px`);
  });
  it("keeps the picture where the transport left it when something else re-renders, instead of rewinding to bar one", () => {
    const { transport, emit } = makeTransport();
    renderTransportView({ play: vi.fn(async () => ({ planned: 1 })), stop: vi.fn(() => 0), transport });
    act(() => emit({ step: 48, playing: true }));
    const playhead = screen.getByTestId("arrangement-playhead");
    expect(playhead.style.left).toBe(`${(48 / 16) * 64}px`);
    fireEvent.click(screen.getByTestId("arrangement-zoom-in"));
    const zoomed = expect(screen.getByTestId("arrangement-playhead").style.left);
    zoomed.toBe(`${3 * 96}px`);
  });
  it("toggles: a press while the transport is running pauses it rather than compiling the arrangement again", () => {
    const { transport, emit } = makeTransport();
    const play = vi.fn(async () => ({ planned: 1 }));
    const stop = vi.fn(() => 0);
    const pause = vi.fn(() => 0);
    renderTransportView({ play, stop, transport, pause });
    act(() => emit({ step: 8, playing: true }));
    fireEvent.click(screen.getByTestId("arrangement-play"));
    expect(play).toHaveBeenCalledTimes(0);
    expect(pause).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(0);
    act(() => emit({ step: 8, playing: true }));
    fireEvent.click(screen.getByTestId("arrangement-stop"));
    expect(stop).toHaveBeenCalledTimes(1);
    expect(pause).toHaveBeenCalledTimes(1);
  });
  it("stops writing to the playhead once the view is gone", () => {
    const { transport, emit, listeners } = makeTransport();
    const rendered = renderTransportView({ play: vi.fn(async () => ({ planned: 1 })), stop: vi.fn(() => 0), transport });
    expect(listeners()).toBe(1);
    rendered.unmount();
    expect(listeners()).toBe(0);
    expect(() => emit({ step: 4, playing: true })).not.toThrow();
  });
});
describe("the Pause button pauses — it does not stop and rewind to the top", () => {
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
    for (let i = 0; i < ticks; i++) {
      ctx.currentTime += tickSeconds;
      scheduler.schedulerLoop();
    }
  }
  it("holds the step, the playhead and the timecode, and continues from there on the next Play", async () => {
    const engine = new AudioEngine();
    engine.setBpm(120);
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    const timeline: Array<{ type: string; step?: number }> = [];
    const unsubscribeTimeline = ecosystemBus.subscribe((message) =>
      timeline.push({ type: message.type, ...(message.type === "CLOCK_SYNC" ? { step: message.currentStep } : {}) })
    );
    const player = createArrangementPlayer({ engine, loadCatalogue: async () => ({ assets: [] }) });
    renderTransportView(player);
    const button = () => screen.getByTestId("arrangement-play") as HTMLButtonElement;
    const readStep = () => engine.getCurrentStep();
    const readPlayhead = () => (screen.getByTestId("arrangement-playhead") as HTMLElement).style.left;
    const readPosition = () => screen.getByTestId("arrangement-position").textContent;
    const leftForStep = (step: number) => `${(step / 16) * 64}px`;
    const followTransport = async () => {
      await act(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
      });
    };
    await act(async () => {
      fireEvent.click(button());
    });
    expect(engine.getIsPlaying()).toBe(true);
    expect(button().textContent).toBe("Pause");
    act(() => advance(engine, ctx, 1.0));
    await followTransport();
    const playedStep = readStep();
    type Reading = { step: number; playhead: string; position: string | null; stopDisabled: boolean };
    const readStop = () => (screen.getByTestId("arrangement-stop") as HTMLButtonElement).disabled;
    const snapshot = (): Reading => ({ step: readStep(), playhead: readPlayhead(), position: readPosition(), stopDisabled: readStop() });
    const readings: Record<string, Reading> = { "after Play + 1.0s": { step: playedStep, playhead: readPlayhead(), position: readPosition(), stopDisabled: readStop() } };
    expect(playedStep).toBeGreaterThan(0);
    expect(readings["after Play + 1.0s"]!.playhead).not.toBe("0px");
    expect(readings["after Play + 1.0s"]!.position).not.toBe("1.1");
    await act(async () => {
      fireEvent.click(button());
    });
    readings["after Pause"] = snapshot();
    expect(engine.getIsPlaying()).toBe(false);
    expect(button().textContent).toBe("Play");
    await act(async () => {
      fireEvent.click(button());
    });
    readings["after Play again"] = snapshot();
    act(() => advance(engine, ctx, 0.5));
    await followTransport();
    readings["after Play again + 0.5s"] = snapshot();
    await act(async () => {
      fireEvent.click(button());
    });
    readings["after second Pause"] = snapshot();
    await act(async () => {
      fireEvent.click(screen.getByTestId("arrangement-stop"));
    });
    readings["after Stop"] = snapshot();
    unsubscribeTimeline();
    // eslint-disable-next-line no-console -- the readings are the evidence this criterion exists to produce
    console.log("PAUSE_RESUME_READINGS", JSON.stringify({ readings, timeline }));
    const held = readings["after Pause"]!;
    expect(held.step).toBe(playedStep);
    expect(held.playhead).toBe(leftForStep(playedStep));
    expect(held.position).not.toBe("1.1");
    expect(readings["after Play + 1.0s"]!.stopDisabled).toBe(false);
    expect(held.stopDisabled).toBe(false);
    const resumed = readings["after Play again"]!;
    const moved = readings["after Play again + 0.5s"]!;
    expect(resumed.step).toBeGreaterThanOrEqual(playedStep);
    expect(resumed.playhead).not.toBe("0px");
    expect(resumed.position).not.toBe("1.1");
    expect(moved.step).toBeGreaterThan(playedStep);
    expect(Number.parseFloat(moved.playhead)).toBeGreaterThan(Number.parseFloat(held.playhead));
    expect(moved.position).not.toBe("1.1");
    const repaused = readings["after second Pause"]!;
    expect(repaused.step).toBe(moved.step);
    expect(repaused.playhead).not.toBe("0px");
    expect(readings["after Stop"]).toEqual({ step: 0, playhead: "0px", position: "1.1", stopDisabled: true });
  });
});
