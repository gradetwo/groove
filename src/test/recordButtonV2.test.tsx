import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import React from "react";
import { RecordButtonV2, type RecordButtonV2Props } from "../components/arrangement/RecordButtonV2";
import { LanguageProvider } from "../i18n/LanguageContext";
const renderButton = (ui: React.ReactElement) => {
  localStorage.setItem("groove_language", "en");
  return render(<LanguageProvider>{ui}</LanguageProvider>);
};
describe("RecordButtonV2", () => {
  it("shows the refusal's own sentence, without rewording it", async () => {
    const summary = "The browser would not provide a recording stream — a device may be missing, busy, or blocked by a policy on this machine.";
    renderButton(<RecordButtonV2 capture={vi.fn(async () => ({ ok: false as const, refusal: "unavailable" as const, summary }))} />);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByTestId("record-refusal").textContent).toBe(summary));
  });
  it("shows nothing when the capture worked, and does not keep a stale refusal on screen", async () => {
    const capture = vi.fn(async () => ({ ok: false as const, refusal: "no-device" as const, summary: "No recording device was found." }));
    const { rerender } = renderButton(<RecordButtonV2 capture={capture} />);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByTestId("record-refusal")).toBeDefined());
    rerender(
      <LanguageProvider>
        <RecordButtonV2 capture={vi.fn(async () => ({ ok: true as const, reference: "take-1", planned: { take: { id: "take-1", recordedAt: 1, source: "audio" as const } } }))} />
      </LanguageProvider>
    );
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("button").textContent).not.toBe("Recording…"));
    expect(screen.queryByTestId("record-refusal")).toBeNull();
  });
  it("disables itself while a capture is running, so one press is one recording", async () => {
    let release: ((outcome: Awaited<ReturnType<RecordButtonV2Props["capture"]>>) => void) | undefined;
    const capture = vi.fn(
      () =>
        new Promise<Awaited<ReturnType<RecordButtonV2Props["capture"]>>>((resolve) => {
          release = resolve;
        })
    );
    renderButton(<RecordButtonV2 capture={capture} />);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("button").textContent).toBe("Recording…"));
    expect(screen.getByRole("button")).toHaveProperty("disabled", true);
    release?.({ ok: true, reference: "take-1", planned: { take: { id: "take-1", recordedAt: 1, source: "audio" } } });
    await waitFor(() => expect(screen.getByRole("button").textContent).toBe("Record"));
  });
  it("hands the take that was recorded to its caller, which is how it reaches a track", async () => {
    const onTake = vi.fn();
    const planned = { take: { id: "take-7", recordedAt: 7, source: "audio" as const } };
    renderButton(<RecordButtonV2 capture={vi.fn(async () => ({ ok: true as const, reference: "take-7", planned }))} onTake={onTake} />);
    fireEvent.click(screen.getByRole("button", { name: /record/i }));
    await waitFor(() => expect(onTake).toHaveBeenCalledWith(planned));
  });
  it("does not report a take when the capture was refused, because there is none", async () => {
    const onTake = vi.fn();
    renderButton(
      <RecordButtonV2 capture={vi.fn(async () => ({ ok: false as const, refusal: "permission-denied" as const, summary: "Permission denied." }))} onTake={onTake} />
    );
    fireEvent.click(screen.getByRole("button", { name: /record/i }));
    await waitFor(() => expect(screen.getByTestId("record-refusal")).toBeDefined());
    expect(onTake).not.toHaveBeenCalled();
  });
});
