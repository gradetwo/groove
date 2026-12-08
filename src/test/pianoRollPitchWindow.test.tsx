import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import React from "react";
import { PianoRollV2 } from "../components/arrangement/PianoRollV2";
import { LanguageProvider } from "../i18n/LanguageContext";
const roll = (notes: Array<{ pitch: number; startBeats: number; lengthBeats: number; velocity: number }>) =>
  render(
    <LanguageProvider>
      <PianoRollV2 notes={notes} onAddNote={() => {}} onRemoveNote={() => {}} onMoveNote={() => {}} onResizeNote={() => {}} beats={16} />
    </LanguageProvider>
  );
describe("the roll's pitch window", () => {
  it("⭐ draws a bass line that sits below the default window", () => {
    const visible = roll([{ pitch: 30, startBeats: 0, lengthBeats: 1, velocity: 90 }]);
    expect(visible.container.querySelector('[data-testid="roll-note-30-0"]'), "the note has a row to sit on").toBeTruthy();
    expect(visible.container.querySelector('[data-testid="roll-cell-30-0"]'), "and the row is editable").toBeTruthy();
    visible.unmount();
  });
  it("⭐ and keeps the compact window when there is nothing to show", () => {
    const empty = roll([]);
    expect(empty.container.querySelector('[data-testid="roll-cell-48-0"]')).toBeTruthy();
    expect(empty.container.querySelector('[data-testid="roll-cell-30-0"]'), "no note, no extra rows").toBeNull();
    empty.unmount();
  });
});
