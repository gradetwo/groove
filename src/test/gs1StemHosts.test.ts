import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { DrumPattern } from "../types/genre";
const mocks = vi.hoisted(() => ({ createGs1Host: vi.fn() }));
vi.mock("../audio/gs1/Gs1Host", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../audio/gs1/Gs1Host")>();
  return { ...actual, createGs1Host: mocks.createGs1Host };
});
import { renderPatternOffline, exportStemsWav } from "../audio/WavExporter";
import { setGs1RoutingEnabled } from "../audio/gs1/gs1Tracks";
setGs1OfflineCapability("usable");
import { installFakeOfflineAudioContext } from "./helpers/fakeAudio";
const PATTERN: DrumPattern = {
  genre_id: "chicago-house",
  bpm: 124,
  swing: 0,
  scale: "minorPentatonic",
  tracks: [
    { name: "Kick", track_id: "kick", instrument: "kick_909", steps: [1, 0, 0, 0], volume: 0.9, pan: 0 },
    { name: "Chords", track_id: "chords", instrument: "m1_organ", steps: [1, 0, 0, 0], volume: 0.8, pan: 0 },
    { name: "Lead", track_id: "lead", instrument: "saw_lead", steps: [1, 0, 0, 0], volume: 0.8, pan: 0 },
  ],
};
function fakeHost() {
  return {
    ready: Promise.resolve(),
    setPatch: vi.fn(),
    setModRoute: () => undefined,
    output: { connect: vi.fn() },
    noteOnAt: vi.fn(),
    noteOffAt: vi.fn(),
    setTuningNote: vi.fn(),
    dispose: vi.fn(),
  };
}
describe("GS-1 hosts in stem renders", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    mocks.createGs1Host.mockReset();
    mocks.createGs1Host.mockImplementation(() => Promise.resolve(fakeHost()));
    restore = installFakeOfflineAudioContext();
    setGs1RoutingEnabled(true);
  });
  afterEach(() => {
    restore?.();
    restore = null;
    setGs1RoutingEnabled(true);
  });
  it("builds exactly one host when the stem's own track is routed", async () => {
    await renderPatternOffline(PATTERN, { bpm: 124, stemTrackIdx: 1 });
    expect(mocks.createGs1Host).toHaveBeenCalledTimes(1);
  });
  it("builds no host when the stem's track is not a GS-1 role", async () => {
    await renderPatternOffline(PATTERN, { bpm: 124, stemTrackIdx: 0 });
    expect(mocks.createGs1Host).not.toHaveBeenCalled();
  });
  it("still builds one host per routed track for a full master render", async () => {
    await renderPatternOffline(PATTERN, { bpm: 124 });
    expect(mocks.createGs1Host).toHaveBeenCalledTimes(2);
  });
  it("costs one export two hosts, not one per stem per role", async () => {
    const stems = await exportStemsWav(PATTERN, "chicago-house", { bpm: 124 });
    expect(stems).toHaveLength(3);
    expect(mocks.createGs1Host).toHaveBeenCalledTimes(2);
    for (const stem of stems) expect(stem.gs1HostFailures).toBe(0);
  });
});
describe("GS-1 · the per-note variation reaches the shipping voice", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    mocks.createGs1Host.mockReset();
    mocks.createGs1Host.mockImplementation(() => Promise.resolve(fakeHost()));
    restore = installFakeOfflineAudioContext();
    setGs1RoutingEnabled(true);
  });
  afterEach(() => {
    restore?.();
    restore = null;
  });
  it("sends a tuning offset per routed note, and none when the variation is off", async () => {
    const { renderPatternOffline } = await import("../audio/WavExporter");
    const withVariation = await renderPatternOffline(PATTERN, { noteVariation: true, bars: 1 });
    const hostsAfterOn = mocks.createGs1Host.mock.results.map((result) => result.value);
    const tuningCalls = await Promise.all(
      hostsAfterOn.map(
        async (host) => (await host) as unknown as { noteOnAt: { mock: { calls: unknown[][] } } }
      )
    );
    const offsetsOn = tuningCalls.flatMap((host) =>
      host.noteOnAt.mock.calls.map((call) => call[4]).filter((cents): cents is number => typeof cents === "number")
    );
    expect(offsetsOn.length, "at least one routed note carries a tuning offset").toBeGreaterThan(0);
    for (const cents of offsetsOn) expect(Math.abs(cents)).toBeLessThanOrEqual(12.001);
    mocks.createGs1Host.mockClear();
    const withoutVariation = await renderPatternOffline(PATTERN, { noteVariation: false, bars: 1 });
    const hostsAfterOff = mocks.createGs1Host.mock.results.map((result) => result.value);
    const offsetsOff = (
      await Promise.all(
        hostsAfterOff.map(
          async (host) => (await host) as unknown as { noteOnAt: { mock: { calls: unknown[][] } } }
        )
      )
    ).flatMap((host) => host.noteOnAt.mock.calls.filter((call) => typeof call[4] === "number"));
    expect(offsetsOff, "the escape hatch sends nothing at all").toEqual([]);
    expect(withVariation.numberOfChannels).toBe(withoutVariation.numberOfChannels);
  });
});
