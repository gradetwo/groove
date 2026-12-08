import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { AudioEngine } from "../audio/AudioEngine";
import { renderPatternOffline } from "../audio/WavExporter";
import type { SequencerPattern } from "../types/genre";
import { FakeGainNode, FakeNode, FakeOfflineAudioContext, FakeStereoPannerNode, installFakeAudioContext, installFakeOfflineAudioContext } from "./helpers/fakeAudio";
interface StripShape {
  polarity: FakeNode;
  analyser: FakeNode | null;
  panner: FakeStereoPannerNode | null;
  spatialPanner: FakeNode | null;
  sendA: FakeGainNode;
  sendB: FakeGainNode;
}
function makePattern(over: { pan?: number; sendA?: number; sendB?: number } = {}): SequencerPattern {
  const steps = 8;
  return {
    genre_id: "send-tap-test",
    bpm: 120,
    swing: 0,
    scale: "C minor",
    totalSteps: steps,
    tracks: [
      {
        track_id: "kick",
        name: "Kick",
        instrument: "drum",
        steps: [1, 0, 0, 0, 1, 0, 0, 0],
        velocity: new Array(steps).fill(100),
        pitch: new Array(steps).fill(0),
        gate: new Array(steps).fill(0.8),
        volume: 0.8,
        pan: over.pan ?? -1,
        sendA: over.sendA ?? 1,
        sendB: over.sendB ?? 1,
        mute: false,
        solo: false,
      },
    ],
  } as unknown as SequencerPattern;
}
describe("track sends · post-pan tap point", () => {
  let restore: (() => void) | null = null;
  let restoreOffline: (() => void) | null = null;
  beforeEach(() => {
    restore = installFakeAudioContext();
  });
  afterEach(() => {
    restore?.();
    restoreOffline?.();
    restore = null;
    restoreOffline = null;
  });
  function strips(engine: AudioEngine): StripShape[] {
    return (engine as unknown as { trackStrips: StripShape[] }).trackStrips;
  }
  function hardPannedStrip(): { engine: AudioEngine; strip: StripShape } {
    const engine = new AudioEngine();
    engine.initAudioContext();
    engine.setPattern(makePattern());
    return { engine, strip: strips(engine)[0] };
  }
  it("feeds both sends from the panner, with the track's own pan applied", () => {
    const { engine, strip } = hardPannedStrip();
    expect(strip.panner, "the strip has no stereo panner to tap").toBeTruthy();
    expect(strip.panner!.pan.value).toBe(-1);
    expect(strip.sendA.incoming).toEqual([strip.panner]);
    expect(strip.sendB.incoming).toEqual([strip.panner]);
    expect(strip.sendA.incoming).not.toContain(strip.polarity);
    expect(strip.sendB.incoming).not.toContain(strip.polarity);
    engine.destroy();
  });
  it("keeps the tap after the panner when the analyser is in the path", () => {
    const engine = new AudioEngine();
    engine.enableTrackAnalysers(true);
    engine.setPattern(makePattern());
    const strip = strips(engine)[0];
    expect(strip.analyser, "the analyser was not inserted").toBeTruthy();
    expect(strip.analyser!.incoming).toContain(strip.polarity);
    expect(strip.panner!.incoming).toContain(strip.analyser);
    expect(strip.sendA.incoming).toEqual([strip.panner]);
    expect(strip.sendB.incoming).toEqual([strip.panner]);
    expect(strip.sendA.incoming).not.toContain(strip.analyser);
    engine.destroy();
  });
  it("keeps the tap after the panner in binaural monitoring", () => {
    const engine = new AudioEngine();
    engine.setSpatialMode(true);
    engine.setPattern(makePattern());
    const strip = strips(engine)[0];
    expect(strip.panner).toBeNull();
    expect(strip.spatialPanner).toBeTruthy();
    expect(strip.sendA.incoming).toEqual([strip.spatialPanner]);
    expect(strip.sendB.incoming).toEqual([strip.spatialPanner]);
    engine.destroy();
  });
  it("gives the offline renderer the same tap point as playback", async () => {
    restoreOffline = installFakeOfflineAudioContext();
    await renderPatternOffline(makePattern());
    const ctx = FakeOfflineAudioContext.lastInstance!;
    const panned = ctx.createdPanners.filter((p) => p.pan.value === -1);
    expect(panned, "the hard-panned track has no panner in the export").toHaveLength(1);
    const fedByPanner = ctx.createdGains.filter((g) => g.incoming.includes(panned[0]));
    expect(fedByPanner).toHaveLength(3);
  });
});
setGs1OfflineCapability("usable");
