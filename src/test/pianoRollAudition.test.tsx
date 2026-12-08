import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import { PianoRollV2 } from "../components/arrangement/PianoRollV2";
import { LanguageProvider } from "../i18n/LanguageContext";
import { STEP_BEATS } from "../data/noteEvents";
import type { NoteEvent } from "../types/arrangementV2";
const renderRoll = (notes: NoteEvent[] = [], props: Partial<React.ComponentProps<typeof PianoRollV2>> = {}) => {
  const spies = { onAddNote: vi.fn(), onRemoveNote: vi.fn(), onMoveNote: vi.fn(), onResizeNote: vi.fn(), onSetBars: vi.fn(), onAudition: vi.fn(), onToggleTransport: vi.fn() };
  render(
    <LanguageProvider>
      <PianoRollV2 notes={notes} beats={4} lowPitch={60} highPitch={72} {...spies} {...props} />
    </LanguageProvider>
  );
  return spies;
};
describe("⭐ writing a note is heard", () => {
  it("auditions the pitch it writes, exactly once", () => {
    const { onAddNote, onAudition } = renderRoll();
    const cell = screen.getByTestId("roll-cell-62-2");
    fireEvent.pointerDown(cell);
    fireEvent.pointerUp(cell);
    expect(onAddNote).toHaveBeenCalledTimes(1);
    expect(onAudition).toHaveBeenCalledTimes(1);
    expect(onAudition).toHaveBeenCalledWith(62);
  });
  it("auditions the new pitch when a note is dragged to it", () => {
    const notes: NoteEvent[] = [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }];
    const { onMoveNote, onAudition } = renderRoll(notes);
    fireEvent.pointerDown(screen.getByTestId("roll-note-60-0"));
    fireEvent.pointerEnter(screen.getByTestId("roll-cell-67-8"));
    fireEvent.pointerUp(screen.getByTestId("roll-cell-67-8"));
    expect(onMoveNote).toHaveBeenCalledWith({ pitch: 60, startBeats: 0 }, { pitch: 67, startBeats: 2 });
    expect(onAudition).toHaveBeenCalledWith(67);
  });
  it("does not re-sound a note that only moved in time, because its pitch did not change", () => {
    const notes: NoteEvent[] = [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }];
    const { onAudition } = renderRoll(notes);
    fireEvent.pointerDown(screen.getByTestId("roll-note-60-0"));
    fireEvent.pointerEnter(screen.getByTestId("roll-cell-60-8"));
    fireEvent.pointerUp(screen.getByTestId("roll-cell-60-8"));
    expect(onAudition).not.toHaveBeenCalled();
  });
  it("is silent, not broken, when nobody handed it an instrument", () => {
    const { onAddNote } = renderRoll([], { onAudition: undefined });
    const cell = screen.getByTestId("roll-cell-62-2");
    fireEvent.pointerDown(cell);
    fireEvent.pointerUp(cell);
    expect(onAddNote).toHaveBeenCalledTimes(1);
  });
});
describe("⭐ the editor's own keys", () => {
  it("toggles the transport on Space while the roll has focus", () => {
    const { onToggleTransport } = renderRoll();
    const cell = screen.getByTestId("roll-cell-60-4");
    fireEvent.keyDown(cell, { key: " ", code: "Space" });
    expect(onToggleTransport).toHaveBeenCalledTimes(1);
  });
  it("removes the note the roll is on with Delete or Backspace", () => {
    const notes: NoteEvent[] = [{ pitch: 64, startBeats: 1, lengthBeats: 1, velocity: 100 }];
    const { onRemoveNote } = renderRoll(notes);
    fireEvent.pointerDown(screen.getByTestId("roll-note-64-4"));
    fireEvent.pointerUp(screen.getByTestId("roll-cell-64-4"));
    expect(onRemoveNote).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByTestId("roll-cell-60-0"), { key: "Delete" });
    expect(onRemoveNote).toHaveBeenCalledWith({ pitch: 64, startBeats: 1 });
    onRemoveNote.mockClear();
    fireEvent.pointerDown(screen.getByTestId("roll-note-64-4"));
    fireEvent.pointerUp(screen.getByTestId("roll-cell-64-4"));
    fireEvent.keyDown(screen.getByTestId("roll-cell-60-0"), { key: "Backspace" });
    expect(onRemoveNote).toHaveBeenCalledWith({ pitch: 64, startBeats: 1 });
  });
  it("does nothing on Delete when no note has been aimed at", () => {
    const { onRemoveNote } = renderRoll([{ pitch: 64, startBeats: 1, lengthBeats: 1, velocity: 100 }]);
    fireEvent.keyDown(screen.getByTestId("roll-cell-60-0"), { key: "Delete" });
    expect(onRemoveNote).not.toHaveBeenCalled();
  });
  it("⭐ leaves the roll's own text controls their keys", () => {
    const { onToggleTransport, onRemoveNote } = renderRoll([{ pitch: 64, startBeats: 1, lengthBeats: 1, velocity: 100 }]);
    fireEvent.pointerDown(screen.getByTestId("roll-note-64-4"));
    fireEvent.pointerUp(screen.getByTestId("roll-cell-64-4"));
    const length = screen.getByLabelText(/长度|Length/);
    fireEvent.keyDown(length, { key: " ", code: "Space" });
    fireEvent.keyDown(length, { key: "Delete" });
    expect(onToggleTransport).not.toHaveBeenCalled();
    expect(onRemoveNote).not.toHaveBeenCalled();
  });
  it("gives a bar button the Space that activates it", () => {
    const { onToggleTransport, onSetBars } = renderRoll([], { beats: 16 });
    const addBar = screen.getByTestId("roll-add-bar");
    fireEvent.keyDown(addBar, { key: " ", code: "Space" });
    expect(onToggleTransport).not.toHaveBeenCalled();
    fireEvent.click(addBar);
    expect(onSetBars).toHaveBeenCalledWith(5);
  });
  it("leaves the keys alone when no transport was handed in", () => {
    const { onToggleTransport } = renderRoll([], { onToggleTransport: undefined });
    expect(onToggleTransport).not.toHaveBeenCalled();
  });
});
describe("⭐ a gesture released outside the grid is cleared", () => {
  it("does not move a note the next gesture never touched", () => {
    const notes: NoteEvent[] = [{ pitch: 64, startBeats: 2, lengthBeats: 1, velocity: 100 }];
    const { onMoveNote, onRemoveNote } = renderRoll(notes);
    fireEvent.pointerDown(screen.getByTestId("roll-note-64-8"));
    fireEvent.pointerUp(screen.getByTestId("roll-grid"));
    expect(onMoveNote).not.toHaveBeenCalled();
    fireEvent.pointerDown(screen.getByTestId("roll-cell-60-4"));
    fireEvent.pointerEnter(screen.getByTestId("roll-cell-60-8"));
    fireEvent.pointerUp(screen.getByTestId("roll-cell-60-8"));
    expect(onMoveNote).not.toHaveBeenCalled();
    expect(onRemoveNote).not.toHaveBeenCalled();
  });
  it("does not swallow the next click, which the stale drag used to eat", () => {
    const notes: NoteEvent[] = [{ pitch: 64, startBeats: 2, lengthBeats: 1, velocity: 100 }];
    const { onAddNote } = renderRoll(notes);
    fireEvent.pointerDown(screen.getByTestId("roll-note-64-8"));
    fireEvent.pointerUp(screen.getByTestId("roll-grid"));
    const cell = screen.getByTestId("roll-cell-62-0");
    fireEvent.pointerDown(cell);
    fireEvent.pointerUp(cell);
    expect(onAddNote).toHaveBeenCalledWith({ pitch: 62, startBeats: 0, lengthBeats: 1, velocity: 100 });
  });
  it("clears the gesture when the browser cancels the pointer stream", () => {
    const notes: NoteEvent[] = [{ pitch: 64, startBeats: 2, lengthBeats: 1, velocity: 100 }];
    const { onMoveNote } = renderRoll(notes);
    fireEvent.pointerDown(screen.getByTestId("roll-note-64-8"));
    fireEvent.pointerCancel(screen.getByTestId("roll-grid"));
    fireEvent.pointerDown(screen.getByTestId("roll-cell-60-4"));
    fireEvent.pointerEnter(screen.getByTestId("roll-cell-60-8"));
    fireEvent.pointerUp(screen.getByTestId("roll-cell-60-8"));
    expect(onMoveNote).not.toHaveBeenCalled();
  });
  it("still commits the drag that does end on a cell", () => {
    const notes: NoteEvent[] = [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }];
    const { onMoveNote } = renderRoll(notes);
    fireEvent.pointerDown(screen.getByTestId("roll-note-60-0"));
    fireEvent.pointerEnter(screen.getByTestId("roll-cell-65-8"));
    fireEvent.pointerUp(screen.getByTestId("roll-cell-65-8"));
    expect(onMoveNote).toHaveBeenCalledWith({ pitch: 60, startBeats: 0 }, { pitch: 65, startBeats: 8 * STEP_BEATS });
  });
});
