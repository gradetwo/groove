import { describe, it, expect, afterEach } from "vitest";
import { bufferHasAudio, bufferPeak, SILENT_RENDER_PEAK_THRESHOLD } from "../audio/renderSilence";
import { renderPatternOffline, renderPatternOfflineGuarded } from "../audio/WavExporter";
import type { DrumPattern } from "../types/genre";
import { FakeAudioBuffer, FakeOfflineAudioContext, installFakeOfflineAudioContext } from "./helpers/fakeAudio";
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
function emptiedBuffer(channels = 2, length = 1024): FakeAudioBuffer {
  return new FakeAudioBuffer(channels, length, 44100);
}
describe("an emptied buffer is silence, and silence is not audio", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
    setGs1RoutingEnabled(true);
  });
  it("says no to a buffer of digital silence at the correct frame count", () => {
    const buffer = emptiedBuffer(2, 165375);
    expect(buffer.length).toBe(165375);
    expect(bufferPeak(buffer)).toBe(0);
    expect(bufferHasAudio(buffer)).toBe(false);
  });
  it("says no to a buffer with no channels at all", () => {
    expect(bufferHasAudio(emptiedBuffer(0, 0))).toBe(false);
  });
  it("says no to a buffer whose only content is below −120 dBFS", () => {
    const buffer = emptiedBuffer(1, 512);
    buffer.getChannelData(0)[7] = SILENT_RENDER_PEAK_THRESHOLD / 2;
    expect(bufferPeak(buffer)).toBeGreaterThan(0);
    expect(bufferHasAudio(buffer)).toBe(false);
  });
  it("says yes to a buffer with one audible sample in it", () => {
    const buffer = emptiedBuffer(2, 512);
    buffer.getChannelData(1)[300] = 0.001;
    expect(bufferHasAudio(buffer)).toBe(true);
  });
});
describe("the renderer refuses to present a silent render as a success", () => {
  let restore: (() => void) | null = null;
  afterEach(() => {
    restore?.();
    restore = null;
    setGs1RoutingEnabled(true);
  });
  it("throws, naming what happened, when every attempt comes back silent", async () => {
    restore = installFakeOfflineAudioContext();
    FakeOfflineAudioContext.silenceLevel = 0;
    const problems: string[] = [];
    await expect(
      renderPatternOffline(PATTERN, { bpm: 124, onProblems: (p) => problems.push(...p) })
    ).rejects.toThrow(/silent render/i);
    await expect(renderPatternOffline(PATTERN, { bpm: 124 })).rejects.toThrow(/165375 frames|frames/);
    expect(problems.some((p) => /silent render on attempt 1/.test(p))).toBe(true);
  });
  it("returns a render that has signal in it, and reports no problem for it", async () => {
    restore = installFakeOfflineAudioContext();
    const problems: string[] = [];
    const buffer = await renderPatternOffline(PATTERN, { bpm: 124, onProblems: (p) => problems.push(...p) });
    expect(bufferHasAudio(buffer)).toBe(true);
    expect(problems.filter((p) => !/no configured sample mirror serves/.test(p))).toEqual([]);
  });
});
describe("the silence guard retries, and says so", () => {
  const silent = () => Promise.resolve(emptiedBuffer());
  const audible = () => {
    const buffer = emptiedBuffer();
    buffer.getChannelData(0).fill(0.25);
    return Promise.resolve(buffer);
  };
  it("returns the first attempt when it already has signal", async () => {
    let calls = 0;
    const problems: string[] = [];
    const buffer = await renderPatternOfflineGuarded(() => {
      calls += 1;
      return audible();
    }, problems);
    expect(calls).toBe(1);
    expect(problems).toEqual([]);
    expect(bufferHasAudio(buffer)).toBe(true);
  });
  it("retries a silent attempt and returns the recovered render, with the problem recorded", async () => {
    let calls = 0;
    const problems: string[] = [];
    const buffer = await renderPatternOfflineGuarded(() => {
      calls += 1;
      return calls === 1 ? silent() : audible();
    }, problems);
    expect(calls).toBe(2);
    expect(bufferHasAudio(buffer)).toBe(true);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/silent render on attempt 1 of \d+/);
  });
  it("stops at the attempt limit and throws rather than returning zeros", async () => {
    let calls = 0;
    const problems: string[] = [];
    await expect(
      renderPatternOfflineGuarded(() => {
        calls += 1;
        return silent();
      }, problems)
    ).rejects.toThrow(/silent render 4 time\(s\) in a row/);
    expect(calls).toBe(4);
    expect(problems).toHaveLength(3);
  });
  it("returns explained silence without retrying, and says why", async () => {
    let calls = 0;
    const problems: string[] = [];
    const buffer = await renderPatternOfflineGuarded(
      () => {
        calls += 1;
        return silent();
      },
      problems,
      4,
      () => ({ expectSilence: true, reason: 'every audio lane was reported as not playable (no sample "probe-impulse")' })
    );
    expect(calls).toBe(1);
    expect(bufferHasAudio(buffer)).toBe(false);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/no sound source/);
    expect(problems[0]).toMatch(/probe-impulse/);
  });
  it("still retries when the verdict says silence was not expected", async () => {
    let calls = 0;
    const problems: string[] = [];
    const buffer = await renderPatternOfflineGuarded(
      () => {
        calls += 1;
        return calls === 1 ? silent() : audible();
      },
      problems,
      4,
      () => ({ expectSilence: false })
    );
    expect(calls).toBe(2);
    expect(bufferHasAudio(buffer)).toBe(true);
    expect(problems[0]).toMatch(/the audio host returned a silent render/);
  });
});
