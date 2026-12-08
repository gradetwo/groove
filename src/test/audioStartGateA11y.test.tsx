import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { LanguageProvider } from "../i18n/LanguageContext";
import { AudioStartGate } from "../components/AudioStartGate";
const HAN = /\p{Script=Han}/u;
function renderGate(language: "en" | "zh", onStart = vi.fn().mockResolvedValue(undefined)) {
  localStorage.setItem("groove_language", language);
  const view = render(
    <LanguageProvider>
      <AudioStartGate onStart={onStart}>
        <div data-testid="app">app</div>
      </AudioStartGate>
    </LanguageProvider>
  );
  return { onStart, ...view };
}
describe("G9 · the audio start gate speaks the interface's language", () => {
  beforeEach(() => {
    localStorage.clear();
  });
  it("⭐ the button and the dialog's own name differ between English and Chinese", () => {
    const englishView = renderGate("en");
    const english = screen.getByTestId("audio-start-button").textContent ?? "";
    const englishLabel = screen.getByTestId("audio-start-gate").getAttribute("aria-label") ?? "";
    expect(english, `the English build's button still reads "${english}"`).not.toMatch(HAN);
    expect(englishLabel, `the English build's dialog label still reads "${englishLabel}"`).not.toMatch(HAN);
    expect(english.trim().length, "the button has no text at all").toBeGreaterThan(0);
    englishView.unmount();
    renderGate("zh");
    const chinese = screen.getByTestId("audio-start-button").textContent ?? "";
    expect(chinese, "the Chinese build's button is not in Chinese").toMatch(HAN);
    expect(chinese, `both languages render the same button text ("${chinese}")`).not.toBe(english);
  });
  it("⭐ Escape closes the dialog, and does not start the engine on the way out", () => {
    const { onStart } = renderGate("en");
    expect(screen.getByTestId("audio-start-gate")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("audio-start-gate"), "the gate survived Escape").toBeNull();
    expect(onStart, "Escape must not count as the gesture the gate is asking for").not.toHaveBeenCalled();
    expect(screen.getByTestId("app")).toBeTruthy();
  });
  it("⭐ focus moves to an element inside the dialog when it opens", () => {
    renderGate("en");
    const button = screen.getByTestId("audio-start-button");
    expect(document.activeElement, "focus did not move into the gate").toBe(button);
    expect(screen.getByTestId("audio-start-gate").contains(document.activeElement)).toBe(true);
  });
  it("declares itself modal, which is what tells assistive technology to stay inside it", () => {
    renderGate("en");
    const gate = screen.getByTestId("audio-start-gate");
    expect(gate.getAttribute("role")).toBe("dialog");
    expect(gate.getAttribute("aria-modal"), "the dialog container has no aria-modal").toBe("true");
    expect((gate.getAttribute("aria-label") ?? "").trim().length).toBeGreaterThan(0);
  });
  it("keeps the failure path translated too, so the reason is readable in either language", async () => {
    const onStart = vi.fn().mockRejectedValue(new Error("no audio here"));
    renderGate("en", onStart);
    fireEvent.click(screen.getByTestId("audio-start-button"));
    await waitFor(() => expect(screen.getByTestId("audio-start-error")).toBeTruthy());
    expect(screen.getByTestId("audio-start-error").textContent ?? "").not.toMatch(HAN);
    expect(screen.getByTestId("audio-start-retry").textContent ?? "").not.toMatch(HAN);
  });
});
