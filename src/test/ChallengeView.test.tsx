import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { ChallengeView } from "../views/ChallengeView";
import { LanguageProvider } from "../i18n/LanguageContext";
vi.mock("../audio/AudioEngine", () => {
  return {
    AudioEngine: vi.fn().mockImplementation(() => ({
      setPattern: vi.fn(),
      setBpm: vi.fn(),
      getBpm: vi.fn(() => 120),
      prepareSampledLanes: vi.fn(() => ({ stoodDown: [], problems: [] })),
      getTrackState: vi.fn(() => undefined),
      getTrackStates: vi.fn(() => []),
      play: vi.fn(),
      pause: vi.fn(),
      stop: vi.fn(),
      destroy: vi.fn(),
    })),
  };
});
describe("ChallengeView with Elo & SuperMemo-2 Spaced Repetition (P6-04)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });
  it("renders Elo ladder rating, rank tier badge, and stats banner", () => {
    render(
      <LanguageProvider>
        <ChallengeView onSelectGenre={vi.fn()} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    expect(screen.getByText("Blind Ear Training Arena")).toBeTruthy();
    expect(screen.getByText("1200")).toBeTruthy();
    const optionButtons = screen.getAllByRole("button").filter((b) =>
      b.className.includes("text-left")
    );
    expect(optionButtons.length).toBe(4);
  });
  it("opens holographic Rank Certificate modal when clicking certificate button", () => {
    render(
      <LanguageProvider>
        <ChallengeView onSelectGenre={vi.fn()} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    const certBtn = screen.getByRole("button", { name: /听力大师段位证书|Rank Certificate/i });
    fireEvent.click(certBtn);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeTruthy();
    expect(screen.getByText(/听力大师声学段位认证|Ear Acumen Rank Certificate/i)).toBeTruthy();
    expect(screen.getByText(/GRV-CERT-/)).toBeTruthy();
    const closeBtns = screen.getAllByRole("button", { name: /关闭|Close/i });
    fireEvent.click(closeBtns[0]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("handles answer selection, updates Elo rating, and displays feedback", () => {
    render(
      <LanguageProvider>
        <ChallengeView onSelectGenre={vi.fn()} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    const optionButtons = screen.getAllByRole("button").filter((b) =>
      b.className.includes("text-left")
    );
    expect(optionButtons.length).toBe(4);
    fireEvent.click(screen.getByRole("button", { name: /Start Listening|Start|试听/i }));
    fireEvent.click(optionButtons[0]);
    expect(screen.getByRole("button", { name: /下一题|Next Question/i })).toBeTruthy();
    const eloBadges = screen.getAllByText(/ELO/i);
    expect(eloBadges.length).toBeGreaterThan(0);
  });
  it("switches difficulty tabs seamlessly", () => {
    render(
      <LanguageProvider>
        <ChallengeView onSelectGenre={vi.fn()} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    const hardTab = screen.getByRole("button", { name: /^Hard$|^硬核/i });
    fireEvent.click(hardTab);
    const optionButtons = screen.getAllByRole("button").filter((b) =>
      b.className.includes("text-left")
    );
    expect(optionButtons.length).toBe(4);
  });
  it("⭐ refuses an answer to a round nobody has heard, and opens once it has been played (finding F11)", () => {
    render(
      <LanguageProvider>
        <ChallengeView onSelectGenre={vi.fn()} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    const options = () => screen.getAllByRole("button").filter((button) => button.className.includes("text-left"));
    expect(options().every((button) => (button as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByTestId("challenge-listen-first")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Start Listening|Start|试听/i }));
    expect(options().some((button) => !(button as HTMLButtonElement).disabled), "an heard round can be answered").toBe(true);
    expect(screen.queryByTestId("challenge-listen-first"), "the explanation is gone once it applies to nothing").toBeNull();
  });
});
