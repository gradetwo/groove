import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import { ArrangementRulerV2 } from "../components/arrangement/ArrangementRulerV2";
import { LanguageProvider } from "../i18n/LanguageContext";
const renderRuler = (props: Partial<React.ComponentProps<typeof ArrangementRulerV2>> = {}) => {
  const onSelectBar = vi.fn();
  render(
    <LanguageProvider>
      <ArrangementRulerV2 bars={4} currentBar={0} onSelectBar={onSelectBar} {...props} />
    </LanguageProvider>
  );
  return { onSelectBar };
};
describe("the arrangement ruler", () => {
  it("draws one numbered bar per bar of the arrangement", () => {
    renderRuler({ bars: 4 });
    expect(screen.getByTestId("ruler-bar-0").textContent).toBe("1");
    expect(screen.getByTestId("ruler-bar-3").textContent).toBe("4");
    expect(screen.queryByTestId("ruler-bar-4")).toBeNull();
  });
  it("marks the bar the view is on, and only that one", () => {
    renderRuler({ bars: 3, currentBar: 1 });
    expect(screen.getByTestId("ruler-bar-1").dataset.current).toBe("true");
    expect(screen.getByTestId("ruler-bar-0").dataset.current).toBe("false");
    expect(screen.getByTestId("ruler-bar-1").getAttribute("aria-pressed")).toBe("true");
  });
  it("moves the view when a bar is clicked, which is what the stepping buttons could not do in one press", () => {
    const { onSelectBar } = renderRuler({ bars: 8 });
    fireEvent.click(screen.getByTestId("ruler-bar-5"));
    expect(onSelectBar).toHaveBeenCalledWith(5);
  });
  it("can be drawn as a picture of the arrangement's length, with nothing to click", () => {
    renderRuler({ bars: 2, onSelectBar: undefined });
    expect(screen.getByTestId("arrangement-ruler")).toBeDefined();
    fireEvent.click(screen.getByTestId("ruler-bar-1"));
    expect(screen.getByTestId("ruler-bar-1")).toBeDefined();
  });
  it("grows with the arrangement rather than being a fixed width", () => {
    renderRuler({ bars: 16 });
    expect(screen.getAllByTestId(/^ruler-bar-\d+$/)).toHaveLength(16);
  });
});
