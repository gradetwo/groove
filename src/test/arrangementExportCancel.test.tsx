import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { ArrangementFileEntriesV2 } from "../components/arrangement/ArrangementFileEntriesV2";
import { LanguageProvider } from "../i18n/LanguageContext";
const entries = (extra: Record<string, unknown>) =>
  render(
    <LanguageProvider>
      <ArrangementFileEntriesV2 onExportMidi={vi.fn()} onExportAls={vi.fn()} onExportGroove={vi.fn()} onExportWav={vi.fn()} onExportMp3={vi.fn()} onExportStems={vi.fn()} onImportFile={vi.fn()} {...extra} />
    </LanguageProvider>
  );
describe("the export's own state", () => {
  it("⭐ shows the renderer's own fraction, and shows nothing when there is no measurement", () => {
    const { rerender } = entries({ exportingKind: "export", exportProgress: { fraction: 0.42, elapsedSec: 90 } });
    const label = screen.getByTestId("arrangement-export-progress").textContent ?? "";
    expect(label).toContain("42%");
    expect(label).toMatch(/2:0\d|1:5\d|2:1\d/);
    rerender(
      <LanguageProvider>
        <ArrangementFileEntriesV2 onExportMidi={vi.fn()} onExportAls={vi.fn()} onExportGroove={vi.fn()} onExportWav={vi.fn()} onExportMp3={vi.fn()} onExportStems={vi.fn()} onImportFile={vi.fn()} exportingKind="export" />
      </LanguageProvider>
    );
    expect(screen.getByTestId("arrangement-export-progress").textContent).not.toMatch(/%/);
  });
  it("⭐ says nothing while idle, and offers a cancel while an export runs", () => {
    entries({});
    expect(screen.queryByTestId("arrangement-export-progress")).toBeNull();
    expect(screen.queryByTestId("arrangement-export-cancel")).toBeNull();
  });
  it("⭐ shows the wait and passes the cancel through", () => {
    const onCancelExport = vi.fn();
    entries({ exportingKind: "export", onCancelExport });
    expect(screen.getByTestId("arrangement-export-progress").textContent?.trim().length ?? 0).toBeGreaterThan(0);
    fireEvent.click(screen.getByTestId("arrangement-export-cancel"));
    expect(onCancelExport).toHaveBeenCalledTimes(1);
  });
  it("⭐ keeps saying it is stopping, and takes the cancel away, until the renderer is actually free (finding L01)", () => {
    entries({ exportingKind: "export", exportProgress: { fraction: 0.4, elapsedSec: 10 }, exportStopping: true });
    const label = screen.getByTestId("arrangement-export-progress").textContent ?? "";
    expect(label, "it says it is stopping").toMatch(/Stopping/i);
    expect(label, "and the abandoned result's percentage is gone").not.toMatch(/%/);
    expect(screen.queryByTestId("arrangement-export-cancel"), "there is nothing left to cancel").toBeNull();
    // ⭐ The settling case — no exporting kind and no stopping flag — is the "says nothing while idle" case above, which
    // renders into a fresh container. Asserting it here would query this container's earlier render instead of a new one.
  });
});
