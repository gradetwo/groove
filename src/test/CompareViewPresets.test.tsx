import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { CompareView } from "../views/CompareView";
import { LanguageProvider } from "../i18n/LanguageContext";
import { loadGenre } from "../data/index/loader";
import type { Genre } from "../types/genre";
vi.mock("../audio/AudioEngine", () => ({
  AudioEngine: vi.fn().mockImplementation(() => ({
    setPattern: vi.fn(),
    setBpm: vi.fn(),
    getBpm: vi.fn(() => 120),
    setSwing: vi.fn(),
    setTimeSignature: vi.fn(),
    setResolution: vi.fn(),
    setTrackState: vi.fn(),
    getAnalyser: vi.fn(() => null),
    prepareSampledLanes: vi.fn(() => ({ stoodDown: [], problems: [] })),
    getTrackState: vi.fn(() => undefined),
    getTrackStates: vi.fn(() => []),
    play: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn(),
    destroy: vi.fn(),
    getIsPlaying: vi.fn(() => false),
  })),
}));
const ASYNC_TIMEOUT = 10000;
const TEST_TIMEOUT = 40000;
async function initialPair(): Promise<Genre[]> {
  const a = await loadGenre("chicago-house");
  const b = await loadGenre("detroit-techno");
  return [a!, b!];
}
describe("CompareView classic matchup presets (click path)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it("swaps the compared pair when clicking 'Nu-Disco vs Funk'", async () => {
    const pair = await initialPair();
    render(
      <LanguageProvider>
        <CompareView initialGenres={pair} onSelectGenre={vi.fn()} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    const presetButton = await screen.findByRole("button", { name: /Nu-Disco 对决 Funk|Nu-Disco vs Funk/i }, { timeout: ASYNC_TIMEOUT });
    fireEvent.click(presetButton);
    await waitFor(
      () => {
        expect(screen.getAllByText(/Nu-Disco House/i).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/^Funk$/i).length).toBeGreaterThan(0);
      },
      { timeout: ASYNC_TIMEOUT }
    );
    await waitFor(
      () => {
        expect(screen.queryByText(/Chicago House/i)).toBeNull();
      },
      { timeout: ASYNC_TIMEOUT }
    );
  }, TEST_TIMEOUT);
  it("swaps the compared pair when clicking 'Synthwave vs Industrial Techno'", async () => {
    const pair = await initialPair();
    render(
      <LanguageProvider>
        <CompareView initialGenres={pair} onSelectGenre={vi.fn()} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    const presetButton = await screen.findByRole("button", { name: /Synthwave 对决 Industrial Techno|Synthwave vs Industrial Techno/i }, { timeout: ASYNC_TIMEOUT });
    fireEvent.click(presetButton);
    await waitFor(
      () => {
        expect(screen.getAllByText(/^Synthwave$/i).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Industrial Techno/i).length).toBeGreaterThan(0);
      },
      { timeout: ASYNC_TIMEOUT }
    );
  }, TEST_TIMEOUT);
  it("keeps working for a preset whose ids were already correct", async () => {
    const pair = await initialPair();
    render(
      <LanguageProvider>
        <CompareView initialGenres={pair} onSelectGenre={vi.fn()} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    const presetButton = await screen.findByRole("button", { name: /House 对决 Techno|House vs Techno/i }, { timeout: ASYNC_TIMEOUT });
    fireEvent.click(presetButton);
    await waitFor(
      () => {
        expect(screen.getAllByText(/Chicago House/i).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Detroit Techno/i).length).toBeGreaterThan(0);
      },
      { timeout: ASYNC_TIMEOUT }
    );
  }, TEST_TIMEOUT);
  it("renders every preset as an enabled, clickable button", async () => {
    const pair = await initialPair();
    render(
      <LanguageProvider>
        <CompareView initialGenres={pair} onSelectGenre={vi.fn()} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    const presets = await screen.findAllByRole("button", { name: /对决|vs/i }, { timeout: ASYNC_TIMEOUT });
    expect(presets.length).toBeGreaterThanOrEqual(3);
    for (const button of presets) {
      expect((button as HTMLButtonElement).disabled).toBe(false);
    }
    expect(within(document.body).getByText(/经典预设对比|Presets/i)).toBeTruthy();
  }, TEST_TIMEOUT);
});
describe("CompareView same-origin (lineage) comparison (N-06)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it("offers the lineage of the compared genre and adds a relative on click", async () => {
    const pair = await initialPair();
    render(
      <LanguageProvider>
        <CompareView initialGenres={pair} onSelectGenre={vi.fn()} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    const lineageRow = await screen.findByText(/Same origin|同源对比/i, {}, { timeout: ASYNC_TIMEOUT });
    expect(lineageRow).toBeTruthy();
    const discoChip = await screen.findByRole(
      "button",
      { name: (name: string) => /^(from|源自)\s*Disco$/i.test(name.trim()) },
      { timeout: ASYNC_TIMEOUT }
    );
    expect((discoChip as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(discoChip);
    await waitFor(
      () => {
        expect(screen.getAllByText(/^Disco$/i).length).toBeGreaterThan(0);
        expect(screen.getAllByText(/Chicago House/i).length).toBeGreaterThan(0);
      },
      { timeout: ASYNC_TIMEOUT }
    );
  }, TEST_TIMEOUT);
});
describe("CompareView genre artwork", () => {
  it("gives each compared genre its own cover", async () => {
    const pair = await initialPair();
    render(
      <LanguageProvider>
        <CompareView initialGenres={pair} onSelectGenre={vi.fn()} onOpenStudio={vi.fn()} />
      </LanguageProvider>
    );
    const covers = await screen.findAllByTestId(/^compare-cover-/, {}, { timeout: ASYNC_TIMEOUT });
    expect(covers.length).toBeGreaterThanOrEqual(2);
    for (const cover of covers) {
      expect(cover.getAttribute("src")).toMatch(/^\/covers\/(_thumbs\/)?(default|[a-zA-Z]+)\//);
    }
  }, TEST_TIMEOUT);
});
