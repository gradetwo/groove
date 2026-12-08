import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
import { describe, it, expect, afterEach } from "vitest";
import { encodeAudioBufferToWav, renderPatternOffline } from "../audio/WavExporter";
import { DEFAULT_SYNTH_PRESETS, keyTrackedCutoff, voiceOscillatorTypes } from "../audio/PolySynth";
import { resolveInstrumentPreset } from "../audio/instrumentPresets";
import { chordVoicingForStep } from "../audio/chordVoicing";
import { deriveTrackStates } from "../audio/trackStates";
import { NOTE_VARIATION_MAX_CUTOFF_SCALE, NOTE_VARIATION_MAX_DETUNE_CENTS } from "../audio/noteVariation";
import { FakeAudioBuffer, FakeOfflineAudioContext, FakeGainNode, installFakeOfflineAudioContext } from "./helpers/fakeAudio";
function stripVolumeGains(): FakeGainNode[] {
  const ctx = FakeOfflineAudioContext.lastInstance!;
  return ctx.createdPanners.map((pan) => {
    const polarity = pan.incoming[0];
    return polarity?.incoming[0] as FakeGainNode;
  });
}
function routedGainCount(): number {
  return FakeOfflineAudioContext.lastInstance!.createdGains.filter((g) => g.incoming.length > 0).length;
}
function filterCutoffs(): Array<number | undefined> {
  return FakeOfflineAudioContext.lastInstance!.createdFilters.map(
    (f) => f.frequency.events[0]?.value as number | undefined
  );
}
function makePattern(overrides: Partial<Record<string, unknown>> = {}) {
  const steps = new Array(16).fill(0);
  steps[0] = 1;
  steps[4] = 1;
  return {
    bpm: 120,
    swing: 0,
    totalSteps: 16,
    tracks: [
      {
        track_id: "kick",
        name: "Kick",
        steps: [...steps],
        velocity: new Array(16).fill(100),
        pitch: new Array(16).fill(0),
        gate: new Array(16).fill(0.8),
        volume: 0.5,
        pan: 0,
        mute: false,
        solo: false,
      },
      {
        track_id: "snare",
        name: "Snare",
        steps: [...steps],
        velocity: new Array(16).fill(100),
        pitch: new Array(16).fill(0),
        gate: new Array(16).fill(0.8),
        volume: 0.9,
        pan: 0,
        mute: false,
        solo: false,
      },
    ],
    ...overrides,
  } as any;
}
describe("F-10 · WAV container correctness", () => {
  it("encodes a mono buffer without overflowing the data chunk", () => {
    const buffer = new FakeAudioBuffer(1, 64, 44100);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.sin(i / 4);
    const wav = encodeAudioBufferToWav(buffer as unknown as AudioBuffer);
    const view = new DataView(wav);
    expect(view.getUint32(4, true)).toBe(36 + 64 * 2);
    expect(view.getUint16(22, true)).toBe(1);
    expect(view.getUint16(32, true)).toBe(2);
    expect(view.getUint32(28, true)).toBe(44100 * 2);
    expect(wav.byteLength).toBe(44 + 64 * 2);
  });
  it("encodes a stereo buffer with matching sizes", () => {
    const buffer = new FakeAudioBuffer(2, 32, 48000);
    const wav = encodeAudioBufferToWav(buffer as unknown as AudioBuffer);
    const view = new DataView(wav);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint16(32, true)).toBe(4);
    expect(view.getUint32(28, true)).toBe(48000 * 4);
    expect(wav.byteLength).toBe(44 + 32 * 4);
  });
});
describe("F-03 · offline renderer honours the mixer", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });
  it("derives per-track mixer state from the pattern (mute/solo/volume/pan)", () => {
    const states = deriveTrackStates(makePattern());
    expect(states).toHaveLength(2);
    expect(states[0].volume).toBe(0.5);
    expect(states[1].volume).toBe(0.9);
    expect(states[0].mute).toBe(false);
  });
  it("falls back to sane defaults for non-finite mixer values", () => {
    const states = deriveTrackStates({ tracks: [{ volume: Number.NaN, pan: undefined as unknown as number, mute: undefined }] } as any);
    expect(states[0].volume).toBe(0.8);
    expect(states[0].pan).toBe(0);
    expect(states[0].mute).toBe(false);
  });
  it("uses track volumes for the channel strips instead of a hard-coded 0.8", async () => {
    restore = installFakeOfflineAudioContext();
    await renderPatternOffline(makePattern());
    const strips = stripVolumeGains();
    expect(strips).toHaveLength(2);
    expect(strips.map((g) => g.gain.events[0]?.value)).toEqual([0.5, 0.9]);
  });
  it("drops muted tracks and keeps soloed ones", async () => {
    restore = installFakeOfflineAudioContext();
    await renderPatternOffline(makePattern());
    const bothPlaying = routedGainCount();
    restore();
    restore = installFakeOfflineAudioContext();
    const muted = makePattern();
    muted.tracks[0].mute = true;
    await renderPatternOffline(muted);
    const mutedCount = routedGainCount();
    expect(mutedCount).toBeLessThan(bothPlaying);
    restore();
    restore = installFakeOfflineAudioContext();
    const soloed = makePattern();
    soloed.tracks[1].solo = true;
    await renderPatternOffline(soloed);
    expect(routedGainCount()).toBe(mutedCount);
  });
  it("respects probability 0 so exports never contain unhearable notes", async () => {
    restore = installFakeOfflineAudioContext();
    await renderPatternOffline(makePattern());
    const bothPlaying = routedGainCount();
    restore();
    restore = installFakeOfflineAudioContext();
    const pattern = makePattern();
    pattern.tracks[0].probability = new Array(16).fill(0);
    await renderPatternOffline(pattern);
    expect(routedGainCount()).toBeLessThan(bothPlaying);
  });
  it("clamps hostile render parameters instead of allocating absurd buffers", async () => {
    restore = installFakeOfflineAudioContext();
    const ctx = await renderPatternOffline(makePattern(), { bpm: -500, bars: 100000 });
    expect(ctx.length).toBeGreaterThan(0);
    const instance = FakeOfflineAudioContext.lastInstance!;
    expect(instance.length).toBeLessThanOrEqual(Math.ceil(769 * 44100));
  });
});
describe("genre timbres · offline render voices the declared instrument", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });
  function synthPattern(trackId: string, instrument: string, pitch: number) {
    const steps = 16;
    const hits = new Array(16).fill(0);
    hits[0] = 1;
    return {
      genre_id: "timbre-test",
      bpm: 120,
      swing: 0,
      scale: "C minor",
      totalSteps: steps,
      tracks: [
        {
          track_id: trackId,
          name: trackId,
          instrument,
          steps: hits,
          velocity: new Array(steps).fill(100),
          pitch: new Array(steps).fill(pitch),
          gate: new Array(steps).fill(0.8),
          volume: 0.8,
          pan: 0,
          mute: false,
          solo: false,
        },
      ],
    } as any;
  }
  it("renders a flute_lead lead track with the flute preset", async () => {
    restore = installFakeOfflineAudioContext();
    await renderPatternOffline(synthPattern("lead", "flute_lead", 72));
    const ctx = FakeOfflineAudioContext.lastInstance!;
    const flute = resolveInstrumentPreset("flute_lead", "lead");
    expect(ctx.createdOscillators.map((o) => o.type)).toEqual([flute.osc1Type, flute.osc2Type]);
    const fluteDetune = Number(ctx.createdOscillators[1].detune.events[0]?.value);
    expect(Math.abs(fluteDetune - flute.osc2DetuneCents)).toBeLessThanOrEqual(NOTE_VARIATION_MAX_DETUNE_CENTS);
    const expectedCutoff = keyTrackedCutoff(flute, 72);
    const cutoffs = filterCutoffs();
    expect(
      cutoffs.some(
        (value) =>
          Number.isFinite(value) &&
          Math.abs((value as number) - expectedCutoff) / expectedCutoff <= NOTE_VARIATION_MAX_CUTOFF_SCALE + 1e-9
      )
    ).toBe(true);
    expect(
      cutoffs.filter(
        (c) =>
          Number.isFinite(c) &&
          Math.abs((c as number) - expectedCutoff) / expectedCutoff <= NOTE_VARIATION_MAX_CUTOFF_SCALE + 1e-9
      ).length
    ).toBeGreaterThanOrEqual(1);
    expect(expectedCutoff).not.toBe(flute.filterCutoff);
  });
  it("renders sub_bass, not the legacy acidBass, on a sub_bass bass track", async () => {
    restore = installFakeOfflineAudioContext();
    await renderPatternOffline(synthPattern("bass", "sub_bass", 36));
    const ctx = FakeOfflineAudioContext.lastInstance!;
    const sub = resolveInstrumentPreset("sub_bass", "bass");
    expect(ctx.createdOscillators.map((o) => o.type)).toEqual([sub.osc1Type, sub.osc2Type]);
    const subCutoff = keyTrackedCutoff(sub, 36);
    expect(
      filterCutoffs().some(
        (value) =>
          Number.isFinite(value) &&
          Math.abs((value as number) - subCutoff) / subCutoff <= NOTE_VARIATION_MAX_CUTOFF_SCALE + 1e-9
      )
    ).toBe(true);
    expect(sub.filterCutoff).toBeLessThan(DEFAULT_SYNTH_PRESETS.acidBass.filterCutoff);
  });
  it("renders supersaw, not the legacy warmPad, on a supersaw chords track", async () => {
    restore = installFakeOfflineAudioContext();
    await renderPatternOffline(synthPattern("chords", "supersaw", 60));
    const ctx = FakeOfflineAudioContext.lastInstance!;
    const superSaw = resolveInstrumentPreset("supersaw", "chords");
    const voicing = chordVoicingForStep(60, "C minor");
    expect(voicing).toHaveLength(3);
    expect(ctx.createdOscillators.map((o) => o.type)).toEqual(
      voicing.flatMap(() => voiceOscillatorTypes(superSaw))
    );
    const superSawDetune = Number(ctx.createdOscillators[1].detune.events[0]?.value);
    expect(Math.abs(superSawDetune - superSaw.osc2DetuneCents)).toBeLessThanOrEqual(NOTE_VARIATION_MAX_DETUNE_CENTS);
    const cutoffs = filterCutoffs();
    const expectedCutoffs = voicing.map((n) => keyTrackedCutoff(superSaw, n));
    for (const expected of expectedCutoffs) {
      expect(
        cutoffs.some(
          (value) =>
            Number.isFinite(value) &&
            Math.abs((value as number) - expected) / expected <= NOTE_VARIATION_MAX_CUTOFF_SCALE + 1e-9
        ),
        `a voice within ±8 % of ${expected} Hz`
      ).toBe(true);
    }
    expect(new Set(expectedCutoffs).size).toBe(voicing.length);
    expect(cutoffs).not.toContain(keyTrackedCutoff(DEFAULT_SYNTH_PRESETS.warmPad, 60));
  });
  it("keeps the shared noise-sweep riser for the noise_sweep fx track", async () => {
    restore = installFakeOfflineAudioContext();
    await renderPatternOffline(synthPattern("fx", "noise_sweep", 12));
    const ctx = FakeOfflineAudioContext.lastInstance!;
    expect(ctx.createdOscillators).toHaveLength(1);
    expect(filterCutoffs()).toContain(2000);
  });
});
setGs1OfflineCapability("usable");
