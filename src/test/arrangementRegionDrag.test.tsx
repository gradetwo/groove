import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { ArrangementV2, TrackRegion } from "../types/arrangementV2";
const noCapture = () => new Promise<never>(() => undefined);
const PX_PER_BAR = 64;
const arrangement = (region?: TrackRegion): ArrangementV2 => ({ songId: "s", tracks: [{ id: "bass", kind: "synth", name: "Bass", ...(region === undefined ? {} : { region }) }], notesByTrack: { bass: [] }, bars: 8, sourceSlots: [] });
const renderView = (region?: TrackRegion) => {
  const onArrangementChange = vi.fn();
  render(
    <LanguageProvider>
      <ArrangementViewV2 songId="s" capture={noCapture} initialArrangement={arrangement(region)} onArrangementChange={onArrangementChange} />
    </LanguageProvider>
  );
  return {
    onArrangementChange,
    reported: () => onArrangementChange.mock.calls[onArrangementChange.mock.calls.length - 1]![0] as ArrangementV2,
  };
};
const undoButton = () => screen.getByTestId("arrangement-undo") as HTMLButtonElement;
const snapToggle = () => screen.getByTestId("arrangement-snap-toggle") as HTMLButtonElement;
const regionEl = () => screen.getByTestId("arrangement-region-bass");
const resizeEl = () => screen.getByTestId("arrangement-resize-bass");
const drag = (element: HTMLElement, deltaPx: number, options: { altKey?: boolean; steps?: number } = {}) => {
  const steps = options.steps ?? 4;
  const modifiers = options.altKey === true ? { altKey: true } : {};
  fireEvent.pointerDown(element, { clientX: 0, pointerId: 1, ...modifiers });
  for (let step = 1; step <= steps; step += 1) {
    fireEvent.pointerMove(element, { clientX: (deltaPx * step) / steps, pointerId: 1, ...modifiers });
  }
  fireEvent.pointerUp(element, { clientX: deltaPx, pointerId: 1, ...modifiers });
};
describe("dragging a region moves it, in the model", () => {
  it("⭐⭐ changes the region's start by the bars the pointer crossed — and the model says the same thing the lane draws", () => {
    const { reported } = renderView({ startBar: 0, endBar: 4 });
    drag(regionEl(), PX_PER_BAR, { steps: 1 });
    expect(regionEl().dataset.startBar).toBe("1");
    expect(regionEl().dataset.bars).toBe("4");
    expect(reported().tracks[0]!.region).toEqual({ startBar: 1, endBar: 5 });
  });
  it("moves the whole region rather than resizing it, and stops at the end of the arrangement", () => {
    renderView({ startBar: 4, endBar: 8 });
    drag(regionEl(), 3 * PX_PER_BAR, { steps: 3 });
    expect(regionEl().dataset.startBar).toBe("4");
    expect(regionEl().dataset.bars).toBe("4");
  });
  it("changes the length when the right-edge handle is dragged, and only the length", () => {
    renderView({ startBar: 0, endBar: 4 });
    drag(resizeEl(), -PX_PER_BAR, { steps: 2 });
    expect(regionEl().dataset.startBar).toBe("0");
    expect(regionEl().dataset.bars).toBe("3");
    expect(regionEl().dataset.endBar).toBe("3");
  });
  it("announces the handle as a separator with its own name, so the resize is reachable without a pointer position", () => {
    renderView({ startBar: 0, endBar: 4 });
    const handle = resizeEl();
    expect(handle.getAttribute("role")).toBe("separator");
    expect(handle.getAttribute("aria-label")).toMatch(/Bass/);
  });
});
describe("the drag is quantised, and the toolbar's snap value decides the unit", () => {
  it("⭐⭐ lands on a bar rather than where the pointer stopped", () => {
    renderView({ startBar: 0, endBar: 4 });
    drag(regionEl(), 1.4 * PX_PER_BAR, { steps: 2 });
    expect(regionEl().dataset.startBar).toBe("1");
  });
  it("⭐⭐ lands where the pointer stopped when the snap toggle is off — so the control changes the result", () => {
    renderView({ startBar: 0, endBar: 4 });
    drag(regionEl(), 1.4 * PX_PER_BAR, { steps: 2 });
    expect(regionEl().dataset.startBar).toBe("1");
    fireEvent.click(undoButton());
    expect(regionEl().dataset.startBar).toBe("0");
    fireEvent.click(snapToggle());
    expect(snapToggle().getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("arrangement-snap-value").textContent).toBe("1/1");
    drag(regionEl(), 1.4 * PX_PER_BAR, { steps: 2 });
    expect(Number(regionEl().dataset.startBar)).toBeCloseTo(1.4, 10);
  });
  it("⭐ follows the *value* the toolbar shows, not only its on/off state", () => {
    renderView({ startBar: 0, endBar: 4 });
    fireEvent.click(screen.getByTestId("arrangement-snap-cycle"));
    fireEvent.click(screen.getByTestId("arrangement-snap-cycle"));
    expect(screen.getByTestId("arrangement-snap-value").textContent).toBe("1/4");
    drag(regionEl(), 1.4 * PX_PER_BAR, { steps: 2 });
    expect(regionEl().dataset.startBar).toBe("1.5");
  });
  it("⭐⭐ Alt releases the gesture from the grid without touching the toggle (WCAG 2.5.7's sibling: the bypass key)", () => {
    renderView({ startBar: 0, endBar: 4 });
    drag(regionEl(), 1.4 * PX_PER_BAR, { steps: 2, altKey: true });
    expect(Number(regionEl().dataset.startBar)).toBeCloseTo(1.4, 10);
    expect(snapToggle().getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("arrangement-snap-value").textContent).toBe("1/1");
  });
  it("a drag that does not reach the grid is not an edit at all", () => {
    const { onArrangementChange } = renderView({ startBar: 0, endBar: 4 });
    const before = onArrangementChange.mock.calls.length;
    drag(regionEl(), PX_PER_BAR / 8, { steps: 3 });
    expect(regionEl().dataset.startBar).toBe("0");
    expect(undoButton().disabled).toBe(true);
    expect(onArrangementChange.mock.calls.length).toBe(before);
  });
});
describe("one gesture is one undo entry", () => {
  it("⭐⭐ a drag of many moves is undone by one press, and the stack is then empty", () => {
    renderView({ startBar: 0, endBar: 4 });
    drag(regionEl(), 3 * PX_PER_BAR, { steps: 8 });
    expect(regionEl().dataset.startBar).toBe("3");
    expect(undoButton().disabled).toBe(false);
    expect(undoButton().getAttribute("data-undo-action")).toBe("region");
    fireEvent.click(undoButton());
    expect(regionEl().dataset.startBar).toBe("0");
    expect(undoButton().disabled).toBe(true);
    expect(screen.getByTestId("arrangement-redo").getAttribute("data-redo-action")).toBe("region");
  });
  it("a drag that lands back where it began records nothing", () => {
    renderView({ startBar: 0, endBar: 4 });
    fireEvent.pointerDown(regionEl(), { clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(regionEl(), { clientX: PX_PER_BAR, pointerId: 1 });
    fireEvent.pointerMove(regionEl(), { clientX: 0, pointerId: 1 });
    fireEvent.pointerUp(regionEl(), { clientX: 0, pointerId: 1 });
    expect(regionEl().dataset.startBar).toBe("0");
    expect(undoButton().disabled).toBe(true);
  });
  it("a region dragged back to the whole arrangement drops the range, so 'moved back' equals 'never moved'", () => {
    const { reported } = renderView({ startBar: 0, endBar: 4 });
    drag(resizeEl(), 4 * PX_PER_BAR, { steps: 2 });
    expect(regionEl().dataset.startBar).toBe("0");
    expect(regionEl().dataset.bars).toBe("8");
    expect("region" in reported().tracks[0]!).toBe(false);
  });
  it("⭐ selecting on a press is not an edit", () => {
    renderView({ startBar: 0, endBar: 4 });
    fireEvent.pointerDown(regionEl(), { clientX: 0, pointerId: 1 });
    fireEvent.pointerUp(regionEl(), { clientX: 0, pointerId: 1 });
    expect(regionEl().getAttribute("aria-current")).toBe("true");
    expect(undoButton().disabled).toBe(true);
  });
});
describe("the keyboard's alternative to the drag (WCAG 2.5.7)", () => {
  it("⭐⭐ a focused region is nudged and resized by the arrow keys, through the same arithmetic", () => {
    renderView({ startBar: 0, endBar: 4 });
    const region = regionEl();
    region.focus();
    expect(document.activeElement).toBe(region);
    fireEvent.keyDown(region, { key: "ArrowRight" });
    expect(regionEl().dataset.startBar).toBe("1");
    expect(regionEl().dataset.bars).toBe("4");
    fireEvent.keyDown(regionEl(), { key: "ArrowRight", shiftKey: true });
    expect(regionEl().dataset.endBar).toBe("6");
    expect(regionEl().dataset.startBar).toBe("1");
    fireEvent.keyDown(regionEl(), { key: "ArrowLeft" });
    expect(regionEl().dataset.startBar).toBe("0");
    expect(undoButton().disabled).toBe(false);
    fireEvent.click(undoButton());
    expect(regionEl().dataset.startBar).toBe("1");
  });
  it("leaves every other key alone, so the grid around the region keeps its own keys", () => {
    renderView({ startBar: 0, endBar: 4 });
    const region = regionEl();
    fireEvent.keyDown(region, { key: "ArrowUp" });
    fireEvent.keyDown(region, { key: "Tab" });
    expect(regionEl().dataset.startBar).toBe("0");
    expect(undoButton().disabled).toBe(true);
  });
  it("steps by a bar when snapping is off, because a key press cannot be unquantised", () => {
    renderView({ startBar: 0, endBar: 4 });
    fireEvent.click(snapToggle());
    fireEvent.keyDown(regionEl(), { key: "ArrowRight" });
    expect(regionEl().dataset.startBar).toBe("1");
  });
});
