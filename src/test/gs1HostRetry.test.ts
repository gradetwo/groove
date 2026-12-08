import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { DrumPattern } from "../types/genre";
const mocks = vi.hoisted(() => ({ createGs1Host: vi.fn() }));
vi.mock("../audio/gs1/Gs1Host", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../audio/gs1/Gs1Host")>();
  return { ...actual, createGs1Host: mocks.createGs1Host };
});
import { exportMasterWav } from "../audio/WavExporter";
import { setGs1RoutingEnabled } from "../audio/gs1/gs1Tracks";
setGs1OfflineCapability("usable");
import { installFakeOfflineAudioContext } from "./helpers/fakeAudio";
const PATTERN: DrumPattern = {
  genre_id: "chicago-house",
  bpm: 124,
  swing: 0,
  scale: "minorPentatonic",
  tracks: [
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
    setTuningNote: vi.fn(),
    noteOffAt: vi.fn(),
    dispose: vi.fn(),
  };
}
const ATTEMPTS_PER_HOST = 3;
describe("GS-1 host loading", () => {
  let restore: (() => void) | null = null;
  beforeEach(() => {
    mocks.createGs1Host.mockReset();
    restore = installFakeOfflineAudioContext();
    setGs1RoutingEnabled(true);
  });
  afterEach(() => {
    restore?.();
    restore = null;
    setGs1RoutingEnabled(true);
  });
  it("retries a failing host instead of giving up on the first attempt", async () => {
    mocks.createGs1Host.mockRejectedValue(new Error("transient fetch failure"));
    const result = await exportMasterWav(PATTERN, "chicago-house", { bpm: 124 });
    expect(mocks.createGs1Host).toHaveBeenCalledTimes(2 * ATTEMPTS_PER_HOST);
    expect(result.gs1HostFailures).toBe(2);
  });
  it("stops retrying as soon as an attempt succeeds", async () => {
    let call = 0;
    mocks.createGs1Host.mockImplementation(() => {
      call += 1;
      return call % 2 === 1 ? Promise.reject(new Error("first attempt fails")) : Promise.resolve(fakeHost());
    });
    const result = await exportMasterWav(PATTERN, "chicago-house", { bpm: 124 });
    expect(mocks.createGs1Host).toHaveBeenCalledTimes(2 * 2);
    expect(result.gs1HostFailures).toBe(0);
  });
  it("uses the first attempt when it works, and patches the voice it loaded", async () => {
    const hosts = [fakeHost(), fakeHost()];
    let call = 0;
    mocks.createGs1Host.mockImplementation(() => Promise.resolve(hosts[call++]));
    const result = await exportMasterWav(PATTERN, "chicago-house", { bpm: 124 });
    expect(mocks.createGs1Host).toHaveBeenCalledTimes(2);
    expect(result.gs1HostFailures).toBe(0);
    for (const host of hosts) {
      expect(host.setPatch).toHaveBeenCalledTimes(1);
      expect(host.output.connect).toHaveBeenCalledTimes(1);
      expect(host.noteOnAt.mock.calls.length).toBeGreaterThan(0);
    }
  });
  it("does not attempt a host at all when routing is off", async () => {
    setGs1RoutingEnabled(false);
    const result = await exportMasterWav(PATTERN, "chicago-house", { bpm: 124 });
    expect(mocks.createGs1Host).not.toHaveBeenCalled();
    expect(result.gs1HostFailures).toBe(0);
  });
});
