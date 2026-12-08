import { describe, expect, it } from "vitest";
import { render, waitFor } from "@testing-library/react";
import React from "react";
import { ScoreV2 } from "../components/arrangement/ScoreV2";
import { LanguageProvider } from "../i18n/LanguageContext";
import { PERCUSSION_VOICE_ORDER } from "../components/arrangement/percussionStaff";
import type { NoteEvent } from "../types/arrangementV2";
const note = (pitch: number, startBeats: number, lengthBeats = 0.25): NoteEvent => ({ pitch, startBeats, lengthBeats, velocity: 100 });
const DRUM_BAR: NoteEvent[] = [
  ...[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((beats) => note(42, beats)),
  note(36, 0),
  note(38, 3.75),
];
const PITCHED_BAR: NoteEvent[] = [note(84, 0), note(84, 0.25), note(88, 0.5), note(84, 0.75)];
interface Recorder { notes: Array<{ isRest: () => boolean; getKeys: () => string[] }>; directions: WeakMap<object, number[]>; restore: () => void; }
async function recordStemDirections(): Promise<Recorder> {
  const { StaveNote } = await import("vexflow/core");
  type StemNote = { setStemDirection: (direction: number) => unknown };
  const prototype = StaveNote.prototype as unknown as StemNote;
  const original = prototype.setStemDirection;
  const directions = new WeakMap<object, number[]>();
  const notes: Recorder["notes"] = [];
  prototype.setStemDirection = function patched(this: object, direction: number) {
    const recorded = directions.get(this);
    if (recorded) recorded.push(direction);
    else {
      directions.set(this, [direction]);
      notes.push(this as Recorder["notes"][number]);
    }
    return original.call(this, direction);
  };
  return {
    notes,
    directions,
    restore: () => {
      prototype.setStemDirection = original;
    },
  };
}
async function withFontLoading<T>(body: () => Promise<T>): Promise<T> {
  const globalScope = globalThis as { FontFace?: unknown };
  const documentScope = document as unknown as { fonts?: { add: (font: unknown) => void } };
  const originalFontFace = globalScope.FontFace;
  const originalFonts = documentScope.fonts;
  globalScope.FontFace = class {
    load() {
      return Promise.resolve(this);
    }
  };
  documentScope.fonts = { add: () => undefined };
  try {
    return await body();
  } finally {
    globalScope.FontFace = originalFontFace;
    documentScope.fonts = originalFonts;
  }
}
async function renderAndRecord(notes: NoteEvent[], kind?: "drumkit") {
  const recorder = await recordStemDirections();
  try {
    const { container } = render(
      <LanguageProvider>
        <ScoreV2 notes={notes} bars={1} width={900} kind={kind} />
      </LanguageProvider>
    );
    await waitFor(
      () => {
        expect(container.querySelector("[data-testid=score-canvas] svg")).toBeTruthy();
      },
      { timeout: 20000 }
    );
    expect(container.querySelector("[data-testid=score-problem]")).toBeNull();
  } catch (error) {
    recorder.restore();
    throw error;
  }
  return recorder;
}
const finalDirection = (recorder: Recorder, item: object) => recorder.directions.get(item)!.at(-1);
const firstDirection = (recorder: Recorder, item: object) => recorder.directions.get(item)![0];
describe("a drum staff's stems survive beaming", () => {
  it("keeps every voice's stems pointing the way PERCUSSION_VOICE_ORDER says, after Beam.generateBeams", async () => {
    await withFontLoading(async () => {
      const recorder = await renderAndRecord(DRUM_BAR, "drumkit");
      try {
        const written = recorder.notes.filter((item) => !item.isRest());
        const cymbals = written.filter((item) => item.getKeys().every((key) => key.endsWith("/x2")));
        const drums = written.filter((item) => item.getKeys().every((key) => !key.endsWith("/x2")));
        expect(cymbals).toHaveLength(8);
        expect(drums).toHaveLength(2);
        const up = PERCUSSION_VOICE_ORDER.find((order) => order.voice === 1)!.stems === "up" ? 1 : -1;
        const down = PERCUSSION_VOICE_ORDER.find((order) => order.voice === 2)!.stems === "up" ? 1 : -1;
        expect(up).toBe(1);
        expect(down).toBe(-1);
        for (const item of cymbals) expect(finalDirection(recorder, item), item.getKeys().join("+")).toBe(up);
        for (const item of drums) expect(finalDirection(recorder, item), item.getKeys().join("+")).toBe(down);
      } finally {
        recorder.restore();
      }
    });
  });
  it("leaves the pitched stave to VexFlow's own choice, which the drum options must never reach", async () => {
    await withFontLoading(async () => {
      const recorder = await renderAndRecord(PITCHED_BAR);
      try {
        const written = recorder.notes.filter((item) => !item.isRest());
        expect(written.length).toBeGreaterThan(1);
        expect(written.some((item) => firstDirection(recorder, item) === 1)).toBe(true);
        for (const item of written) expect(finalDirection(recorder, item), item.getKeys().join("+")).toBe(-1);
      } finally {
        recorder.restore();
      }
    });
  });
});
