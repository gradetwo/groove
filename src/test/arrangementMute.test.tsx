import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { createArrangementFromTemplate } from "../data/arrangementEdits";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { ArrangementV2 } from "../types/arrangementV2";
const noCapture = async () => ({ ok: false as const, refusal: "unsupported" as const, summary: "no capture here" });
const renderView = (ui: React.ReactElement) => render(<LanguageProvider>{ui}</LanguageProvider>);
const seeded = (): ArrangementV2 => {
  const base = createArrangementFromTemplate("blank", "mute-probe");
  const arrangement = base.tracks.length > 0 ? base : base;
  return arrangement;
};
describe("the track header's mute control", () => {
  it("⭐ mirrors the track's own flag, and presses through to an edit", async () => {
    const arrangement = seeded();
    const trackId = arrangement.tracks[0]!.id;
    const onArrangementChange = vi.fn();
    renderView(
      <ArrangementViewV2 songId="s" capture={noCapture} initialArrangement={arrangement} onArrangementChange={onArrangementChange} />
    );
    const button = await screen.findByTestId(`track-mute-${trackId}-header`);
    expect(button.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(button);
    expect(onArrangementChange).toHaveBeenCalled();
    const reported = onArrangementChange.mock.calls.at(-1)![0] as ArrangementV2;
    expect(reported.tracks.find((track) => track.id === trackId)?.muted).toBe(true);
  });
});
