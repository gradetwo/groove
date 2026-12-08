import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import React from "react";
import { ArrangementLaneV2 } from "../components/arrangement/ArrangementLaneV2";
import { LanguageProvider } from "../i18n/LanguageContext";
import { addTrackNote, createArrangement, moveTrackNote, setTrackNoteLength } from "../data/arrangementEdits";
describe("the arrangement miniature's note elements", () => {
  const lane = (arrangement: ReturnType<typeof createArrangement>) => (
    <LanguageProvider>
      <ArrangementLaneV2 arrangement={arrangement} pixelsPerBar={40} />
    </LanguageProvider>
  );
  it("⭐ keeps the same note elements when one note is written to the same track", () => {
    const before = createArrangement("miniature-identity");
    const trackId = before.tracks[0]!.id;
    const { container, rerender } = render(lane(before));
    const miniature = container.querySelector("[data-testid^='arrangement-miniature-']");
    expect(miniature, "a track with starter notes draws a miniature").toBeTruthy();
    const drawnBefore = [...miniature!.querySelectorAll("[data-miniature='note']")];
    expect(drawnBefore.length, "the starter content gives the miniature notes to draw").toBeGreaterThan(1);
    const after = addTrackNote(before, trackId, { pitch: 72, startBeats: 0.25, lengthBeats: 0.25, velocity: 90 });
    rerender(lane(after));
    const survived = drawnBefore.filter((element) => element.isConnected).length;
    expect(
      survived,
      `every miniature note element drawn before the edit must still be the one on screen; ${drawnBefore.length - survived} of ${drawnBefore.length} were replaced`
    ).toBe(drawnBefore.length);
  });
  it("⭐ replaces only the moved note when one note is dragged, whatever the array order does", () => {
    const before = createArrangement("miniature-move");
    const trackId = before.tracks[0]!.id;
    const { container, rerender } = render(lane(before));
    const miniature = container.querySelector("[data-testid^='arrangement-miniature-']")!;
    const drawnBefore = [...miniature.querySelectorAll("[data-miniature='note']")];
    expect(drawnBefore.length, "the starter content gives the miniature notes to draw").toBeGreaterThan(1);
    const first = before.notesByTrack![trackId]![0]!;
    const moved = moveTrackNote(before, trackId, { pitch: first.pitch, startBeats: first.startBeats }, { pitch: first.pitch, startBeats: first.startBeats + 1 });
    rerender(lane(moved));
    const survived = drawnBefore.filter((element) => element.isConnected).length;
    const replaced = drawnBefore.length - survived;
    expect(
      replaced,
      `dragging one note replaced ${replaced} of ${drawnBefore.length} miniature elements; only the moved note may be replaced`
    ).toBeLessThanOrEqual(1);
  });
  it("⭐ keeps the same elements when one note is resized, because its identity did not change", () => {
    const before = createArrangement("miniature-resize");
    const trackId = before.tracks[0]!.id;
    const { container, rerender } = render(lane(before));
    const miniature = container.querySelector("[data-testid^='arrangement-miniature-']")!;
    const drawnBefore = [...miniature.querySelectorAll("[data-miniature='note']")];
    expect(drawnBefore.length).toBeGreaterThan(1);
    const first = before.notesByTrack![trackId]![0]!;
    const resized = setTrackNoteLength(before, trackId, { pitch: first.pitch, startBeats: first.startBeats }, 3);
    rerender(lane(resized));
    const replaced = drawnBefore.length - drawnBefore.filter((element) => element.isConnected).length;
    expect(replaced, `resizing one note replaced ${replaced} of ${drawnBefore.length} miniature elements`).toBe(0);
  });
});
