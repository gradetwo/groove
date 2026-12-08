import { beforeAll, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { LanguageProvider } from "../i18n/LanguageContext";
import { useArrangementFileActions } from "../features/arrangement/useArrangementFileActions";
import type { ArrangementV2 } from "../types/arrangementV2";
const shownTrackEmpty = {
  bpm: 137,
  notesByTrack: { a: [], b: [{ pitch: 67, startBeats: 0, lengthBeats: 1, velocity: 90 }] },
  tracks: [{ id: "a", name: "Empty, Track0", kind: "sampler" }, { id: "b", name: "Bass", kind: "synth" }],
} as unknown as ArrangementV2;
beforeAll(() => {
  Object.assign(URL, {
    createObjectURL: () => "blob:stub",
    revokeObjectURL: () => undefined,
  });
});
describe("the logic export guard", () => {
  it("⭐ exports when the track on screen is empty but another one is not", async () => {
    const { result } = renderHook(
      () =>
        useArrangementFileActions({ arrangement: shownTrackEmpty, onArrangement: vi.fn(), scoreNotes: [], scoreBars: 1, scoreTitle: "Song" }),
      { wrapper: LanguageProvider }
    );
    result.current.exportLogic();
    await waitFor(() => expect(result.current.report ?? "").toContain("logicx.zip"));
  });
});
