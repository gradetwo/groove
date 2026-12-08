import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { LanguageProvider } from "../i18n/LanguageContext";
import { FirstRunPrompt } from "../components/onboarding/FirstRunPrompt";
import { useFirstRunPrompt } from "../features/sequencer/hooks/useFirstRunPrompt";
import { hasStartedPlayback, markPlaybackStarted, resetFirstRunRecord } from "../features/sequencer/firstRun";
const SRC = resolve(__dirname, "..");
const read = (relative: string) => readFileSync(resolve(SRC, relative), "utf8");
beforeEach(() => {
  localStorage.clear();
});
describe("first-run prompt · the strip itself", () => {
  it("⭐ states the one action and offers exactly one control — the transport already has the other", () => {
    const onDismiss = vi.fn();
    render(
      <LanguageProvider>
        <FirstRunPrompt visible onDismiss={onDismiss} />
      </LanguageProvider>
    );
    const prompt = screen.getByTestId("first-run-prompt");
    expect(prompt.textContent?.length).toBeGreaterThan(10);
    expect(screen.queryByTestId("first-run-prompt-play"), "no second play control").toBeNull();
    fireEvent.click(screen.getByTestId("first-run-prompt-dismiss"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
  it("hides by returning null rather than by being unmounted from the call site", () => {
    const mounts = vi.fn();
    const Below: React.FC = () => {
      React.useEffect(() => {
        mounts();
      }, []);
      return <div data-testid="below" />;
    };
    const Host: React.FC<{ visible: boolean }> = ({ visible }) => (
      <LanguageProvider>
        <div>
          <FirstRunPrompt visible={visible} onDismiss={() => {}} />
          <Below />
        </div>
      </LanguageProvider>
    );
    const { rerender } = render(<Host visible />);
    expect(mounts).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("first-run-prompt")).toBeTruthy();
    rerender(<Host visible={false} />);
    expect(screen.queryByTestId("first-run-prompt")).toBeNull();
    expect(mounts).toHaveBeenCalledTimes(1);
  });
});
describe("first-run prompt · when it is allowed to appear", () => {
  it("shows on a fresh visit and retires itself when its own button is used", () => {
    const { result } = renderHook(() => useFirstRunPrompt({ isPlaying: false }));
    expect(result.current.visible).toBe(true);
    expect(hasStartedPlayback()).toBe(false);
    act(() => result.current.started());
    expect(result.current.visible).toBe(false);
    expect(hasStartedPlayback()).toBe(true);
  });
  it("retires when playback starts by another route", () => {
    const { result, rerender } = renderHook(
      ({ isPlaying }: { isPlaying: boolean }) => useFirstRunPrompt({ isPlaying }),
      { initialProps: { isPlaying: false } }
    );
    expect(result.current.visible).toBe(true);
    rerender({ isPlaying: true });
    expect(result.current.visible).toBe(false);
    expect(hasStartedPlayback()).toBe(true);
  });
  it("retires when dismissed, rather than asking again", () => {
    const { result } = renderHook(() => useFirstRunPrompt({ isPlaying: false }));
    act(() => result.current.dismiss());
    expect(result.current.visible).toBe(false);
    expect(hasStartedPlayback()).toBe(true);
  });
  it("starts hidden once the visit has been recorded", () => {
    markPlaybackStarted();
    const { result } = renderHook(() => useFirstRunPrompt({ isPlaying: false }));
    expect(result.current.visible).toBe(false);
  });
});
describe("first-run record", () => {
  it("round-trips, and can be reset for another first run", () => {
    expect(hasStartedPlayback()).toBe(false);
    markPlaybackStarted();
    expect(hasStartedPlayback()).toBe(true);
    resetFirstRunRecord();
    expect(hasStartedPlayback()).toBe(false);
  });
  it("survives storage that refuses to be read or written", () => {
    const getSpy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage disabled");
    });
    const setSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage disabled");
    });
    try {
      expect(hasStartedPlayback()).toBe(false);
      expect(() => markPlaybackStarted()).not.toThrow();
      expect(() => resetFirstRunRecord()).not.toThrow();
    } finally {
      getSpy.mockRestore();
      setSpy.mockRestore();
    }
  });
});
describe("first-run prompt · its label is not the transport's", () => {
  it("does not reuse the transport's play wording", () => {
    const studio = read("i18n/locales/studio.ts");
    const hint = studio.match(/first_run_prompt_play:\s*\{\s*en:\s*"([^"]+)",\s*zh:\s*"([^"]+)"\s*\}/);
    const transport = studio.match(/\btoolbar_play:\s*\{\s*en:\s*"([^"]+)",\s*zh:\s*"([^"]+)"\s*\}/);
    expect(hint, "the hint's action label is missing").toBeTruthy();
    expect(transport, "the transport's play label is missing").toBeTruthy();
    expect(hint![1]).not.toBe(transport![1]);
    expect(hint![2]).not.toBe(transport![2]);
  });
});
describe("first-run prompt · wiring", () => {
  it("is rendered by the studio on the transport's own play, with a `visible` prop", () => {
    const view = read("components/arrangement/ArrangementViewV2.tsx");
    expect(view).toContain("useFirstRunPrompt({ isPlaying: playing })");
    expect(view).toContain("visible={firstRunPrompt.visible}");
    expect(view).not.toMatch(/\{firstRunPrompt\.visible && \(/);
    expect(view, "no duplicate play wiring").not.toContain("void togglePlay()");
    expect(view, "the hint is told when to show and how to dismiss").toMatch(/<FirstRunPrompt visible=\{firstRunPrompt\.visible\} onDismiss=\{firstRunPrompt\.dismiss\} \/>/);
  });
});
