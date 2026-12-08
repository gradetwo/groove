import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import React from "react";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { LanguageProvider } from "../i18n/LanguageContext";
const noCapture = () => new Promise<never>(() => undefined);
const playerStub = () => ({
  play: vi.fn(async () => ({ planned: 0 })),
  pause: vi.fn(() => 0),
  audition: vi.fn(async (_request: { assetId: string; midi: number; trackId?: string; gainDb?: number }) => ({ ok: true as const, ratio: 1, samplePath: "piano.wav" })),
  releaseNote: vi.fn((_request: { trackId?: string; midi: number }) => 1),
  stop: vi.fn(() => 0),
});
const openRoll = (player: ReturnType<typeof playerStub>) => {
  localStorage.setItem("groove_language", "en");
  render(
    <LanguageProvider>
      <ArrangementViewV2 songId="s" capture={noCapture} player={player as never} />
    </LanguageProvider>
  );
  fireEvent.click(screen.getByRole("button", { name: "Create" }));
  fireEvent.click(screen.getAllByRole("button", { name: "+ Sampler" })[0]!);
  expect(screen.getByTestId("piano-roll-v2")).toBeDefined();
};
describe("⭐ a note written in the roll is sounded by the view", () => {
  beforeEach(() => {
    localStorage.clear();
  });
  it("asks the player to audition the pitch that was written, one preview at a time", () => {
    const player = playerStub();
    openRoll(player);
    for (const step of [2, 6]) {
      const cell = screen.getByTestId(`roll-cell-62-${step}`);
      fireEvent.pointerDown(cell);
      fireEvent.pointerUp(cell);
    }
    expect(player.audition).toHaveBeenCalledTimes(2);
    const requests = player.audition.mock.calls.map((call) => call[0] as { midi: number; assetId: string; trackId: string });
    expect(requests.map((request) => request.midi)).toEqual([62, 62]);
    expect(requests[0]!.assetId).toBeTruthy();
    expect(requests[0]!.trackId).toBeTruthy();
    expect(player.releaseNote).toHaveBeenCalledTimes(1);
  });
  it("starts the transport on Space and removes the note it wrote on Delete", async () => {
    const player = playerStub();
    openRoll(player);
    const cell = screen.getByTestId("roll-cell-60-0");
    fireEvent.keyDown(cell, { key: " ", code: "Space" });
    await waitFor(() => expect(player.play).toHaveBeenCalledTimes(1));
    fireEvent.pointerDown(cell);
    fireEvent.pointerUp(cell);
    expect(screen.getByTestId("roll-note-60-0")).toBeDefined();
    fireEvent.keyDown(cell, { key: "Delete" });
    expect(screen.queryByTestId("roll-note-60-0")).toBeNull();
  });
  it("⭐ writes the note's velocity onto the note, so the value is visible rather than only settable", () => {
    const player = playerStub();
    openRoll(player);
    const cell = screen.getByTestId("roll-cell-60-0");
    fireEvent.pointerDown(cell);
    fireEvent.pointerUp(cell);
    const note = screen.getByTestId("roll-note-60-0");
    const slider = screen.getByTestId("roll-velocity-value").textContent ?? "";
    expect(note.getAttribute("data-velocity")).toBe(slider);
    expect(Number(note.getAttribute("data-velocity"))).toBeGreaterThan(0);
  });
  it("⭐ does not take Space or Delete from a text field inside the roll", async () => {
    const player = playerStub();
    openRoll(player);
    const cell = screen.getByTestId("roll-cell-60-0");
    fireEvent.pointerDown(cell);
    fireEvent.pointerUp(cell);
    expect(screen.getByTestId("roll-note-60-0")).toBeDefined();
    const length = screen.getByLabelText(/长度|Length/);
    fireEvent.keyDown(length, { key: " ", code: "Space" });
    fireEvent.keyDown(length, { key: "Delete" });
    expect(player.play).not.toHaveBeenCalled();
    expect(screen.getByTestId("roll-note-60-0")).toBeDefined();
  });
});
