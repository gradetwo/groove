import React from "react";
import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { StepCell } from "../components/sequencer/StepCell";
const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const baseProps = { trackIdx: 0, stepIdx: 0, value: 1, velocity: 100, gate: 1, pitch: 60, color: "#f5b73d", isActive: true, isCurrent: false, isPlaying: false, trackName: "Kick", accent: "#f5b73d" };
const renderCell = (over: { isCompact?: boolean } = {}) =>
  render(<StepCell {...(({ ...baseProps, ...over }) as unknown as React.ComponentProps<typeof StepCell>)} />);
const cellOf = (container: HTMLElement) =>
  (container.querySelector("[data-step-idx]") ?? container.firstElementChild) as HTMLElement;
describe("StepCell phone geometry", () => {
  it("gives a phone a 36px-wide cell that cannot be squashed by the flex row", () => {
    const { container } = renderCell();
    const cls = cellOf(container).className;
    expect(cls).toMatch(/(^|\s)w-9(\s|$)/);
    expect(cls).toMatch(/sm:min-w-\[36px\]/);
    expect(cls).toMatch(/sm:w-auto/);
  });
  it("gives a phone a 44px-tall cell and a shorter desktop cell, through the density token", () => {
    const { container } = renderCell();
    const cls = cellOf(container).className;
    expect(cls).toMatch(/(^|\s)h-step(\s|$)/);
    expect(cls).not.toMatch(/(^|\s)h-step-compact(\s|$)/);
    const css = readFileSync(path.resolve(TEST_DIR, "../index.css"), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      ""
    );
    expect(css).toMatch(/--step-cell-h-dense:\s*2\.75rem/);
    expect(css).toMatch(/--step-cell-h-base:\s*2\.5rem/);
  });
  it("keeps the compact override, which is an explicit per-track user choice", () => {
    const { container } = renderCell({ isCompact: true });
    expect(cellOf(container).className).toMatch(/(^|\s)h-step-compact(\s|$)/);
  });
  it("keeps the touch-action that stops double-tap zoom on a cell", () => {
    const { container } = renderCell();
    expect(cellOf(container).className).toContain("touch-action-manipulation");
  });
});
