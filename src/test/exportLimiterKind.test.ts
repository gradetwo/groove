import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
import { describe, it, expect, afterEach } from "vitest";
import { exportMasterWav, renderPatternOffline } from "../audio/WavExporter";
import type { DrumPattern } from "../types/genre";
import { installFakeOfflineAudioContext } from "./helpers/fakeAudio";
import { setGs1RoutingEnabled } from "../audio/gs1/gs1Tracks";
const PATTERN: DrumPattern = {
  genre_id: "deep-house",
  bpm: 124,
  swing: 0,
  scale: "minorPentatonic",
  tracks: [
    { name: "Kick", track_id: "kick", instrument: "kick", steps: [1, 0, 0, 0], volume: 0.9, pan: 0 },
    { name: "Snare", track_id: "snare", instrument: "snare", steps: [0, 0, 1, 0], volume: 0.8, pan: 0 },
  ],
};
describe("the export reports its master limiter", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
  });
  it("reports a kind at all, and reports the one the graph got", async () => {
    restore = installFakeOfflineAudioContext();
    const result = await exportMasterWav(PATTERN, "deep-house", { bpm: 124 });
    expect(result.limiterKind).toBe("fallback");
    let reported: string | null = null;
    await renderPatternOffline(PATTERN, {
      bpm: 124,
      onLimiterKind: (kind) => {
        reported = kind;
      },
    });
    expect(reported).toBe("fallback");
  });
  it("still returns a usable file when the limiter is degraded", async () => {
    restore = installFakeOfflineAudioContext();
    const result = await exportMasterWav(PATTERN, "deep-house", { bpm: 124 });
    expect(result.blob).toBeTruthy();
    expect(result.filename).toBe("deep-house_master_124bpm.wav");
    expect(result.durationSec).toBeGreaterThan(0);
  });
});
describe("a GS-1 voice that could not load is reported", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
    setGs1RoutingEnabled(true);
  });
  const GS1_PATTERN: DrumPattern = {
    genre_id: "chicago-house",
    bpm: 124,
    swing: 0,
    scale: "minorPentatonic",
    tracks: [
      { name: "Chords", track_id: "chords", instrument: "m1_organ", steps: [1, 0, 0, 0], volume: 0.8, pan: 0 },
      { name: "Lead", track_id: "lead", instrument: "saw_lead", steps: [1, 0, 0, 0], volume: 0.8, pan: 0 },
    ],
  };
  it("counts every routed track whose host could not load", async () => {
    restore = installFakeOfflineAudioContext();
    setGs1RoutingEnabled(true);
    const result = await exportMasterWav(GS1_PATTERN, "chicago-house", { bpm: 124 });
    expect(result.gs1HostFailures).toBe(2);
  });
  it("reports nothing when GS-1 routing is off, because then nothing is lost", async () => {
    restore = installFakeOfflineAudioContext();
    setGs1RoutingEnabled(false);
    const result = await exportMasterWav(GS1_PATTERN, "chicago-house", { bpm: 124 });
    expect(result.gs1HostFailures).toBe(0);
  });
});
setGs1OfflineCapability("usable");
