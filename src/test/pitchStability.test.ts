import { describe, expect, it } from "vitest";
import { measurePitch, measureToneHz } from "../../scripts/lib/pitch.mjs";
const RATE = 44100;
function tone(hz: number, seconds = 1, phase = 0) {
  const frames = Math.round(RATE * seconds);
  const data = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) data[i] = Math.sin(2 * Math.PI * hz * (i / RATE) + phase);
  let peak = 0;
  let sumSquares = 0;
  for (let i = 0; i < frames; i += 1) {
    const magnitude = Math.abs(data[i]!);
    if (magnitude > peak) peak = magnitude;
    sumSquares += data[i]! * data[i]!;
  }
  return { sampleRate: RATE, channels: 1, frames, data: [data], peak, rms: Math.sqrt(sumSquares / frames), durationSeconds: seconds } as unknown as Parameters<typeof measurePitch>[0];
}
const measured = (wav: Parameters<typeof measurePitch>[0], fromSeconds = 0.08, length = 0.22) =>
  measurePitch(wav, { fromSeconds, toSeconds: fromSeconds + length })?.hz ?? NaN;
describe("the pitch estimator", () => {
  it("measures a pure tone to well inside a tenth of a percent", () => {
    for (const hz of [110, 220, 440, 880, 1760]) {
      const error = Math.abs(measured(tone(hz)) - hz) / hz;
      expect(error, `${hz} Hz measured ${measured(tone(hz)).toFixed(3)}`).toBeLessThan(0.001);
    }
  });
  it("gives the same answer for the same tone written twice, which is what failed", () => {
    for (const hz of [220, 440, 880]) {
      const first = measured(tone(hz));
      const second = measured(tone(hz, 1, 1e-6));
      expect(Math.abs(first - second) / first, `${hz} Hz: ${first.toFixed(3)} vs ${second.toFixed(3)}`).toBeLessThan(0.001);
    }
  });
  it("keeps working when the segment starts at a different phase", () => {
    for (const phase of [0, 0.5, 1.5]) {
      expect(Math.abs(measured(tone(440, 1, phase)) - 440) / 440).toBeLessThan(0.001);
    }
  });
  it("does not claim a confident pitch for a signal that has none", () => {
    const seconds = 0.4;
    const frames = Math.round(RATE * seconds);
    const sweep = new Float32Array(frames);
    for (let i = 0; i < frames; i += 1) {
      const t = i / RATE;
      const hz = 200 + ((2000 - 200) * t) / seconds;
      sweep[i] = Math.sin(2 * Math.PI * (200 * t + ((2000 - 200) * t * t) / (2 * seconds)));
      void hz;
    }
    const result = measurePitch({ sampleRate: RATE, channels: 1, frames, data: [sweep], peak: 1, rms: 0.7, durationSeconds: seconds } as unknown as Parameters<typeof measurePitch>[0], { fromSeconds: 0.05, toSeconds: 0.35 });
    expect(result === null || result.confidence < 0.9).toBe(true);
  });
  it("refuses a segment too short to measure rather than guessing", () => {
    expect(measurePitch(tone(440), { fromSeconds: 0, toSeconds: 0.001 })).toBeNull();
  });
});
describe("the tone measurement", () => {
  const RATE = 44100;
  function tone(hz: number, { seconds = 0.4, decayDb = 0, phase = 0 }: { seconds?: number; decayDb?: number; phase?: number } = {}) {
    const frames = Math.round(RATE * seconds);
    const data = new Float32Array(frames);
    for (let i = 0; i < frames; i += 1) {
      const progress = i / frames;
      const amplitude = Math.pow(10, (-decayDb * progress) / 20);
      data[i] = amplitude * Math.sin(2 * Math.PI * hz * (i / RATE) + phase);
    }
    return { sampleRate: RATE, channels: 1, frames, data: [data] };
  }
  const measured = (wav: ReturnType<typeof tone>) => measureToneHz(wav, { fromSeconds: 0.05, toSeconds: 0.35 });
  it("measures a plain tone to within a fiftieth of a percent", () => {
    for (const hz of [110, 220, 440, 880, 1760]) {
      const found = measured(tone(hz));
      expect(found, `${hz} Hz measured nothing`).not.toBeNull();
      expect(Math.abs(found!.hz - hz) / hz, `${hz} Hz measured ${found!.hz.toFixed(3)}`).toBeLessThan(0.0002);
    }
  });
  it("gives the same answer twice, which is what autocorrelation could not do", () => {
    for (const hz of [220, 440, 880]) {
      const first = measured(tone(hz))!.hz;
      const second = measured(tone(hz, { phase: 1e-6 }))!.hz;
      expect(Math.abs(first - second) / first, `${hz} Hz: ${first.toFixed(3)} vs ${second.toFixed(3)}`).toBeLessThan(0.0002);
    }
  });
  it("measures a decaying tone as the same pitch, which is what zero crossings could not do", () => {
    for (const hz of [220, 440, 880]) {
      const steady = measured(tone(hz))!.hz;
      const decaying = measured(tone(hz, { decayDb: 40 }))!.hz;
      expect(Math.abs(steady - decaying) / steady, `${hz} Hz: ${steady.toFixed(3)} steady vs ${decaying.toFixed(3)} decaying`).toBeLessThan(0.001);
    }
  });
  it("does not claim a confident pitch for a signal that has none", () => {
    const seconds = 0.4;
    const frames = Math.round(RATE * seconds);
    const sweep = new Float32Array(frames);
    for (let i = 0; i < frames; i += 1) {
      const t = i / RATE;
      sweep[i] = Math.sin(2 * Math.PI * (200 * t + ((2000 - 200) * t * t) / (2 * seconds)));
    }
    const found = measureToneHz({ sampleRate: RATE, channels: 1, frames, data: [sweep] }, { fromSeconds: 0.05, toSeconds: 0.35 });
    expect(found === null || found.confidence < 0.9).toBe(true);
  });
  it("refuses a segment too short to say anything", () => {
    expect(measureToneHz(tone(440, { seconds: 0.002 }), {})).toBeNull();
  });
});
