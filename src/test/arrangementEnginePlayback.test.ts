import { describe, expect, it, vi } from "vitest";
import { createArrangementPlayer } from "../audio/playerFromEngine";
import { playArrangementV2 } from "../audio/playArrangementV2";
import { FakeAudioBuffer, FakeAudioContext } from "./helpers/fakeAudio";
import type { SampleAsset } from "../data/sampleCatalogue";
import type { ArrangementV2 } from "../types/arrangementV2";
import type { SequencerPattern } from "../types/genre";
const SFZ = "<region> sample=low.wav lokey=0 hikey=59 pitch_keycenter=40\n<region> sample=high.wav lokey=60 hikey=127 pitch_keycenter=72\n";
const ASSETS: SampleAsset[] = [
  { assetId: "piano", name: "Piano", kind: "one-shot", seconds: 1, sfz: { url: "/samples/piano.sfz", path: "piano.sfz" } },
  { assetId: "low.wav", name: "low", kind: "one-shot", seconds: 1, url: "/samples/low.wav" },
  { assetId: "high.wav", name: "high", kind: "one-shot", seconds: 1, url: "/samples/high.wav" },
];
function recordingEngine(context: FakeAudioContext) {
  const setPattern = vi.fn((_pattern: SequencerPattern) => undefined);
  const play = vi.fn(async () => undefined);
  const stop = vi.fn(() => undefined);
  const setBpm = vi.fn((_bpm: number) => undefined);
  return { audioContext: context as never, musicDestination: context.createGain() as never, setPattern, play, stop, setBpm };
}
function playerWith(engine: ReturnType<typeof recordingEngine>) {
  return createArrangementPlayer({
    engine,
    loadCatalogue: async () => ({ assets: ASSETS }),
    decode: async () => new FakeAudioBuffer(1, 48000, 48000) as unknown as AudioBuffer,
    fetchSfzText: async () => SFZ,
  });
}
const NOTES = [0, 1, 2, 3].map((beat) => ({ pitch: 64, startBeats: beat, lengthBeats: 0.25, velocity: 100 }));
describe("playing a v2 arrangement through the engine's sequencer", () => {
  it("hands the engine a pattern whose lane carries the notes' steps and pitches", async () => {
    const context = new FakeAudioContext();
    const engine = recordingEngine(context);
    const arrangement: ArrangementV2 = { songId: "s", sourceSlots: [], tracks: [{ id: "t1", kind: "synth", name: "Keys" }] };
    await playArrangementV2(arrangement, { t1: NOTES }, playerWith(engine));
    expect(engine.setPattern).toHaveBeenCalledTimes(1);
    const pattern = engine.setPattern.mock.calls[0]![0];
    const lane = pattern.tracks[0]!;
    expect(lane.steps.filter((value) => value !== 0)).toHaveLength(4);
    expect(lane.pitch?.[0]).toBe(64);
    expect(lane.pitch?.[4]).toBe(64);
    expect(lane.pitch?.[12]).toBe(64);
    expect(engine.play).toHaveBeenCalledTimes(1);
  });
  it("gives the engine the arrangement's own length and tempo, so a note in bar three has a step to land on", async () => {
    const context = new FakeAudioContext();
    const engine = recordingEngine(context);
    const arrangement: ArrangementV2 = { songId: "s", sourceSlots: [], tracks: [{ id: "t1", kind: "drumkit", name: "Kit" }], bars: 3, bpm: 96 };
    const noteStep = 4 * 33;
    await playArrangementV2(arrangement, { t1: [{ pitch: 36, startBeats: 33, lengthBeats: 0.25, velocity: 100 }] }, playerWith(engine));
    const pattern = engine.setPattern.mock.calls[0]![0];
    expect(pattern.totalSteps).toBeGreaterThanOrEqual(noteStep + 1);
    expect(pattern.tracks[0]!.steps[noteStep]).toBe(1);
    expect(pattern.bpm).toBe(96);
    expect(engine.setBpm).toHaveBeenCalledWith(96);
  });
  it("answers a press with a reason instead of throwing when the engine is not ready", async () => {
    const cold = createArrangementPlayer({
      engine: { audioContext: null, musicDestination: null },
      loadCatalogue: async () => ({ assets: ASSETS }),
    });
    const arrangement: ArrangementV2 = { songId: "s", sourceSlots: [], tracks: [{ id: "t1", kind: "synth", name: "Keys" }] };
    const result = await playArrangementV2(arrangement, { t1: NOTES }, cold);
    expect(result.reason).toMatch(/not ready/);
    expect(result.planned).toBe(0);
  });
});
describe("a sampler lane's steps", () => {
  it("resolves each step's note through the instrument and sounds it at the step's own time", async () => {
    const context = new FakeAudioContext();
    const engine = recordingEngine(context);
    const player = playerWith(engine);
    const arrangement: ArrangementV2 = { songId: "s", sourceSlots: [], tracks: [{ id: "t1", kind: "sampler", name: "Piano", sample: { assetId: "piano" } }], bpm: 120 };
    const result = await playArrangementV2(arrangement, { t1: [{ pitch: 40, startBeats: 0, lengthBeats: 0.25, velocity: 100 }, { pitch: 72, startBeats: 1, lengthBeats: 0.25, velocity: 100 }] }, player);
    expect(context.createdBufferSources).toHaveLength(2);
    expect(context.createdBufferSources[0]!.started[0]!.when).toBeCloseTo(0, 6);
    expect(context.createdBufferSources[1]!.started[0]!.when).toBeCloseTo(0.5, 6);
    expect(context.createdBufferSources[0]!.playbackRate.value).toBeCloseTo(1, 6);
    expect(context.createdBufferSources[1]!.playbackRate.value).toBeCloseTo(1, 6);
    expect(result.planned).toBeGreaterThan(0);
  });
  it("stops the notes it started when the arrangement is stopped", async () => {
    const context = new FakeAudioContext();
    const engine = recordingEngine(context);
    const player = createArrangementPlayer({
      engine,
      loadCatalogue: async () => ({ assets: ASSETS }),
      decode: async () => new FakeAudioBuffer(1, 48000, 48000) as unknown as AudioBuffer,
      fetchSfzText: async () => SFZ,
    });
    const arrangement: ArrangementV2 = { songId: "s", sourceSlots: [], tracks: [{ id: "t1", kind: "sampler", name: "Piano", sample: { assetId: "piano" } }] };
    await playArrangementV2(arrangement, { t1: [{ pitch: 40, startBeats: 0, lengthBeats: 0.25, velocity: 100 }] }, player);
    expect(player.stop!()).toBeGreaterThan(0);
    expect(context.createdBufferSources[0]!.stopCalls.length).toBeGreaterThan(0);
    expect(player.stop!()).toBe(0);
  });
});
describe("stopping an arrangement stops both halves", () => {
  function observableEngine(context: FakeAudioContext) {
    const clock: { step: number; playing: boolean; onStep?: (info: { step: number; time: number }) => void; onPlay?: () => void; onStop?: () => void; } = { step: 0, playing: false };
    const engine = {
      audioContext: context as never,
      musicDestination: context.createGain() as never,
      setPattern: vi.fn((_pattern: SequencerPattern) => undefined),
      setBpm: vi.fn((_bpm: number) => undefined),
      play: vi.fn(async () => {
        clock.playing = true;
        clock.onPlay?.();
      }),
      stop: vi.fn(() => {
        clock.playing = false;
        clock.step = 0;
        clock.onStop?.();
      }),
      getCurrentStep: () => clock.step,
      getIsPlaying: () => clock.playing,
      canReturnToStart: () => clock.playing || clock.step > 0,
      setOnStep: (cb: (info: { step: number; time: number }) => void) => {
        clock.onStep = cb;
      },
      setOnPlay: (cb: () => void) => {
        clock.onPlay = cb;
      },
      setOnStop: (cb: () => void) => {
        clock.onStop = cb;
      },
    };
    return { engine, clock };
  }
  it("calls the engine's own stop, which is what publishes CLOCK_STOP", async () => {
    const context = new FakeAudioContext();
    const { engine } = observableEngine(context);
    const player = playerWith(engine as never);
    const arrangement: ArrangementV2 = { songId: "s", sourceSlots: [], tracks: [{ id: "t1", kind: "synth", name: "Keys" }] };
    await playArrangementV2(arrangement, { t1: NOTES }, player);
    expect(engine.stop).not.toHaveBeenCalled();
    player.stop!();
    expect(engine.stop).toHaveBeenCalledTimes(1);
  });
  it("stops the transport before starting it again, so a second play replaces the first rather than layering it", async () => {
    const context = new FakeAudioContext();
    const { engine } = observableEngine(context);
    const player = playerWith(engine as never);
    const arrangement: ArrangementV2 = { songId: "s", sourceSlots: [], tracks: [{ id: "t1", kind: "synth", name: "Keys" }] };
    await playArrangementV2(arrangement, { t1: NOTES }, player);
    await playArrangementV2(arrangement, { t1: NOTES }, player);
    expect(engine.stop).toHaveBeenCalledTimes(1);
    expect(engine.stop.mock.invocationCallOrder[0]!).toBeLessThan(engine.play.mock.invocationCallOrder[1]!);
  });
  it("reports the transport's step and running state, and stops reporting when the view unsubscribes", () => {
    const context = new FakeAudioContext();
    const { engine, clock } = observableEngine(context);
    const player = playerWith(engine as never);
    const seen: Array<{ step: number; playing: boolean }> = [];
    const unsubscribe = player.transport!.subscribe((state) => seen.push(state));
    expect(player.transport!.read()).toEqual({ step: 0, playing: false });
    clock.step = 5;
    clock.onStep?.({ step: 5, time: 0 });
    expect(seen.at(-1)).toEqual({ step: 5, playing: true });
    clock.step = 0;
    clock.onStop?.();
    expect(seen.at(-1)).toEqual({ step: 0, playing: false });
    unsubscribe();
    clock.step = 9;
    clock.onStep?.({ step: 9, time: 1 });
    expect(seen).toHaveLength(2);
  });
  it("fans out to every subscriber, so a second playhead does not silently take the first one's place", () => {
    const context = new FakeAudioContext();
    const { engine, clock } = observableEngine(context);
    const player = playerWith(engine as never);
    const first: number[] = [];
    const second: number[] = [];
    const offFirst = player.transport!.subscribe((state) => first.push(state.step));
    player.transport!.subscribe((state) => second.push(state.step));
    clock.onStep?.({ step: 3, time: 0 });
    expect(first).toEqual([3]);
    expect(second).toEqual([3]);
    offFirst();
    clock.onStep?.({ step: 4, time: 1 });
    expect(first).toEqual([3]);
    expect(second).toEqual([3, 4]);
  });
});
describe("pausing an arrangement holds the transport's place, and resumes the sampler lanes from it", () => {
  function pausableEngine(context: FakeAudioContext) {
    const clock = { step: 0, playing: false, onStop: undefined as (() => void) | undefined };
    const engine = {
      audioContext: context as never,
      musicDestination: context.createGain() as never,
      setPattern: vi.fn((_pattern: SequencerPattern) => undefined),
      setBpm: vi.fn((_bpm: number) => undefined),
      play: vi.fn(async () => {
        clock.playing = true;
      }),
      stop: vi.fn(() => {
        clock.playing = false;
        clock.step = 0;
      }),
      pause: vi.fn(() => {
        clock.playing = false;
      }),
      getCurrentStep: () => clock.step,
      getIsPlaying: () => clock.playing,
      canReturnToStart: () => clock.playing || clock.step > 0,
      setOnStep: vi.fn(),
      setOnPlay: vi.fn(),
      setOnStop: vi.fn((cb: () => void) => {
        clock.onStop = cb;
      }),
    };
    return { engine, clock };
  }
  it("pauses rather than stops, and places the rest of the pass from the held step", async () => {
    const context = new FakeAudioContext();
    const { engine, clock } = pausableEngine(context);
    const player = playerWith(engine as never);
    const arrangement: ArrangementV2 = { songId: "s", sourceSlots: [], tracks: [{ id: "t1", kind: "sampler", name: "Piano", sample: { assetId: "piano" } }], bpm: 120 };
    const notes = { t1: [{ pitch: 40, startBeats: 0, lengthBeats: 0.25, velocity: 100 }, { pitch: 40, startBeats: 1, lengthBeats: 0.25, velocity: 100 }] };
    player.transport!.subscribe(() => undefined);
    await playArrangementV2(arrangement, notes, player);
    expect(context.createdBufferSources).toHaveLength(2);
    clock.step = 4;
    const silenced = player.pause();
    expect(silenced).toBe(2);
    for (const source of context.createdBufferSources) expect(source.stopCalls.length).toBeGreaterThan(0);
    expect(engine.pause).toHaveBeenCalledTimes(1);
    expect(engine.stop).not.toHaveBeenCalled();
    expect(clock.step).toBe(4);
    expect(clock.onStop).toBeDefined();
    const sourcesBeforeResume = context.createdBufferSources.length;
    await playArrangementV2(arrangement, notes, player);
    expect(engine.stop).not.toHaveBeenCalled();
    expect(engine.play).toHaveBeenCalledTimes(2);
    expect(context.createdBufferSources).toHaveLength(sourcesBeforeResume + 1);
    expect(context.createdBufferSources[sourcesBeforeResume]!.started[0]!.when).toBeCloseTo(0, 6);
  });
  it("is the stop, not the pause, that clears the held position", async () => {
    const context = new FakeAudioContext();
    const { engine, clock } = pausableEngine(context);
    const player = playerWith(engine as never);
    const arrangement: ArrangementV2 = { songId: "s", sourceSlots: [], tracks: [{ id: "t1", kind: "sampler", name: "Piano", sample: { assetId: "piano" } }], bpm: 120 };
    const notes = { t1: [{ pitch: 40, startBeats: 0, lengthBeats: 0.25, velocity: 100 }, { pitch: 40, startBeats: 1, lengthBeats: 0.25, velocity: 100 }] };
    await playArrangementV2(arrangement, notes, player);
    clock.step = 4;
    player.pause();
    player.stop!();
    const before = context.createdBufferSources.length;
    await playArrangementV2(arrangement, notes, player);
    expect(context.createdBufferSources).toHaveLength(before + 2);
  });
});
