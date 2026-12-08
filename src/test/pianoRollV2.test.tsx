import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import { PianoRollV2, noteName } from "../components/arrangement/PianoRollV2";
import { LanguageProvider } from "../i18n/LanguageContext";
import { STEP_BEATS } from "../data/noteEvents";
const renderRoll = (props: Partial<React.ComponentProps<typeof PianoRollV2>> = {}) => {
  const spies = { onAddNote: vi.fn(), onRemoveNote: vi.fn(), onMoveNote: vi.fn(), onResizeNote: vi.fn(), onSetBars: vi.fn() };
  render(
    <LanguageProvider>
      <PianoRollV2 notes={[]} beats={4} lowPitch={60} highPitch={72} {...spies} {...props} />
    </LanguageProvider>
  );
  return spies;
};
describe("the piano roll", () => {
  it("writes a note where it was clicked, with the length and velocity on the controls", () => {
    const { onAddNote } = renderRoll();
    fireEvent.change(screen.getByLabelText(/长度|Length/), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText(/力度|Velocity/), { target: { value: "80" } });
    const cell = screen.getByTestId("roll-cell-60-2");
    fireEvent.pointerDown(cell);
    fireEvent.pointerUp(cell);
    expect(onAddNote).toHaveBeenCalledWith({ pitch: 60, startBeats: 2 * STEP_BEATS, lengthBeats: 2, velocity: 80 });
  });
  it("removes a note that is pressed and released in place, rather than writing a second one in the same cell", () => {
    const notes = [{ pitch: 64, startBeats: 1, lengthBeats: 1, velocity: 100 }];
    const { onAddNote, onRemoveNote, onMoveNote } = renderRoll({ notes });
    const note = screen.getByTestId("roll-note-64-4");
    fireEvent.pointerDown(note);
    fireEvent.pointerUp(note);
    expect(onRemoveNote).toHaveBeenCalledWith({ pitch: 64, startBeats: 1 });
    expect(onAddNote).not.toHaveBeenCalled();
    expect(onMoveNote).not.toHaveBeenCalled();
  });
  it("draws a note over the grid without moving the grid, so one beat is the same x on every row", () => {
    renderRoll({ notes: [{ pitch: 67, startBeats: 2, lengthBeats: 3, velocity: 100 }] });
    const note = screen.getByTestId("roll-note-67-8");
    expect(note.style.width).toBe("144px");
    expect(note.style.left).toBe("96px");
    expect(note.dataset.note).toBe("true");
    expect(screen.getByTestId("roll-cell-67-8").style.width).toBe("12px");
    expect(screen.getByTestId("roll-cell-67-15").style.width).toBe("12px");
  });
  it("draws a short note narrower than a long one, so the width is an account of the length", () => {
    renderRoll({ notes: [{ pitch: 67, startBeats: 0, lengthBeats: 1, velocity: 100 }] });
    expect(screen.getByTestId("roll-note-67-0").style.width).toBe("48px");
  });
  it("moves a note when it is dragged to another cell, in time and pitch", () => {
    const notes = [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }];
    const onMoveNote = vi.fn();
    const { onRemoveNote } = renderRoll({ notes, onMoveNote });
    fireEvent.pointerDown(screen.getByTestId("roll-note-60-0"));
    fireEvent.pointerEnter(screen.getByTestId("roll-cell-65-8"));
    fireEvent.pointerUp(screen.getByTestId("roll-cell-65-8"));
    expect(onMoveNote).toHaveBeenCalledWith({ pitch: 60, startBeats: 0 }, { pitch: 65, startBeats: 2 });
    expect(onRemoveNote).not.toHaveBeenCalled();
  });
  it("changes a note's length when its edge is dragged, and not its position", () => {
    const notes = [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }];
    const onResizeNote = vi.fn();
    const onMoveNote = vi.fn();
    const { onRemoveNote } = renderRoll({ notes, onResizeNote, onMoveNote });
    const handle = screen.getByTestId("roll-resize-60-0");
    fireEvent.pointerDown(handle);
    fireEvent.pointerEnter(screen.getByTestId("roll-cell-60-12"));
    fireEvent.pointerUp(handle);
    expect(onResizeNote).toHaveBeenCalledWith(notes[0], 3);
    expect(onMoveNote).not.toHaveBeenCalled();
    expect(onRemoveNote).not.toHaveBeenCalled();
  });
  it("ignores an edge drag that would make the note zero-length", () => {
    const notes = [{ pitch: 60, startBeats: 1, lengthBeats: 2, velocity: 100 }];
    const onResizeNote = vi.fn();
    renderRoll({ notes, onResizeNote });
    fireEvent.pointerDown(screen.getByTestId("roll-resize-60-4"));
    fireEvent.pointerUp(screen.getByTestId("roll-resize-60-4"));
    expect(onResizeNote).not.toHaveBeenCalled();
  });
  it("names its pitches, so a row can be read without counting semitones", () => {
    expect(noteName(60)).toBe("C4");
    expect(noteName(61)).toBe("C#4");
    expect(noteName(48)).toBe("C3");
    renderRoll();
    expect(screen.getByTestId("roll-cell-60-0").getAttribute("aria-label")).toMatch(/C4/);
  });
  it("labels what a press will do, because the cell and the note are the only affordances", () => {
    renderRoll({ notes: [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }] });
    expect(screen.getByTestId("roll-note-60-0").getAttribute("aria-label")).toMatch(/删除|Remove/);
    expect(screen.getByTestId("roll-cell-60-1").getAttribute("aria-label")).toMatch(/写|Add/);
  });
});
describe("the roll and the arrangement's length", () => {
  it("changes the arrangement's length from where the length is felt", () => {
    const { onSetBars } = renderRoll({ beats: 16 });
    expect(screen.getByTestId("roll-bars").textContent).toContain("4");
    fireEvent.click(screen.getByTestId("roll-add-bar"));
    expect(onSetBars).toHaveBeenCalledWith(5);
  });
  it("will not shorten past one bar, because an arrangement of no bars is not an arrangement", () => {
    const { onSetBars } = renderRoll({ beats: 4 });
    fireEvent.click(screen.getByTestId("roll-remove-bar"));
    expect(onSetBars).toHaveBeenCalledWith(1);
  });
  it("leaves the length controls out when nobody can change the length", () => {
    renderRoll({ beats: 8, onSetBars: undefined });
    expect(screen.queryByTestId("roll-add-bar")).toBeNull();
  });
});
describe("a drag across the roll", () => {
  const cell = (pitch: number, step: number) => screen.getByTestId(`roll-cell-${pitch}-${step}`);
  const markOf = (pitch: number, step: number) => screen.getByTestId(`roll-note-${pitch}-${step}`).dataset.selected;
  it("⭐ selects what the rectangle covered, and leaves what it did not alone", () => {
    renderRoll({
      notes: [
        { pitch: 60, startBeats: 0, lengthBeats: 0.25, velocity: 100 },
        { pitch: 62, startBeats: STEP_BEATS, lengthBeats: 0.25, velocity: 100 },
        { pitch: 72, startBeats: 0, lengthBeats: 0.25, velocity: 100 },
      ],
    });
    fireEvent.pointerDown(cell(60, 0));
    fireEvent.pointerEnter(cell(62, 1));
    fireEvent.pointerUp(cell(62, 1));
    expect(markOf(60, 0)).toBe("true");
    expect(markOf(62, 1)).toBe("true");
    expect(markOf(72, 0)).toBe("false");
  });
  it("⭐ removes every selected note, and only those, when Delete is pressed", () => {
    const { onRemoveNote } = renderRoll({
      notes: [
        { pitch: 60, startBeats: 0, lengthBeats: 0.25, velocity: 100 },
        { pitch: 62, startBeats: STEP_BEATS, lengthBeats: 0.25, velocity: 100 },
        { pitch: 72, startBeats: 0, lengthBeats: 0.25, velocity: 100 },
      ],
    });
    fireEvent.pointerDown(cell(60, 0));
    fireEvent.pointerEnter(cell(62, 1));
    fireEvent.pointerUp(cell(62, 1));
    fireEvent.keyDown(cell(60, 0), { key: "Delete" });
    expect(onRemoveNote).toHaveBeenCalledTimes(2);
    const removed = onRemoveNote.mock.calls.map((call) => call[0].pitch).sort((a, b) => a - b);
    expect(removed).toEqual([60, 62]);
  });
});
describe("note virtualization", () => {
  it("⭐ draws only the notes inside the visible window when the piece holds a thousand of them", () => {
    const notes = Array.from({ length: 1000 }, (_, index) => ({ pitch: 60, startBeats: index * STEP_BEATS, lengthBeats: STEP_BEATS, velocity: 100 }));
    renderRoll({ notes, beats: 256 });
    expect(document.querySelectorAll('[data-note="true"]')).toHaveLength(64);
    expect(screen.getByTestId("roll-note-60-63")).toBeTruthy();
    expect(screen.queryByTestId("roll-note-60-64")).toBeNull();
    expect(screen.queryByTestId("roll-note-60-999")).toBeNull();
  });
  it("⭐ keeps a long note that starts left of the window while its length reaches into it", () => {
    const notes = [
      { pitch: 60, startBeats: 150 * STEP_BEATS, lengthBeats: 100, velocity: 100 },
      { pitch: 62, startBeats: 100 * STEP_BEATS, lengthBeats: 1, velocity: 100 },
      { pitch: 64, startBeats: 300 * STEP_BEATS, lengthBeats: 1, velocity: 100 },
      { pitch: 66, startBeats: 200 * STEP_BEATS, lengthBeats: 1, velocity: 100 },
    ];
    renderRoll({ notes, beats: 256 });
    const scroller = document.querySelector(".overflow-x-auto") as HTMLElement;
    Object.defineProperty(scroller, "clientWidth", { value: 50 * 12, configurable: true });
    Object.defineProperty(scroller, "scrollLeft", { value: 200 * 12, configurable: true });
    fireEvent.scroll(scroller);
    expect(screen.getByTestId("roll-note-60-150")).toBeTruthy();
    expect(screen.getByTestId("roll-note-66-200")).toBeTruthy();
    expect(screen.queryByTestId("roll-note-62-100")).toBeNull();
    expect(screen.queryByTestId("roll-note-64-300")).toBeNull();
  });
  it("⭐ still deletes a note that is in the window, so virtualization never changes a gesture", () => {
    const notes = [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }, { pitch: 60, startBeats: 100 * STEP_BEATS, lengthBeats: 1, velocity: 100 }];
    const { onRemoveNote } = renderRoll({ notes, beats: 256 });
    const note = screen.getByTestId("roll-note-60-0");
    fireEvent.pointerDown(note);
    fireEvent.pointerUp(note);
    expect(onRemoveNote).toHaveBeenCalledWith({ pitch: 60, startBeats: 0 });
    expect(screen.queryByTestId("roll-note-60-400")).toBeNull();
  });
});
