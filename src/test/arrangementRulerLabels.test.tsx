import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import { ArrangementRulerV2, BAR_BEAT_LABEL_PX_PER_BAR, rulerLabelFor } from "../components/arrangement/ArrangementRulerV2";
import { LanguageProvider } from "../i18n/LanguageContext";
describe("the ruler label formatter", () => {
  it("says just the bar below the documented threshold", () => {
    expect(rulerLabelFor(0, 24)).toBe("1");
    expect(rulerLabelFor(7, 95)).toBe("8");
  });
  it("switches to bar.beat at the threshold the design doc names", () => {
    expect(BAR_BEAT_LABEL_PX_PER_BAR).toBe(96);
    expect(rulerLabelFor(0, 96)).toBe("1.1");
    expect(rulerLabelFor(0, 95.9)).toBe("1");
    expect(rulerLabelFor(3, 96)).toBe("4.1");
  });
  it("subdivides only as far as the zoom can show", () => {
    expect(rulerLabelFor(1, 128)).toBe("2.1");
    expect(rulerLabelFor(1, 400)).toMatch(/^\d+\.\d+$/);
  });
  it("numbers from one, because that is what a musician counts from", () => {
    expect(rulerLabelFor(0, 96)).not.toBe("0.1");
  });
});
const renderRuler = (props: Partial<React.ComponentProps<typeof ArrangementRulerV2>> = {}) =>
  render(
    <LanguageProvider>
      <ArrangementRulerV2 bars={4} currentBar={0} {...props} />
    </LanguageProvider>
  );
describe("the ruler shows the label the zoom asks for", () => {
  it("draws bar numbers at a low zoom and bar.beat at 96 px or more", () => {
    const { unmount } = renderRuler({ pixelsPerBar: 48 });
    expect(screen.getByTestId("ruler-bar-0").textContent).toBe("1");
    unmount();
    renderRuler({ pixelsPerBar: 96 });
    expect(screen.getByTestId("ruler-bar-0").textContent).toBe("1.1");
    expect(screen.getByTestId("ruler-bar-2").textContent).toBe("3.1");
  });
  it("keeps the bar number as the accessible name, so zoom never renames the ruler", () => {
    renderRuler({ pixelsPerBar: 96 });
    expect(screen.getByTestId("ruler-bar-2").getAttribute("aria-label")).toMatch(/3/);
    expect(screen.getByTestId("ruler-bar-2").getAttribute("aria-label")).not.toMatch(/3\.1/);
  });
  it("sizes each bar column from the zoom, so the ruler and the lanes stay aligned", () => {
    renderRuler({ pixelsPerBar: 128 });
    expect(screen.getByTestId("ruler-bar-0").style.width).toBe("128px");
  });
  it("still moves the view when a bar is clicked, at any zoom", () => {
    const onSelectBar = vi.fn();
    renderRuler({ pixelsPerBar: 96, onSelectBar });
    fireEvent.click(screen.getByTestId("ruler-bar-3"));
    expect(onSelectBar).toHaveBeenCalledWith(3);
  });
  it("shows the snap value as text, because a toggle's state is not a value", () => {
    renderRuler({ pixelsPerBar: 96, snapLabel: "1/16" });
    expect(screen.getByTestId("arrangement-ruler-snap-value").textContent).toContain("1/16");
  });
});
