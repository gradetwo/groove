import { describe, it, expect } from "vitest";
import { playPolySynthNote, DEFAULT_SYNTH_PRESETS, DEFAULT_KEY_TRACK_DEPTH, KEY_TRACK_REFERENCE_MIDI, midiToFreq } from "../audio/PolySynth";
import { FakeOfflineAudioContext, installFakeOfflineAudioContext } from "./helpers/fakeAudio";
const cutoffFor = (preset: (typeof DEFAULT_SYNTH_PRESETS)[string], midi: number): number => {
  const restore = installFakeOfflineAudioContext();
  try {
    const ctx = new FakeOfflineAudioContext(1, 4096, 44100);
    playPolySynthNote(ctx as unknown as BaseAudioContext, ctx.createGain() as unknown as AudioNode, midi, 0, 0.5, 0.8, preset);
    const main = ctx.createdFilters.find((f) => f.type === "lowpass");
    if (!main) throw new Error("no low-pass filter was created");
    return main.frequency.events[0]?.value ?? main.frequency.value;
  } finally {
    restore();
  }
};
const preset = DEFAULT_SYNTH_PRESETS.warmPad;
describe("key tracking", () => {
  it("leaves the reference note exactly at the authored cutoff", () => {
    expect(cutoffFor(preset, KEY_TRACK_REFERENCE_MIDI)).toBeCloseTo(preset.filterCutoff, 3);
  });
  it("opens the cutoff for notes above the reference and closes it below", () => {
    const low = cutoffFor(preset, KEY_TRACK_REFERENCE_MIDI - 12);
    const mid = cutoffFor(preset, KEY_TRACK_REFERENCE_MIDI);
    const high = cutoffFor(preset, KEY_TRACK_REFERENCE_MIDI + 12);
    expect(low).toBeLessThan(mid);
    expect(high).toBeGreaterThan(mid);
  });
  it("applies the stated depth: an octave of pitch moves the cutoff by 2^depth", () => {
    const depth = DEFAULT_KEY_TRACK_DEPTH;
    const mid = cutoffFor(preset, KEY_TRACK_REFERENCE_MIDI);
    const high = cutoffFor(preset, KEY_TRACK_REFERENCE_MIDI + 12);
    const expected = preset.filterCutoff * Math.pow(2, depth);
    expect(high).toBeCloseTo(expected, 1);
    expect(mid).toBeCloseTo(preset.filterCutoff, 3);
  });
  it("can be disabled per preset for a deliberately fixed corner", () => {
    const fixed = { ...preset, keyTrackFilter: 0 };
    expect(cutoffFor(fixed, KEY_TRACK_REFERENCE_MIDI - 24)).toBeCloseTo(preset.filterCutoff, 3);
    expect(cutoffFor(fixed, KEY_TRACK_REFERENCE_MIDI + 24)).toBeCloseTo(preset.filterCutoff, 3);
  });
  it("takes the ratio from the oscillator frequency, so role-relative pitches track too", () => {
    const ratioAt = (midi: number) => midiToFreq(midi) / midiToFreq(KEY_TRACK_REFERENCE_MIDI);
    expect(ratioAt(KEY_TRACK_REFERENCE_MIDI + 24)).toBeCloseTo(4, 6);
    const high = cutoffFor(preset, KEY_TRACK_REFERENCE_MIDI + 24);
    expect(high).toBeCloseTo(preset.filterCutoff * Math.pow(4, DEFAULT_KEY_TRACK_DEPTH), 1);
  });
  it("never produces a non-positive or non-finite cutoff at the extremes", () => {
    for (const midi of [0, 12, 24, 36, 60, 96, 120, 127]) {
      const cutoff = cutoffFor(preset, midi);
      expect(Number.isFinite(cutoff), `midi ${midi}`).toBe(true);
      expect(cutoff, `midi ${midi}`).toBeGreaterThan(0);
    }
  });
});
