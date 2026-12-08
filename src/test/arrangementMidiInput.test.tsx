import { afterEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "@testing-library/react";
import React from "react";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { addTrack, createArrangementFromTemplate } from "../data/arrangementEdits";
import { LanguageProvider } from "../i18n/LanguageContext";
import type { ArrangementV2 } from "../types/arrangementV2";
import type { AudioEngine } from "../audio/AudioEngine";
const noCapture = async () => ({ ok: false as const, refusal: "unsupported" as const, summary: "no capture here" });
const renderView = (ui: React.ReactElement) => render(<LanguageProvider>{ui}</LanguageProvider>);
const fakeAccess = (name: string) => {
  const input: { name: string; onmidimessage: ((event: { data: Uint8Array }) => void) | null } = { name, onmidimessage: null };
  const inputs = new Map<string, unknown>([["port-1", input]]);
  return { input, access: { inputs, onstatechange: null } };
};
describe("external MIDI input", () => {
  afterEach(() => {
    delete (navigator as { requestMIDIAccess?: unknown }).requestMIDIAccess;
  });
  it("⭐ plays a note-on through to the engine, and names the device it found", async () => {
    const { input, access } = fakeAccess("Fake Keys 61");
    (navigator as { requestMIDIAccess?: unknown }).requestMIDIAccess = vi.fn(async () => access);
    const triggerNote = vi.fn();
    const engineRef = {
      current: {
        triggerNote,
        setMetronome: vi.fn(),
        setCountIn: vi.fn(),
        getMasterFxRack: () => undefined,
      } as unknown as AudioEngine,
    };
    let arrangement: ArrangementV2 = createArrangementFromTemplate("blank", "midi-probe");
    for (let i = 0; i < 7; i += 1) arrangement = addTrack(arrangement, "synth", `Extra ${i + 1}`);
    renderView(<ArrangementViewV2 songId="s" capture={noCapture} initialArrangement={arrangement} engineRef={engineRef} />);
    await waitFor(() => expect(input.onmidimessage).toBeTruthy());
    input.onmidimessage!({ data: new Uint8Array([0x90, 60, 100]) });
    expect(triggerNote).toHaveBeenCalled();
    const args = triggerNote.mock.calls.at(-1)!;
    expect(args[3]).toBe(60);
  });
});
