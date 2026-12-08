import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import React from "react";
import { PianoRollV2 } from "../components/arrangement/PianoRollV2";
import { LanguageProvider } from "../i18n/LanguageContext";
const CELL = 12;
const VISIBLE_MARGIN_STEPS = 4;
const WIDTH = 1380;
describe("the roll's step window", () => {
  const withScrollerWidth = (width: number) => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => width });
    return () => {
      if (original) Object.defineProperty(HTMLElement.prototype, "clientWidth", original);
      else Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
    };
  };
  it("⭐ draws ceil(clientWidth / CELL) + margin step columns, whatever the arrangement's length", () => {
    const restore = withScrollerWidth(WIDTH);
    try {
      const view = render(
        <LanguageProvider>
          <PianoRollV2 notes={[]} onAddNote={() => {}} onRemoveNote={() => {}} onMoveNote={() => {}} onResizeNote={() => {}} beats={40 * 4} />
        </LanguageProvider>
      );
      const steps = new Set<string>();
      for (const cell of view.container.querySelectorAll('[data-testid^="roll-cell-"]')) {
        steps.add(cell.getAttribute("data-testid")!.split("-")[3]!);
      }
      const expected = Math.ceil(WIDTH / CELL) + VISIBLE_MARGIN_STEPS * 2;
      expect(steps.size, `${WIDTH}px of scroller must draw ${expected} step columns`).toBe(expected);
    } finally {
      restore();
    }
  });
});
