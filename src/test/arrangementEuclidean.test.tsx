import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { createArrangementFromTemplate } from "../data/arrangementEdits";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { ArrangementV2 } from "../types/arrangementV2";
const noCapture = async () => ({ ok: false as const, refusal: "unsupported" as const, summary: "no capture here" });
const renderView = (ui: React.ReactElement) => render(<LanguageProvider>{ui}</LanguageProvider>);
describe("the Euclidean generator", () => {
  it("⭐ writes one note per pulse to the selected track", () => {
    const arrangement: ArrangementV2 = createArrangementFromTemplate("blank", "euclid-probe");
    const trackId = arrangement.tracks[0]!.id;
    const before = arrangement.notesByTrack?.[trackId] ?? [];
    const onArrangementChange = vi.fn();
    renderView(
      <ArrangementViewV2 songId="s" capture={noCapture} initialArrangement={arrangement} onArrangementChange={onArrangementChange} />
    );
    fireEvent.pointerDown(screen.getByTestId(`arrangement-header-row-${trackId}`));
    fireEvent.change(screen.getByTestId("arrangement-euclidean-pulses"), { target: { value: "3" } });
    fireEvent.click(screen.getByTestId("arrangement-euclidean"));
    expect(onArrangementChange).toHaveBeenCalled();
    const reported = onArrangementChange.mock.calls.at(-1)![0] as ArrangementV2;
    const written = reported.notesByTrack?.[trackId] ?? [];
    const onsets = new Set(written.map((note) => note.startBeats));
    expect(onsets.has(0)).toBe(true);
    expect(onsets.has(1)).toBe(true);
    expect(written.length).toBeGreaterThan(before.length);
  });
});
