import { describe, it, expect, vi } from "vitest";
import { EffectsRack, DEFAULT_FX_STATE, makeSaturationCurve, saturationCurveInputForIndex, SATURATION_INPUT_CEILING, makeBitcrushCurve } from "../audio/EffectsRack";
import type { EffectsRackState } from "../audio/AudioEngine";
function createMockAudioContext() {
  const createAudioParam = (initial = 0) => ({ value: initial, setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), cancelScheduledValues: vi.fn() });
  const createNode = (type: string) => {
    const node: any = {
      _type: type,
      connect: vi.fn((dest) => dest),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    };
    if (type === "gain") {
      node.gain = createAudioParam(1.0);
    } else if (type === "biquadFilter") {
      node.type = "lowpass";
      node.frequency = createAudioParam(1000);
      node.Q = createAudioParam(1.0);
    } else if (type === "waveShaper") {
      node.curve = null;
      node.oversample = "none";
    } else if (type === "delay") {
      node.delayTime = createAudioParam(0.015);
    } else if (type === "oscillator") {
      node.type = "sine";
      node.frequency = createAudioParam(0.8);
    }
    return node;
  };
  const ctx: any = {
    currentTime: 0,
    sampleRate: 44100,
    createGain: vi.fn(() => createNode("gain")),
    createBiquadFilter: vi.fn(() => createNode("biquadFilter")),
    createWaveShaper: vi.fn(() => createNode("waveShaper")),
    createDelay: vi.fn(() => createNode("delay")),
    createOscillator: vi.fn(() => createNode("oscillator")),
  };
  return ctx;
}
describe("Master DSP Effects Rack (P5-04)", () => {
  describe("Mathematical Curve Generators", () => {
    it("generates bounded Tanh saturation curves within [-1.0, 1.0]", () => {
      const curve = makeSaturationCurve(2.5, 1024);
      expect(curve.length).toBe(1024);
      expect(Math.abs(curve[512])).toBeLessThan(0.01);
      for (const entry of curve) {
        expect(entry).toBeGreaterThanOrEqual(-1.0001);
        expect(entry).toBeLessThanOrEqual(1.0001);
      }
      for (let i = 1; i < curve.length; i++) {
        expect(curve[i]).toBeGreaterThanOrEqual(curve[i - 1]);
      }
    });
    it("generates stepped quantization curves for Bitcrusher", () => {
      const curve4Bit = makeBitcrushCurve(4, 1024);
      const curve8Bit = makeBitcrushCurve(8, 1024);
      expect(curve4Bit.length).toBe(1024);
      expect(curve8Bit.length).toBe(1024);
      const unique4Bit = new Set(Array.from(curve4Bit)).size;
      const unique8Bit = new Set(Array.from(curve8Bit)).size;
      expect(unique4Bit).toBeLessThan(unique8Bit);
      expect(unique4Bit).toBeLessThanOrEqual(33);
    });
    it("resolves the requested bit depth in the Bitcrusher curve (D2)", () => {
      const cases: Array<[number, number]> = [
        [3, 2 ** 3],   // floor of the supported range
        [4, 2 ** 4],
        [8, 2 ** 8],
        [12, 2 ** 12], // DEFAULT_FX_STATE.bitDepth
        [16, 2 ** 16], // ceiling of the supported range
      ];
      for (const [bits, stepCount] of cases) {
        const curve = makeBitcrushCurve(bits);
        expect(new Set(curve).size).toBe(2 * stepCount + 1);
        expect(curve[0]).toBe(-1);
        expect(curve[curve.length - 1]).toBe(1);
      }
    });
    it("sizes the Bitcrusher table from the bit depth (D2)", () => {
      const curve12 = makeBitcrushCurve(12);
      expect(curve12.length).toBeGreaterThan(2048);
      expect(curve12.length).toBeGreaterThanOrEqual(4 * 2 ** 12);
    });
    it("normalises saturation to unity small-signal gain (D3)", () => {
      const samples = 2048;
      const dx = saturationCurveInputForIndex(1, samples) - saturationCurveInputForIndex(0, samples);
      const center = samples / 2;
      for (const drive of [1, 1.5, 3, 6]) {
        const curve = makeSaturationCurve(drive, samples);
        const slope = (curve[center + 1] - curve[center - 1]) / (2 * dx);
        expect(slope).toBeGreaterThan(0.99);
        expect(slope).toBeLessThan(1.01);
        let peak = 0;
        for (let i = 0; i < curve.length; i++) {
          peak = Math.max(peak, Math.abs(curve[i]));
        }
        expect(peak).toBeLessThanOrEqual(1);
      }
    });
    it("does not flat-top inputs above unity (Q13)", () => {
      const samples = 4096;
      const drive = 6;
      const curve = makeSaturationCurve(drive, samples);
      const indexForInput = (x: number): number => {
        const target = (x / SATURATION_INPUT_CEILING + 1) / 2;
        return Math.min(samples - 1, Math.max(0, Math.round(target * (samples - 1))));
      };
      const levelAt = (x: number): number => curve[indexForInput(x)];
      const justOverUnity = levelAt(1.05);
      const above = levelAt(1.6);
      expect(above).toBeGreaterThan(justOverUnity);
      for (const drive of [1.5, 2.5, 4]) {
        const c = makeSaturationCurve(drive, samples);
        const at = (x: number): number => c[Math.min(samples - 1, Math.max(0, Math.round(((x / SATURATION_INPUT_CEILING + 1) / 2) * (samples - 1))))];
        expect(at(1.6) - at(1.0), `drive ${drive}`).toBeGreaterThan(5e-5);
      }
      for (let i = 1; i < samples; i++) {
        expect(curve[i]).toBeGreaterThanOrEqual(curve[i - 1]);
      }
      for (let i = indexForInput(-1) + 1; i <= indexForInput(1); i++) {
        expect(curve[i]).toBeGreaterThan(curve[i - 1]);
      }
      expect(levelAt(1)).toBeCloseTo(Math.tanh(drive) / drive, 3);
    });
  });
  describe("Rack Initialization & Parameter Control", () => {
    it("initializes with default bypassed state", () => {
      const ctx = createMockAudioContext();
      const rack = new EffectsRack(ctx);
      const state = rack.getState();
      expect(state.filterEnabled).toBe(DEFAULT_FX_STATE.filterEnabled);
      expect(state.saturationEnabled).toBe(DEFAULT_FX_STATE.saturationEnabled);
      expect(state.chorusEnabled).toBe(DEFAULT_FX_STATE.chorusEnabled);
      expect(state.bitcrusherEnabled).toBe(DEFAULT_FX_STATE.bitcrusherEnabled);
      expect(state.bitDepth).toBe(12);
      rack.destroy();
    });
    it("updates Filter parameters accurately", () => {
      const ctx = createMockAudioContext();
      const rack = new EffectsRack(ctx);
      rack.setFilter(true, 4500, 3.5, "highpass");
      const state = rack.getState();
      expect(state.filterEnabled).toBe(true);
      expect(state.filterCutoff).toBe(4500);
      expect(state.filterQ).toBe(3.5);
      expect(state.filterType).toBe("highpass");
      rack.destroy();
    });
    it("updates Saturation and Bitcrusher parameters without throwing", () => {
      const ctx = createMockAudioContext();
      const rack = new EffectsRack(ctx);
      rack.setSaturation(true, 3.2);
      expect(rack.getState().saturationEnabled).toBe(true);
      expect(rack.getState().saturationDrive).toBe(3.2);
      rack.setBitcrusher(true, 8);
      expect(rack.getState().bitcrusherEnabled).toBe(true);
      expect(rack.getState().bitDepth).toBe(8);
      rack.destroy();
    });
    it("updates Stereo Chorus mix and rate", () => {
      const ctx = createMockAudioContext();
      const rack = new EffectsRack(ctx);
      rack.setChorus(true, 0.6, 1.2);
      const state = rack.getState();
      expect(state.chorusEnabled).toBe(true);
      expect(state.chorusMix).toBe(0.6);
      expect(state.chorusRate).toBe(1.2);
      rack.destroy();
    });
  });
});
