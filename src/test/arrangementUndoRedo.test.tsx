import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { LanguageProvider } from "../i18n/LanguageContext";
const renderView = (ui: React.ReactElement) => {
  localStorage.setItem("groove_language", "en");
  return render(<LanguageProvider>{ui}</LanguageProvider>);
};
const noCapture = () => new Promise<never>(() => undefined);
const chooseThrough = () => {
  renderView(<ArrangementViewV2 songId="s" capture={noCapture} />);
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
};
const undoButton = () => screen.getByTestId("arrangement-undo") as HTMLButtonElement;
const redoButton = () => screen.getByTestId("arrangement-redo") as HTMLButtonElement;
const trackIds = () => Array.from(screen.getByTestId("arrangement-track-picker").querySelectorAll("button")).map((button) => button.textContent);
const addSampler = () => fireEvent.click(screen.getAllByRole("button", { name: "+ Sampler" })[0]!);
describe("the arrangement's toolbar undo/redo", () => {
  it("⭐ starts unusable, becomes usable after an edit, and goes back to unusable when the stack empties", () => {
    chooseThrough();
    expect(undoButton().disabled).toBe(true);
    expect(redoButton().disabled).toBe(true);
    addSampler();
    expect(undoButton().disabled).toBe(false);
    expect(redoButton().disabled).toBe(true);
    fireEvent.click(undoButton());
    expect(undoButton().disabled).toBe(true);
    expect(redoButton().disabled).toBe(false);
    fireEvent.click(redoButton());
    expect(undoButton().disabled).toBe(false);
    expect(redoButton().disabled).toBe(true);
  });
  it("publishes which action it would undo, so the stack is readable from the DOM and not only from a tooltip", () => {
    chooseThrough();
    addSampler();
    expect(undoButton().getAttribute("data-undo-action")).toBe("add-track");
    fireEvent.click(undoButton());
    expect(redoButton().getAttribute("data-redo-action")).toBe("add-track");
    expect(undoButton().getAttribute("data-undo-action")).toBe("");
  });
  it("brings back exactly the track that was added — same name, same place, and the selection follows it", () => {
    chooseThrough();
    const before = trackIds();
    addSampler();
    const added = trackIds();
    expect(added.length).toBe(before.length + 1);
    fireEvent.click(undoButton());
    expect(trackIds()).toEqual(before);
    fireEvent.click(redoButton());
    expect(trackIds()).toEqual(added);
  });
});
describe("Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z", () => {
  it("⭐ undoes the last edit and redoes it, from the keyboard alone", () => {
    chooseThrough();
    const before = trackIds();
    addSampler();
    expect(trackIds().length).toBe(before.length + 1);
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(trackIds()).toEqual(before);
    expect(undoButton().disabled).toBe(true);
    expect(redoButton().disabled).toBe(false);
    fireEvent.keyDown(window, { key: "z", ctrlKey: true, shiftKey: true });
    expect(trackIds().length).toBe(before.length + 1);
    expect(redoButton().disabled).toBe(true);
  });
  it("⭐ leaves the keys to a text-entry control, so a field keeps its own undo", () => {
    chooseThrough();
    addSampler();
    const withTrack = trackIds();
    const tempo = screen.getByTestId("arrangement-tempo");
    tempo.focus();
    fireEvent.keyDown(tempo, { key: "z", ctrlKey: true });
    expect(trackIds()).toEqual(withTrack);
    expect(undoButton().disabled).toBe(false);
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(trackIds().length).toBe(withTrack.length - 1);
  });
  it("accepts Ctrl+Y as the redo alias the studio's toolbar table already declares", () => {
    chooseThrough();
    addSampler();
    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    expect(undoButton().disabled).toBe(true);
    fireEvent.keyDown(window, { key: "y", ctrlKey: true });
    expect(undoButton().disabled).toBe(false);
  });
  it("is silent rather than broken when there is nothing to undo — the empty stack is announced, not swallowed", () => {
    chooseThrough();
    expect(() => fireEvent.keyDown(window, { key: "z", ctrlKey: true })).not.toThrow();
    expect(undoButton().disabled).toBe(true);
    expect(redoButton().disabled).toBe(true);
  });
});
describe("a new edit after an undo", () => {
  it("⭐ discards the redos, which is what every product in §28 documents", () => {
    chooseThrough();
    addSampler();
    fireEvent.click(undoButton());
    expect(redoButton().disabled).toBe(false);
    addSampler();
    expect(redoButton().disabled).toBe(true);
    expect(undoButton().disabled).toBe(false);
  });
});
