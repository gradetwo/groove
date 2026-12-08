import { describe, expect, it } from "vitest";
import { startSamplerNote } from "../audio/samplerVoice";
import { FakeAudioBuffer, FakeAudioContext } from "./helpers/fakeAudio";
const buffer = new FakeAudioBuffer(1, 48000, 48000) as unknown as AudioBuffer;
describe("starting a sampler note", () => {
  it("plays the buffer at the ratio, which is what makes it a note rather than a recording", () => {
    const context = new FakeAudioContext();
    const voice = startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 2 });
    expect(context.createdBufferSources).toHaveLength(1);
    expect(context.createdBufferSources[0]!.playbackRate.value).toBe(2);
    expect(voice.ratio).toBe(2);
  });
  it("refuses a rate that is not a pitch, rather than producing a source that cannot advance", () => {
    for (const ratio of [0, -2, Number.NaN]) {
      const context = new FakeAudioContext();
      const voice = startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio });
      expect(voice.ratio).toBe(1);
      expect(context.createdBufferSources[0]!.playbackRate.value).toBe(1);
    }
  });
  it("applies the track's level to the voice, so an audition sounds mixed rather than dry", () => {
    const context = new FakeAudioContext();
    startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1, gainDb: -6 });
    const gain = context.createdGains.at(-1)!;
    expect(gain.gain.value).toBeCloseTo(0.501, 2);
  });
  it("starts at the given time and for the given length, and can be stopped", () => {
    const context = new FakeAudioContext();
    const voice = startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1, whenSeconds: 1.5, seconds: 0.25 });
    const source = context.createdBufferSources[0]!;
    expect(source.started).toEqual([{ when: 1.5, offset: 0, duration: 0.25 }]);
    voice.stop(2);
    voice.stop(2);
    expect(source.stopCalls.length).toBe(2);
  });
  it("plays the whole sample when no length is given, which is what a held key means", () => {
    const context = new FakeAudioContext();
    startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1 });
    expect(context.createdBufferSources[0]!.started[0]!.duration).toBeUndefined();
  });
});
describe("the release a note can be given", () => {
  it("fades the note out rather than cutting it, and still ends it at the same instant", () => {
    const context = new FakeAudioContext();
    startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1, whenSeconds: 1, seconds: 2, releaseSeconds: 0.25 });
    const source = context.createdBufferSources[0]!;
    const gain = context.createdGains.at(-1)!;
    expect(source.started).toEqual([{ when: 1, offset: 0 }]);
    expect(source.stopCalls).toEqual([3.005]);
    expect(gain.gain.events).toEqual([{ type: "setValueAtTime", value: 1, time: 2.75 }, { type: "linearRampToValueAtTime", value: 0, time: 3 }]);
  });
  it("shortens the release rather than the note when the note is shorter than the release", () => {
    const context = new FakeAudioContext();
    startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1, whenSeconds: 0, seconds: 0.125, releaseSeconds: 0.25 });
    const gain = context.createdGains.at(-1)!;
    expect(gain.gain.events).toEqual([{ type: "setValueAtTime", value: 1, time: 0.075 }, { type: "linearRampToValueAtTime", value: 0, time: 0.125 }]);
    expect(context.createdBufferSources[0]!.stopCalls).toEqual([0.13]);
  });
  it("does not let a key release cut into a scheduled fade", () => {
    const context = new FakeAudioContext();
    const voice = startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1, whenSeconds: 1, seconds: 2, releaseSeconds: 0.25 });
    voice.stop(1.5);
    expect(context.createdBufferSources[0]!.stopCalls).toEqual([3.005]);
    expect(voice.ended).toBe(true);
  });
});
describe("carrying a voice into the next note", () => {
  function valueAt(param: { events: Array<{ type: string; value: number; time: number }> }, time: number): number {
    let value = 0;
    let last: { value: number; time: number } | undefined;
    for (const event of param.events) {
      if (event.type === "linearRampToValueAtTime") {
        if (!last) value = event.value;
        else if (time >= event.time) value = event.value;
        else if (time <= last.time) value = last.value;
        else value = last.value + ((event.value - last.value) * (time - last.time)) / (event.time - last.time);
        last = { value: event.value, time: event.time };
        continue;
      }
      if (event.time > time) break;
      value = event.value;
      last = { value: event.value, time: event.time };
    }
    return value;
  }
  it("keeps the recording playing and moves its rate and its end, instead of starting a second one", () => {
    const context = new FakeAudioContext();
    const voice = startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1, whenSeconds: 0, seconds: 4.25, releaseSeconds: 0.25 });
    const source = context.createdBufferSources[0]!;
    expect(source.stopCalls).toEqual([4.255]);
    const carried = voice.takeOver({ ratio: 1.1224620483, atSeconds: 4, endsAtSeconds: 8.25, releaseSeconds: 0.25 });
    expect(carried).toBe(true);
    expect(context.createdBufferSources).toHaveLength(1);
    expect(source.started).toEqual([{ when: 0, offset: 0 }]);
    expect(source.playbackRate.events).toEqual([{ type: "setValueAtTime", value: 1, time: 4 }, { type: "setValueAtTime", value: 1.1224620483, time: 4 }]);
    expect(voice.ratio).toBe(1);
    expect(voice.currentRatio).toBe(1.1224620483);
    expect(source.stopCalls).toEqual([4.255, 8.255]);
  });
  it("does not jump the level at the join, even when a release ramp is already in flight", () => {
    const context = new FakeAudioContext();
    const voice = startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1, whenSeconds: 0, seconds: 4.25, releaseSeconds: 0.25 });
    const gain = context.createdGains.at(-1)!;
    const before = valueAt(gain.gain, 4.2);
    expect(before).toBeCloseTo(0.2, 6);
    voice.takeOver({ ratio: 1, atSeconds: 4.2, endsAtSeconds: 8.25, releaseSeconds: 0.25 });
    const after = valueAt(gain.gain, 4.2);
    expect(after).toBeCloseTo(before, 6);
    expect(gain.gain.events.at(-1)).toEqual({ type: "linearRampToValueAtTime", value: 0, time: 8.25 });
  });
  it("refuses to carry a voice whose length was scheduled inside the node", () => {
    const context = new FakeAudioContext();
    const voice = startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1, whenSeconds: 0, seconds: 4.25 });
    expect(context.createdBufferSources[0]!.started).toEqual([{ when: 0, offset: 0, duration: 4.25 }]);
    expect(voice.takeOver({ ratio: 2, atSeconds: 4, endsAtSeconds: 8.25 })).toBe(false);
    expect(context.createdBufferSources[0]!.stopCalls).toEqual([]);
    expect(context.createdBufferSources[0]!.playbackRate.events).toEqual([]);
    expect(voice.currentRatio).toBe(1);
  });
  it("refuses to carry a voice that is no longer sounding", () => {
    const context = new FakeAudioContext();
    const voice = startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1, whenSeconds: 0 });
    voice.fadeOut(0.05);
    expect(voice.ended).toBe(true);
    expect(voice.takeOver({ ratio: 2, atSeconds: 0.1, endsAtSeconds: 4 })).toBe(false);
  });
  it("slides to the new rate only when the caller asks for a glide", () => {
    const context = new FakeAudioContext();
    const voice = startSamplerNote({ context: context as never, destination: context.createGain() as never, buffer, ratio: 1, whenSeconds: 0, seconds: 4.25, releaseSeconds: 0.25 });
    voice.takeOver({ ratio: 2, atSeconds: 4, endsAtSeconds: 8.25, glideSeconds: 0.05 });
    expect(context.createdBufferSources[0]!.playbackRate.events.at(-1)).toEqual({ type: "linearRampToValueAtTime", value: 2, time: 4.05 });
  });
});
