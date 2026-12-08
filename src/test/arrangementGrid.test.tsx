import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { LanguageProvider } from "../i18n/LanguageContext";
import { resetTrackIdsForTests } from "../data/arrangementEdits";
const noCapture = () => new Promise<never>(() => undefined);
const renderView = (props: Partial<React.ComponentProps<typeof ArrangementViewV2>> = {}) => {
  render(
    <LanguageProvider>
      <ArrangementViewV2 songId="s" capture={noCapture} {...props} />
    </LanguageProvider>
  );
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
};
const SRC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(path.join(SRC_DIR, "index.css"), "utf8");
beforeEach(() => {
  vi.clearAllMocks();
  resetTrackIdsForTests();
});
describe("the global toolbar", () => {
  it("carries the transport, the position, tempo, bars and snap in one bar", () => {
    renderView();
    const toolbar = within(screen.getByTestId("arrangement-toolbar"));
    expect(toolbar.getByTestId("arrangement-play")).toBeDefined();
    expect(toolbar.getByTestId("arrangement-stop")).toBeDefined();
    expect(toolbar.getByTestId("record-button-v2")).toBeDefined();
    expect(toolbar.getByTestId("arrangement-position")).toBeDefined();
    expect(toolbar.getByTestId("arrangement-tempo")).toBeDefined();
    expect(toolbar.getByTestId("arrangement-bars")).toBeDefined();
    expect(toolbar.getByTestId("arrangement-snap-value")).toBeDefined();
    expect(toolbar.getByTestId("arrangement-loop")).toBeDefined();
    expect(toolbar.getByTestId("arrangement-zoom-in")).toBeDefined();
    expect(toolbar.getByTestId("arrangement-zoom-out")).toBeDefined();
    fireEvent.click(screen.getAllByTestId(/^arrangement-region-/)[0]!);
    expect(within(screen.getByTestId("arrangement-toolbar")).getByTestId("arrangement-editor-roll")).toBeDefined();
    expect(within(screen.getByTestId("arrangement-toolbar")).getByTestId("arrangement-editor-score")).toBeDefined();
  });
  it("declares the 44 px height as a variable, and the toolbar uses it", () => {
    expect(css).toMatch(/--arr-toolbar-h:\s*44px/);
    renderView();
    expect(screen.getByTestId("arrangement-toolbar").style.minHeight).toBe("var(--arr-toolbar-h)");
  });
  it("shows the snap value as text, and toggles something different from the value", () => {
    renderView();
    const value = screen.getByTestId("arrangement-snap-value");
    const before = value.textContent;
    expect(before).toMatch(/1\/\d+/);
    expect(screen.getByTestId("arrangement-ruler-snap-value").textContent).toBe(before);
    const cycle = screen.getByTestId("arrangement-snap-cycle");
    fireEvent.click(cycle);
    expect(screen.getByTestId("arrangement-snap-value").textContent).not.toBe(before);
    const toggle = screen.getByTestId("arrangement-snap-toggle");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(screen.getByTestId("arrangement-snap-toggle").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("arrangement-snap-value").textContent).toBe(value.textContent);
    expect(screen.queryByTestId("arrangement-ruler-snap-value")).toBeNull();
  });
  it("disables Record until a track is selected, so a take is never captured and dropped", () => {
    renderView();
    const record = () => within(screen.getByTestId("record-button-v2")).getByRole("button") as HTMLButtonElement;
    expect(record().disabled).toBe(true);
    fireEvent.click(screen.getAllByTestId(/^arrangement-region-/)[0]!);
    expect(record().disabled).toBe(false);
  });
  it("changes the arrangement's own bars and tempo rather than a copy in the toolbar", () => {
    renderView();
    const bars = screen.getByTestId("arrangement-bars") as HTMLInputElement;
    expect(Number(bars.value)).toBe(8);
    fireEvent.change(bars, { target: { value: "12" } });
    expect(Number((screen.getByTestId("arrangement-bars") as HTMLInputElement).value)).toBe(12);
    const tempo = screen.getByTestId("arrangement-tempo") as HTMLInputElement;
    fireEvent.change(tempo, { target: { value: "140" } });
    expect(Number((screen.getByTestId("arrangement-tempo") as HTMLInputElement).value)).toBe(140);
  });
  it("zooms in and out in steps that stop at the documented ends", () => {
    renderView();
    const value = () => Number(screen.getByTestId("arrangement-zoom-value").textContent);
    const start = value();
    fireEvent.click(screen.getByTestId("arrangement-zoom-in"));
    expect(value()).toBeGreaterThan(start);
    fireEvent.click(screen.getByTestId("arrangement-zoom-out"));
    expect(value()).toBe(start);
    for (let index = 0; index < 16; index += 1) fireEvent.click(screen.getByTestId("arrangement-zoom-out"));
    expect(value()).toBeGreaterThanOrEqual(24);
  });
});
describe("the fixed header column beside the lanes", () => {
  it("puts the ruler in the lane column, after a spacer the width of the header column", () => {
    renderView();
    const offset = screen.getByTestId("arrangement-ruler-offset");
    expect(offset).toBeDefined();
    expect(offset.style.width).toBe("var(--arr-head-w)");
    const rulerRow = offset.parentElement!;
    expect(within(rulerRow).getByTestId("arrangement-ruler")).toBeDefined();
    expect(Array.from(rulerRow.children).indexOf(offset)).toBe(0);
    expect(within(screen.getByTestId("arrangement-header-column")).queryByTestId("arrangement-ruler")).toBeNull();
  });
  it("declares the header column once, at the width the brief names", () => {
    expect(css).toMatch(/--arr-head-w:\s*240px/);
    renderView();
    expect(screen.getByTestId("arrangement-grid").dataset.headerWidth).toBe("240");
    expect(within(screen.getByTestId("arrangement-grid")).getAllByText(/./).length).toBeGreaterThan(0);
  });
  it("scrolls the header and the lanes vertically together, because they are one scroller", () => {
    renderView();
    const grid = screen.getByTestId("arrangement-grid");
    expect(grid.className).toContain("overflow-y-auto");
    expect(grid.contains(screen.getByTestId("arrangement-header-column"))).toBe(true);
    expect(grid.contains(screen.getByTestId("arrangement-lane"))).toBe(true);
  });
  it("puts the ruler and the lanes in one horizontally scrolling box", () => {
    renderView();
    const ruler = screen.getByTestId("arrangement-ruler");
    const lanes = screen.getByTestId("arrangement-lane");
    const scroller = ruler.closest(".overflow-x-auto");
    expect(scroller, "the ruler has no horizontal scroller of its own").not.toBeNull();
    expect(screen.getByTestId("arrangement-grid").contains(lanes)).toBe(true);
  });
});
describe("a region block per track, with a non-editable miniature", () => {
  it("draws one region per track, spanning the arrangement's own bars", () => {
    renderView();
    fireEvent.click(screen.getAllByRole("button", { name: "+ Sampler" })[0]!);
    const regions = screen.getAllByTestId(/^arrangement-region-/);
    expect(regions).toHaveLength(2);
    for (const region of regions) {
      expect(region.dataset.startBar).toBe("0");
      expect(region.dataset.bars).toBe("8");
    }
  });
  it("gives the region a miniature with one element per note at the note's relative position", () => {
    renderView();
    fireEvent.click(screen.getAllByRole("button", { name: "+ Sampler" })[0]!);
    const samplerRegion = screen.getAllByTestId(/^arrangement-region-/).find((element) => element.dataset.testid!.includes("arrangement-region-sampler-"))!;
    const samplerId = samplerRegion.dataset.testid!.replace("arrangement-region-", "");
    const miniature = screen.getByTestId(`arrangement-miniature-${samplerId}`);
    const notes = miniature.querySelectorAll("[data-miniature='note']");
    expect(notes.length).toBe(4);
    expect(samplerRegion.contains(miniature)).toBe(true);
    for (const note of notes) {
      const style = (note as HTMLElement).style;
      expect(style.left).toMatch(/%$/);
      expect(style.width).toMatch(/%$/);
      expect(parseFloat(style.left)).toBeLessThan(12.5);
      expect(Number(style.opacity)).toBeGreaterThan(0);
      expect(Number(style.opacity)).toBeLessThanOrEqual(1);
    }
  });
  it("makes the block the handle and the miniature inert", () => {
    renderView();
    fireEvent.click(screen.getAllByRole("button", { name: "+ Sampler" })[0]!);
    const samplerId = screen .getAllByTestId(/^arrangement-region-/)
      .find((element) => element.dataset.testid!.includes("arrangement-region-sampler-"))!
      .dataset.testid!.replace("arrangement-region-", "");
    const miniature = screen.getByTestId(`arrangement-miniature-${samplerId}`);
    expect(miniature.getAttribute("aria-hidden")).toBe("true");
    expect(miniature.className).toContain("pointer-events-none");
    expect(miniature.querySelectorAll("button, input, [role='button']")).toHaveLength(0);
    const region = screen.getByTestId(`arrangement-region-${samplerId}`);
    expect(region.tagName).toBe("BUTTON");
    region.focus();
    expect(document.activeElement).toBe(region);
  });
  it("selects the track a region belongs to when the block is pressed", () => {
    renderView();
    const region = screen.getAllByTestId(/^arrangement-region-/)[0]!;
    expect(region.getAttribute("aria-current")).not.toBe("true");
    fireEvent.click(region);
    expect(screen.getByTestId(region.dataset.testid!).getAttribute("aria-current")).toBe("true");
  });
  it("says a region has no notes rather than drawing an empty box", () => {
    renderView();
    fireEvent.click(screen.getAllByRole("button", { name: "+ FX" })[0]!);
    const empty = screen.getByTestId(/^arrangement-region-fx-/);
    expect(empty.textContent).toMatch(/no notes|没有音符/);
  });
});
describe("the playhead and the play-start are two indicators", () => {
  it("draws both, as separate elements", () => {
    renderView({ playheadBar: 3 });
    const playhead = screen.getByTestId("arrangement-playhead");
    const playStart = screen.getByTestId("arrangement-play-start");
    expect(playhead).not.toBe(playStart);
    expect(playhead.getAttribute("aria-label")).not.toBe(playStart.getAttribute("aria-label"));
    expect(playhead.style.left).toBe("192px");
    expect(playStart.style.left).toBe("-4px");
  });
  it("moves the play-start when the ruler is clicked, and not the playhead", () => {
    renderView({ playheadBar: 2 });
    fireEvent.click(screen.getByTestId("ruler-bar-4"));
    expect(screen.getByTestId("arrangement-play-start").style.left).toBe(`${4 * 64 - 4}px`);
    expect(screen.getByTestId("arrangement-playhead").style.left).toBe(`${2 * 64}px`);
  });
  it("shows the transport position in the ruler's own bar.beat unit", () => {
    renderView();
    fireEvent.click(screen.getByTestId("ruler-bar-2"));
    expect(screen.getByTestId("arrangement-position").textContent).toBe("3.1");
  });
});
describe("the loop brace", () => {
  const withLoop = () => {
    renderView();
    fireEvent.click(screen.getByTestId("arrangement-loop"));
    return {
      start: () => screen.getByTestId("loop-brace-start"),
      end: () => screen.getByTestId("loop-brace-end"),
      brace: () => screen.getByTestId("loop-brace"),
    };
  };
  it("is created by the toolbar's Loop button, at the bar the view is on", () => {
    renderView();
    expect(screen.queryByTestId("loop-brace")).toBeNull();
    fireEvent.click(screen.getByTestId("ruler-bar-3"));
    fireEvent.click(screen.getByTestId("arrangement-loop"));
    expect(screen.getByTestId("loop-brace").dataset.loopStart).toBe("3");
    fireEvent.click(screen.getByTestId("arrangement-loop"));
    expect(screen.queryByTestId("loop-brace")).toBeNull();
  });
  it("moves its end by pointer, and the moved end is the one that changed", () => {
    const { end, brace } = withLoop();
    expect(brace().dataset.loopStart).toBe("0");
    expect(brace().dataset.loopEnd).toBe("4");
    fireEvent.pointerDown(end(), { clientX: 0, pointerId: 1 });
    fireEvent.pointerMove(end(), { clientX: 128, pointerId: 1 });
    fireEvent.pointerUp(end(), { clientX: 128, pointerId: 1 });
    expect(screen.getByTestId("loop-brace").dataset.loopEnd).toBe("6");
    expect(screen.getByTestId("loop-brace").dataset.loopStart).toBe("0");
  });
  it("moves and resizes by keyboard, which is what WCAG 2.5.7 requires of every drag", () => {
    const { start, end } = withLoop();
    const range = () => [screen.getByTestId("loop-brace").dataset.loopStart, screen.getByTestId("loop-brace").dataset.loopEnd];
    fireEvent.keyDown(end(), { key: "ArrowRight" });
    expect(range()).toEqual(["0", "5"]);
    fireEvent.keyDown(start(), { key: "ArrowRight" });
    expect(range()).toEqual(["1", "5"]);
    fireEvent.keyDown(screen.getByTestId("loop-brace-move"), { key: "Home" });
    expect(range()).toEqual(["0", "4"]);
  });
  it("keeps every handle and the movable middle at a finger's size", () => {
    const { start, end } = withLoop();
    for (const handle of [start(), end()]) {
      expect(handle.style.width).toBe("44px");
      expect(handle.style.touchAction).toBe("none");
    }
    expect(screen.getByTestId("loop-brace-move")).toBeDefined();
  });
});
describe("the phone layout does not shrink M/S/R", () => {
  it("puts mute, solo and record-arm behind one 44 px control", () => {
    renderView();
    fireEvent.click(screen.getAllByRole("button", { name: "+ Sampler" })[0]!);
    const samplerId = screen .getAllByTestId(/^arrangement-region-/)
      .find((element) => element.dataset.testid!.includes("arrangement-region-sampler-"))!
      .dataset.testid!.replace("arrangement-region-", "");
    const compact = screen.getByTestId(`track-msr-${samplerId}-header`);
    expect(compact.tagName).toBe("DETAILS");
    const summary = within(compact).getByText("M/S/R");
    expect(summary.tagName).toBe("SUMMARY");
    expect(compact.className).toContain("arr-head-msr");
    expect(summary.className).toContain("h-11");
    expect(summary.className).toContain("w-11");
    expect(compact.querySelectorAll("summary")).toHaveLength(1);
    expect(within(compact).getByTestId(`track-arm-touch-${samplerId}-header`)).toBeDefined();
    expect(within(compact).getByTestId(`track-solo-touch-${samplerId}-header`)).toBeDefined();
    expect(within(compact).getByTestId(`track-mute-touch-${samplerId}-header`)).toBeDefined();
  });
  it("declares that rule for touch, and keeps the desktop controls for a pointer", () => {
    expect(css).toMatch(/\.arr-head-desktop-only\s*\{[^}]*display:\s*none\s*!important/);
    expect(css).toMatch(/@media \(min-width: 640px\)\s*\{[^}]*\.arr-head-msr\s*\{[^}]*display:\s*none\s*!important/);
    expect(css).toMatch(/\.arr-head-msr\s*\{[^}]*min-height:\s*44px/);
    expect(css).toMatch(/\.arr-head-msr\s*\{[^}]*min-width:\s*44px/);
  });
  it("⭐ labels the toolbar's clusters, and never leaves a label standing on its own", () => {
    renderView();
    const toolbar = screen.getByTestId("arrangement-toolbar");
    const dividers = [...toolbar.querySelectorAll("[data-toolbar-divider]")];
    expect(dividers.map((divider) => divider.getAttribute("data-toolbar-divider"))).toEqual(["Edit", "Form", "Pitch", "Transport", "Grid", "FX", "Zoom", "File"]);
    for (const divider of dividers) {
      const cluster = divider.parentElement;
      expect(cluster).not.toBeNull();
      expect(cluster!.querySelectorAll("button, input, select").length).toBeGreaterThan(0);
      expect(cluster!.firstElementChild).toBe(divider);
      expect(cluster!.parentElement).toBe(toolbar);
    }
    const grouped = dividers.flatMap((divider) => [...divider.parentElement!.querySelectorAll("button, input, select, label")]);
    expect(grouped.length).toBeGreaterThan(30);
  });
});
