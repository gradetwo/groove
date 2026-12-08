import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { LanguageProvider } from "../i18n/LanguageContext";
const noCapture = async () => ({ ok: false as const, refusal: "unsupported" as const, summary: "no capture here" });
const renderView = (ui: React.ReactElement) => render(<LanguageProvider>{ui}</LanguageProvider>);
describe("the wait before the transport", () => {
  it("⭐ appears while the preparation is in flight, and goes when it answers", async () => {
    let release!: (value: { planned: number }) => void;
    const play = vi.fn(() => new Promise<{ planned: number }>((resolve) => { release = resolve; }));
    renderView(<ArrangementViewV2 songId="s" capture={noCapture} player={{ play, pause: vi.fn(() => 0) }} />);
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    fireEvent.click(screen.getByRole("button", { name: /Play/ }));
    await waitFor(() => expect(screen.getByTestId("arrangement-preparing")).toBeTruthy());
    expect(screen.getByTestId("arrangement-preparing").textContent?.trim().length ?? 0).toBeGreaterThan(0);
    release({ planned: 0 });
    await waitFor(() => expect(screen.queryByTestId("arrangement-preparing")).toBeNull());
  });
});
