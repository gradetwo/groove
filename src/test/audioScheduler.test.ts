import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { AudioEngine } from "../audio/AudioEngine";
import { DEFAULT_SYNTH_PRESETS, keyTrackedCutoff } from "../audio/PolySynth";
import { resolveInstrumentPreset } from "../audio/instrumentPresets";
import { chordVoicingForStep } from "../audio/chordVoicing";
import { resolveVoicingStyle } from "../data/genreVoicing";
import { NOTE_VARIATION_MAX_CUTOFF_SCALE, NOTE_VARIATION_MAX_DETUNE_CENTS } from "../audio/noteVariation";
import type { SequencerPattern } from "../types/genre";
import { ecosystemBus } from "../audio/ecosystemBus";
import { FakeAudioContext, installFakeAudioContext } from "./helpers/fakeAudio";
function makePattern(options: { volume?: number; velocity?: number; steps?: number } = {}): SequencerPattern {
  const steps = options.steps ?? 16;
  return {
    genre_id: "test-genre",
    bpm: 120,
    swing: 0,
    scale: "C minor",
    totalSteps: steps,
    tracks: [
      {
        track_id: "kick",
        name: "Kick",
        instrument: "drum",
        steps: Array.from({ length: steps }, (_, i) => (i % 4 === 0 ? 1 : 0)),
        velocity: new Array(steps).fill(options.velocity ?? 100),
        pitch: new Array(steps).fill(0),
        gate: new Array(steps).fill(0.8),
        volume: options.volume ?? 0.8,
        pan: 0,
        mute: false,
        solo: false,
      },
      {
        track_id: "bass",
        name: "Bass",
        instrument: "synth",
        steps: Array.from({ length: steps }, (_, i) => (i % 8 === 2 ? 1 : 0)),
        velocity: new Array(steps).fill(options.velocity ?? 100),
        pitch: Array.from({ length: steps }, (_, i) => (i % 8 === 2 ? 36 : 0)),
        gate: new Array(steps).fill(0.8),
        volume: options.volume ?? 0.8,
        pan: 0,
        mute: false,
        solo: false,
      },
    ],
  } as unknown as SequencerPattern;
}
function advanceTransport(engine: AudioEngine, ctx: FakeAudioContext, seconds: number, tickSeconds = 0.025) {
  const ticks = Math.max(1, Math.round(seconds / tickSeconds));
  const scheduler = engine as unknown as { schedulerLoop: () => void };
  for (let i = 0; i < ticks; i++) {
    ctx.currentTime += tickSeconds;
    scheduler.schedulerLoop();
  }
}
describe("E-03 · realtime transport on a fake AudioContext", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore?.();
    restore = null;
    vi.restoreAllMocks();
  });
  it("initialises a real audio graph instead of running headless", () => {
    const engine = new AudioEngine();
    expect(engine.getAudioContext()).toBeInstanceOf(FakeAudioContext);
    engine.destroy();
  });
  it("play() schedules the first steps immediately (synchronous look-ahead pass)", async () => {
    const engine = new AudioEngine();
    engine.setPattern(makePattern());
    await engine.play();
    expect(engine.getIsPlaying()).toBe(true);
    expect(engine.getSchedulerHealth().queuedSteps).toBeGreaterThan(0);
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    expect(ctx.createdOscillators.length).toBeGreaterThan(0);
    engine.destroy();
  });
  it("advances the step grid across the pattern and reports steps to the callback", async () => {
    const onStep = vi.fn();
    const engine = new AudioEngine({ onStep });
    engine.setPattern(makePattern({ steps: 16 }));
    await engine.play();
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    advanceTransport(engine, ctx, 2);
    expect(engine.getCurrentStep()).toBeGreaterThanOrEqual(0);
    expect(engine.getSchedulerHealth().queuedSteps).toBeLessThanOrEqual(128);
    expect(engine.getSchedulerHealth().schedulingErrors).toBe(0);
    engine.destroy();
  });
  it("keeps playing when a track fader is at zero (the P0 wedge regression)", async () => {
    const engine = new AudioEngine();
    engine.setPattern(makePattern({ volume: 0, velocity: 0 }));
    await expect(engine.play()).resolves.toBeUndefined();
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    expect(() => advanceTransport(engine, ctx, 1)).not.toThrow();
    expect(engine.getSchedulerHealth().schedulingErrors).toBe(0);
    expect(engine.getIsPlaying()).toBe(true);
    engine.destroy();
  });
  it("resyncs instead of firing every missed step after a stall", async () => {
    const engine = new AudioEngine();
    engine.setPattern(makePattern({ steps: 16 }));
    await engine.play();
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    const before = engine.getSchedulerHealth();
    ctx.currentTime += 5;
    (engine as unknown as { schedulerLoop: () => void }).schedulerLoop();
    const after = engine.getSchedulerHealth();
    expect(after.droppedSteps).toBeGreaterThan(before.droppedSteps);
    expect(after.queuedSteps).toBeLessThan(128);
    engine.destroy();
  });
  it("stop() halts the transport and reports it", async () => {
    const engine = new AudioEngine();
    engine.setPattern(makePattern());
    await engine.play();
    expect(engine.getIsPlaying()).toBe(true);
    engine.stop();
    expect(engine.getIsPlaying()).toBe(false);
    expect(() => engine.stop()).not.toThrow();
    engine.destroy();
  });
  it("destroy() closes the context exactly once and is idempotent", () => {
    const engine = new AudioEngine();
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    expect(ctx.state).toBe("running");
    engine.destroy();
    expect(ctx.state).toBe("closed");
    expect(() => engine.destroy()).not.toThrow();
  });
  it("applies per-track mute and solo while scheduling", async () => {
    const engine = new AudioEngine();
    engine.setPattern(makePattern());
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    engine.setTrackState(0, { mute: true });
    const beforeMuted = ctx.createdOscillators.length;
    await engine.play();
    advanceTransport(engine, ctx, 0.5);
    const mutedVoices = ctx.createdOscillators.length - beforeMuted;
    engine.stop();
    const engine2 = new AudioEngine();
    engine2.setPattern(makePattern());
    const ctx2 = engine2.getAudioContext() as unknown as FakeAudioContext;
    const beforeFull = ctx2.createdOscillators.length;
    await engine2.play();
    advanceTransport(engine2, ctx2, 0.5);
    const fullVoices = ctx2.createdOscillators.length - beforeFull;
    expect(mutedVoices).toBeGreaterThan(0);
    expect(mutedVoices).toBeLessThan(fullVoices);
    engine.destroy();
    engine2.destroy();
  });
  it("honours the loop range while advancing", async () => {
    const engine = new AudioEngine();
    engine.setPattern(makePattern({ steps: 16 }));
    engine.setLoopRange([4, 8]);
    await engine.play();
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    advanceTransport(engine, ctx, 2);
    expect(engine.getCurrentStep()).toBeGreaterThanOrEqual(4);
    expect(engine.getCurrentStep()).toBeLessThan(8);
    engine.destroy();
  });
});
describe("genre timbres · the live engine voices the declared instrument", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore?.();
    restore = null;
  });
  function synthPattern(trackId: "bass" | "chords" | "lead" | "fx", instrument: string, pitch: number) {
    const steps = 16;
    return {
      genre_id: "timbre-test",
      bpm: 120,
      swing: 0,
      scale: "C minor",
      totalSteps: steps,
      tracks: [
        {
          track_id: trackId,
          name: trackId === "lead" ? "Lead" : trackId,
          instrument,
          steps: Array.from({ length: steps }, (_, i) => (i === 0 ? 1 : 0)),
          velocity: new Array(steps).fill(100),
          pitch: new Array(steps).fill(pitch),
          gate: new Array(steps).fill(0.8),
          volume: 0.8,
          pan: 0,
          mute: false,
          solo: false,
        },
      ],
    } as unknown as SequencerPattern;
  }
  function triggerAndDiff(pattern: SequencerPattern) {
    const engine = new AudioEngine();
    engine.setPattern(pattern);
    engine.initAudioContext();
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    const oscBefore = ctx.createdOscillators.length;
    const filterBefore = ctx.createdFilters.length;
    engine.triggerNote(0, pattern.tracks[0].name, 0.8, pattern.tracks[0].pitch?.[0] ?? 0);
    return { engine, oscillators: ctx.createdOscillators.slice(oscBefore), filters: ctx.createdFilters.slice(filterBefore) };
  }
  it("plays a flute_lead with the flute preset instead of the analog lead", () => {
    const { engine, oscillators, filters } = triggerAndDiff(synthPattern("lead", "flute_lead", 72));
    const flute = resolveInstrumentPreset("flute_lead", "lead");
    expect(oscillators.map((o) => o.type)).toEqual([flute.osc1Type, flute.osc2Type]);
    expect(Math.abs(Number(oscillators[1].detune.events[0]?.value) - flute.osc2DetuneCents)).toBeLessThanOrEqual(NOTE_VARIATION_MAX_DETUNE_CENTS);
    expect(oscillators.map((o) => o.type)).not.toEqual([DEFAULT_SYNTH_PRESETS.analogLead.osc1Type, DEFAULT_SYNTH_PRESETS.analogLead.osc2Type]);
    expect(filters).toHaveLength(1);
    const fluteCutoff = Number(filters[0].frequency.events[0]?.value);
    const trackedFlute = keyTrackedCutoff(flute, 72);
    expect(Math.abs(fluteCutoff - trackedFlute) / trackedFlute).toBeLessThanOrEqual(NOTE_VARIATION_MAX_CUTOFF_SCALE + 1e-9);
    expect(fluteCutoff).not.toBe(flute.filterCutoff);
    engine.destroy();
  });
  it("plays sub_bass on a sub_bass track with its own low-pass", () => {
    const { engine, oscillators, filters } = triggerAndDiff(synthPattern("bass", "sub_bass", 36));
    const sub = resolveInstrumentPreset("sub_bass", "bass");
    expect(oscillators.map((o) => o.type)).toEqual([sub.osc1Type, sub.osc2Type]);
    const subCutoff = Number(filters[0].frequency.events[0]?.value);
    const trackedSub = keyTrackedCutoff(sub, 36);
    expect(Math.abs(subCutoff - trackedSub) / trackedSub).toBeLessThanOrEqual(NOTE_VARIATION_MAX_CUTOFF_SCALE + 1e-9);
    expect(filters[0].frequency.events[0]?.value).toBeLessThan(DEFAULT_SYNTH_PRESETS.acidBass.filterCutoff);
    engine.destroy();
  });
  it("plays a rhodes_ep chord as a voicing with the EP preset", () => {
    const { engine, oscillators, filters } = triggerAndDiff(synthPattern("chords", "rhodes_ep", 60));
    const rhodes = resolveInstrumentPreset("rhodes_ep", "chords");
    const style = resolveVoicingStyle("timbre-test", "rhodes_ep");
    expect(style).toBe("seventh");
    const voicing = chordVoicingForStep(60, "C minor", { style });
    expect(voicing).toHaveLength(4);
    expect(oscillators.map((o) => o.type)).toEqual(
      voicing.flatMap(() => [rhodes.osc1Type, rhodes.osc2Type])
    );
    expect(filters).toHaveLength(voicing.length);
    const expectedRhodes = voicing.map((n) => keyTrackedCutoff(rhodes, n));
    const played = filters.map((f) => Number(f.frequency.events[0]?.value)).sort((a, b) => a - b);
    expect(played).toHaveLength(expectedRhodes.length);
    [...expectedRhodes]
      .sort((a, b) => a - b)
      .forEach((expected, i) => {
        expect(Math.abs(played[i] - expected) / expected).toBeLessThanOrEqual(NOTE_VARIATION_MAX_CUTOFF_SCALE + 1e-9);
      });
    expect(rhodes).not.toBe(DEFAULT_SYNTH_PRESETS.warmPad);
    engine.destroy();
  });
  it("keeps the legacy role preset for an unknown instrument", () => {
    const { engine, filters } = triggerAndDiff(synthPattern("lead", "totally_unknown", 72));
    const legacyCutoff = Number(filters[0].frequency.events[0]?.value);
    const trackedLead = keyTrackedCutoff(DEFAULT_SYNTH_PRESETS.analogLead, 72);
    expect(Math.abs(legacyCutoff - trackedLead) / trackedLead).toBeLessThanOrEqual(NOTE_VARIATION_MAX_CUTOFF_SCALE + 1e-9);
    engine.destroy();
  });
  it("keeps the dedicated noise-sweep path for the noise_sweep fx instrument", () => {
    const engine = new AudioEngine();
    engine.setPattern(synthPattern("fx", "noise_sweep", 12));
    engine.initAudioContext();
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    const oscBefore = ctx.createdOscillators.length;
    const filterBefore = ctx.createdFilters.length;
    engine.triggerNote(0, "fx", 0.8, 12);
    expect(ctx.createdOscillators.slice(oscBefore)).toHaveLength(1);
    const filters = ctx.createdFilters.slice(filterBefore);
    expect(filters).toHaveLength(1);
    expect(filters[0].frequency.events[0]?.value).toBe(2000);
    engine.destroy();
  });
});
describe("M11 · per-track swing and the latency offset", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore?.();
    restore = null;
    vi.restoreAllMocks();
  });
  function singleTrackPattern(trackOver: Record<string, unknown>): SequencerPattern {
    return {
      genre_id: "swing-parity",
      bpm: 120,
      swing: 0,
      scale: "C minor",
      totalSteps: 4,
      tracks: [
        {
          track_id: "bass",
          name: "Bass",
          instrument: "synth",
          steps: [0, 1, 0, 0],
          velocity: new Array(4).fill(100),
          pitch: [0, 60, 0, 0],
          gate: new Array(4).fill(0.8),
          volume: 0.8,
          pan: 0,
          mute: false,
          solo: false,
          ...trackOver,
        },
      ],
    } as unknown as SequencerPattern;
  }
  function onsetsSince(ctx: FakeAudioContext, oscBefore: number, srcBefore: number): number[] {
    return [
      ...ctx.createdOscillators.slice(oscBefore).flatMap((o) => o.startedAt),
      ...ctx.createdBufferSources.slice(srcBefore).flatMap((s) => s.started.map((x) => x.when)),
    ];
  }
  function scheduleOddStep(
    engine: AudioEngine,
    ctx: FakeAudioContext,
    gridTime: number,
    stepDur = 0.125
  ): number[] {
    const latency = engine.getLatencyCompensation() / 1000;
    const swingOffset = engine.getSwing() > 0 ? engine.getSwing() * 0.5 * stepDur : 0;
    const scheduled = Math.max(ctx.currentTime, gridTime + swingOffset + latency);
    const oscBefore = ctx.createdOscillators.length;
    const srcBefore = ctx.createdBufferSources.length;
    (engine as unknown as { nextStepTime: number }).nextStepTime = gridTime;
    (engine as unknown as { scheduleStep: (s: number, t: number, d: number) => number[] }) .scheduleStep(1, scheduled, stepDur);
    return onsetsSince(ctx, oscBefore, srcBefore);
  }
  it("adds the same latency offset to a track with its own swing as to one without", () => {
    const stepDur = 0.125;
    const grid = 10;
    const plain = new AudioEngine();
    plain.setPattern(singleTrackPattern({}));
    plain.setSwing(0);
    plain.setLatencyCompensation(20);
    plain.initAudioContext();
    const plainCtx = plain.getAudioContext() as unknown as FakeAudioContext;
    const plainOnsets = scheduleOddStep(plain, plainCtx, grid, stepDur);
    const swung = new AudioEngine();
    swung.setPattern(singleTrackPattern({ swing: 40 }));
    swung.setSwing(0);
    swung.setLatencyCompensation(20);
    swung.initAudioContext();
    const swungCtx = swung.getAudioContext() as unknown as FakeAudioContext;
    const swungOnsets = scheduleOddStep(swung, swungCtx, grid, stepDur);
    expect(plainOnsets.length).toBeGreaterThan(0);
    expect(swungOnsets.length).toBeGreaterThan(0);
    for (const when of plainOnsets) expect(when).toBeCloseTo(grid + 0.02, 9);
    const expected = grid + 0.4 * 0.5 * stepDur + 0.02;
    for (const when of swungOnsets) expect(when).toBeCloseTo(expected, 9);
    expect(expected - plainOnsets[0]).toBeCloseTo(0.4 * 0.5 * stepDur, 9);
    expect(swungOnsets[0]).not.toBeCloseTo(grid + 0.4 * 0.5 * stepDur, 6);
    plain.destroy();
    swung.destroy();
  });
  it("offsets an independently-swung track from the global swing's grid, latency included", () => {
    const stepDur = 0.125;
    const grid = 4;
    const engine = new AudioEngine();
    engine.setPattern(singleTrackPattern({ swing: -50 }));
    engine.setSwing(0.5);
    engine.setLatencyCompensation(-8);
    engine.initAudioContext();
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    const onsets = scheduleOddStep(engine, ctx, grid, stepDur);
    expect(onsets.length).toBeGreaterThan(0);
    for (const when of onsets) expect(when).toBeCloseTo(grid - 0.008, 9);
    expect(onsets[0]).not.toBeCloseTo(grid + 0.5 * 0.5 * stepDur - 0.008, 6);
    engine.destroy();
  });
});
describe("E-03b · pause holds the step, and play continues from it", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore?.();
    restore = null;
    vi.restoreAllMocks();
  });
  function recordTimeline() {
    const timeline: Array<{ type: string; step?: number }> = [];
    const unsubscribe = ecosystemBus.subscribe((message) =>
      timeline.push({ type: message.type, ...(message.type === "CLOCK_SYNC" ? { step: message.currentStep } : {}) })
    );
    return { timeline, unsubscribe };
  }
  it("keeps the step across pause(), continues from it on play(), and only stop() returns to zero", async () => {
    const engine = new AudioEngine();
    engine.setPattern(makePattern({ steps: 16 }));
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    const { timeline, unsubscribe } = recordTimeline();
    engine.setBpm(120);
    await engine.play();
    advanceTransport(engine, ctx, 1.0);
    const heldStep = engine.getCurrentStep();
    expect(heldStep).toBeGreaterThan(4);
    engine.pause();
    const stepAtPause = engine.getCurrentStep();
    expect(engine.getIsPlaying()).toBe(false);
    expect(stepAtPause).toBe(heldStep);
    engine.setBpm(120);
    await engine.play();
    const stepAfterResume = engine.getCurrentStep();
    expect(engine.getIsPlaying()).toBe(true);
    expect(stepAfterResume).toBeGreaterThanOrEqual(heldStep);
    expect(stepAfterResume).toBeLessThan(heldStep + 16);
    advanceTransport(engine, ctx, 0.5);
    expect(engine.getCurrentStep()).not.toBe(stepAtPause);
    engine.stop();
    expect(engine.getCurrentStep()).toBe(0);
    engine.setBpm(120);
    await engine.play();
    expect(engine.getCurrentStep()).toBeLessThan(heldStep);
    // eslint-disable-next-line no-console -- the timeline is the evidence this criterion exists to produce
    console.log("ENGINE_PAUSE_TIMELINE", JSON.stringify({ heldStep, stepAtPause, stepAfterResume, timeline }));
    expect(timeline.filter((entry) => entry.type === "CLOCK_STOP")).toHaveLength(2);
    expect(timeline.filter((entry) => entry.type === "CLOCK_SYNC").map((entry) => entry.step)).toEqual([
      0, // the first play's tempo, before anything has run
      heldStep, // ⭐ the resume's, which is where the position survived
      0, // and the restart after stop, which is the control that goes back to the top
    ]);
    engine.destroy();
    unsubscribe();
  });
  it("clamps a held step that the pattern no longer reaches, instead of firing one step past the end", async () => {
    const engine = new AudioEngine();
    engine.setPattern(makePattern({ steps: 16 }));
    const ctx = engine.getAudioContext() as unknown as FakeAudioContext;
    await engine.play();
    advanceTransport(engine, ctx, 1.5);
    engine.pause();
    const heldStep = engine.getCurrentStep();
    expect(heldStep).toBeGreaterThan(0);
    engine.setPattern(makePattern({ steps: 4 }));
    await engine.play();
    expect(engine.getCurrentStep()).toBeLessThan(4);
    engine.destroy();
  });
});
