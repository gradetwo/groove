import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { AUDIO_STARTED_KEY, AudioStartGate, audioGateCompleted } from "../components/AudioStartGate";
describe("the audio start gate", () => {
  beforeEach(() => {
    localStorage.clear();
  });
  it("shows on a first visit and remembers the tap", async () => {
    const onStart = vi.fn().mockResolvedValue(undefined);
    render(
      <AudioStartGate onStart={onStart}>
        <div data-testid="app">app</div>
      </AudioStartGate>
    );
    expect(screen.getByTestId("audio-start-gate")).toBeTruthy();
    expect(screen.getByTestId("app")).toBeTruthy();
    fireEvent.click(screen.getByTestId("audio-start-button"));
    await waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId("audio-start-gate")).toBeNull());
    expect(localStorage.getItem(AUDIO_STARTED_KEY)).toBe("1");
    expect(audioGateCompleted()).toBe(true);
  });
  it("stays out of the way once it has been completed", () => {
    localStorage.setItem(AUDIO_STARTED_KEY, "1");
    render(
      <AudioStartGate>
        <div data-testid="app">app</div>
      </AudioStartGate>
    );
    expect(screen.queryByTestId("audio-start-gate")).toBeNull();
    expect(screen.getByTestId("app")).toBeTruthy();
  });
  it("stays with the reason and a retry when the work behind the button fails", async () => {
    const onStart = vi.fn().mockRejectedValue(new Error("no audio here"));
    render(
      <AudioStartGate onStart={onStart}>
        <div data-testid="app">app</div>
      </AudioStartGate>
    );
    fireEvent.click(screen.getByTestId("audio-start-button"));
    await waitFor(() => expect(screen.getByTestId("audio-start-error")).toBeTruthy());
    expect(screen.getByTestId("audio-start-gate")).toBeTruthy();
    expect(screen.getByTestId("audio-start-retry")).toBeTruthy();
    expect(screen.getByTestId("app")).toBeTruthy();
    onStart.mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByTestId("audio-start-retry"));
    await waitFor(() => expect(screen.queryByTestId("audio-start-gate")).toBeNull());
  });
  it("⭐ lets the page through when its backdrop is clicked — the gate is not a wall", async () => {
    const onStart = vi.fn().mockResolvedValue(undefined);
    render(
      <AudioStartGate onStart={onStart}>
        <div data-testid="app">app</div>
      </AudioStartGate>
    );
    fireEvent.click(screen.getByTestId("audio-start-gate"));
    await waitFor(() => expect(screen.queryByTestId("audio-start-gate")).toBeNull());
    expect(onStart).not.toHaveBeenCalled();
  });
  it("⭐ and clicking inside its card does not dismiss it", async () => {
    const onStart = vi.fn().mockResolvedValue(undefined);
    render(
      <AudioStartGate onStart={onStart}>
        <div data-testid="app">app</div>
      </AudioStartGate>
    );
    fireEvent.click(screen.getByText("GROOVE", { exact: false }).closest(".gate-card")!);
    expect(screen.getByTestId("audio-start-gate")).toBeTruthy();
  });
});
