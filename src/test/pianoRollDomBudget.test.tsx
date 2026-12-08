import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import React from "react";
import { PianoRollV2 } from "../components/arrangement/PianoRollV2";
import { LanguageProvider } from "../i18n/LanguageContext";
const roll = (bars: number) =>
  render(
    <LanguageProvider>
      <PianoRollV2 notes={[]} onAddNote={() => {}} onRemoveNote={() => {}} onMoveNote={() => {}} onResizeNote={() => {}} beats={bars * 4} />
    </LanguageProvider>
  );
const count = (container: HTMLElement, selector: string) => container.querySelectorAll(selector).length;
describe("the roll's DOM budget", () => {
  it("⭐ does not grow the cell count with the arrangement's length", () => {
    const short = roll(8);
    const shortCells = count(short.container, '[data-testid^="roll-cell-"]');
    short.unmount();
    const long = roll(126);
    const longCells = count(long.container, '[data-testid^="roll-cell-"]');
    const longNodes = long.container.querySelectorAll("*").length;
    long.unmount();
    expect(longCells, `126 bars rendered ${longCells} cells`).toBeLessThanOrEqual(3_000);
    expect(longCells).toBe(shortCells);
    expect(longNodes, `126 bars rendered ${longNodes} DOM nodes`).toBeLessThan(12_000);
  });
});
