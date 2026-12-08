import { describe, it, expect } from "vitest";
import { DEFAULT_SYNTH_PRESETS, periodicWaveCoefficients, playPolySynthNote } from "../audio/PolySynth";
import { FakeOfflineAudioContext, installFakeOfflineAudioContext } from "./helpers/fakeAudio";
const presets = Object.entries(DEFAULT_SYNTH_PRESETS);
const voice = (preset: (typeof DEFAULT_SYNTH_PRESETS)[string]) => {
  const restore = installFakeOfflineAudioContext();
  try {
    const ctx = new FakeOfflineAudioContext(1, 4096, 44100);
    playPolySynthNote(ctx as unknown as BaseAudioContext, ctx.createGain() as unknown as AudioNode, 60, 1, 0.4, 0.9, preset);
    return ctx;
  } finally {
    restore();
  }
};
describe("periodicWaveCoefficients", () => {
  it("is null for a stack that would make no sound", () => {
    expect(periodicWaveCoefficients(undefined)).toBeNull();
    expect(periodicWaveCoefficients([])).toBeNull();
    expect(periodicWaveCoefficients([0, 0, 0])).toBeNull();
    expect(periodicWaveCoefficients([Number.NaN, -1, 0])).toBeNull();
  });
  it("keeps the DC term at zero and puts the partials in the sine series", () => {
    const w = periodicWaveCoefficients([1, 0.5])!;
    expect(w.real[0]).toBe(0);
    expect(w.imag[0]).toBe(0);
    expect(w.imag[1]).toBeGreaterThan(0);
    expect(w.imag[2]).toBeGreaterThan(0);
    expect([...w.real].every((v) => v === 0)).toBe(true);
  });
  it("normalises by the amplitude sum, so it can never exceed unity", () => {
    for (const stack of [[1], [1, 1, 1, 1], [1, 0.5, 0.25], Array(16).fill(0.3)]) {
      const w = periodicWaveCoefficients(stack)!;
      const total = [...w.imag].reduce((a, b) => a + Math.abs(b), 0);
      expect(total, `sum for ${stack.length} partials`).toBeCloseTo(1, 6);
    }
  });
  it("preserves the ratios between partials", () => {
    const w = periodicWaveCoefficients([1, 0, 0.5, 0.25])!;
    expect(w.imag[3] / w.imag[1]).toBeCloseTo(0.5, 6);
    expect(w.imag[4] / w.imag[1]).toBeCloseTo(0.25, 6);
  });
  it("is deterministic, so the live engine and the exporter agree by construction", () => {
    const a = periodicWaveCoefficients([1, 0, 0.42, 0.36]);
    const b = periodicWaveCoefficients([1, 0, 0.42, 0.36]);
    expect([...a!.imag]).toEqual([...b!.imag]);
  });
  it("drops negatives and non-finite values rather than producing NaN coefficients", () => {
    const w = periodicWaveCoefficients([1, -5, Number.NaN, 0.5])!;
    expect(w.imag[2]).toBe(0);
    expect(w.imag[3]).toBe(0);
    expect([...w.imag].every(Number.isFinite)).toBe(true);
  });
});
describe("the organ presets are real drawbar registrations", () => {
  it("declares harmonics for both organs and for nothing else that should not have them", () => {
    expect(DEFAULT_SYNTH_PRESETS.m1Organ.harmonics, "m1_organ").toBeTruthy();
    expect(DEFAULT_SYNTH_PRESETS.organLead.harmonics, "organ_lead").toBeTruthy();
    const withHarmonics = presets.filter(([, p]) => p.harmonics).map(([name]) => name);
    expect(withHarmonics.sort()).toEqual(["m1Organ", "organLead"]);
  });
  it("gives the two organs different registrations, or they are one sound with two filters", () => {
    const a = DEFAULT_SYNTH_PRESETS.m1Organ.harmonics!;
    const b = DEFAULT_SYNTH_PRESETS.organLead.harmonics!;
    expect(a).not.toEqual(b);
  });
  it("puts energy on the drawbar footages, not on every harmonic", () => {
    const h = DEFAULT_SYNTH_PRESETS.m1Organ.harmonics!;
    expect(h[0], "8′ fundamental").toBeGreaterThan(0);
    expect(h[2], "5⅓′ twelfth").toBeGreaterThan(0);
    expect(h[3], "2′ octave").toBeGreaterThan(0);
    expect(h[5], "2⅔′ seventeenth").toBeGreaterThan(0);
    expect(h[7], "1′ twenty-second").toBeGreaterThan(0);
    expect(h[12], "½′ twenty-sixth").toBeGreaterThan(0);
    expect(h[1], "4′ is not in this registration").toBe(0);
    expect(h[4], "1⅗′ is not in this registration").toBe(0);
  });
});
describe("the wavetable reaches the oscillator, and nothing else changes", () => {
  it("switches osc1 to a periodic wave when the preset declares one", () => {
    const ctx = voice(DEFAULT_SYNTH_PRESETS.m1Organ);
    expect(ctx.createdOscillators[0].periodicWave).not.toBeNull();
    const expected = periodicWaveCoefficients(DEFAULT_SYNTH_PRESETS.m1Organ.harmonics)!;
    expect([...ctx.createdOscillators[0].periodicWave!.imag]).toEqual([...expected.imag]);
  });
  it("leaves osc2 as the plain waveform, so the two oscillators still differ", () => {
    const ctx = voice(DEFAULT_SYNTH_PRESETS.m1Organ);
    expect(ctx.createdOscillators[1].periodicWave).toBeNull();
    expect(ctx.createdOscillators[1].type).toBe(DEFAULT_SYNTH_PRESETS.m1Organ.osc2Type);
  });
  it("builds no periodic wave at all for a preset without harmonics", () => {
    for (const [name, preset] of presets) {
      if (preset.harmonics) continue;
      const ctx = voice(preset);
      expect(ctx.createdOscillators[0].periodicWave, `${name} must not be a wavetable`).toBeNull();
      expect(ctx.createdOscillators[0].type, `${name} keeps its own waveform`).toBe(preset.osc1Type);
    }
  });
  it("still starts and stops every oscillator of a wavetable voice", () => {
    const ctx = voice(DEFAULT_SYNTH_PRESETS.organLead);
    for (const osc of ctx.createdOscillators) {
      expect(osc.started).toBe(true);
      expect(osc.stoppedAt.length).toBeGreaterThan(0);
    }
  });
});
