import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { ChannelStrip } from "../audio/ChannelStripDsp";
import { resolveTrackInsert, type TrackInsertParams } from "../data/trackInsert";
import { INSERT_AUTOMATION_PARAMETERS, AUTOMATION_RANGES } from "../data/automation";
class RecordingContext {
  currentTime = 0;
  sampleRate = 44100;
  readonly createdFilters: Array<{ type: string; frequency: { events: Array<{ value: number; time: number }> }; Q: { events: Array<{ value: number; time: number }> }; gain: { events: Array<{ value: number; time: number }> } }> = [];
  readonly createdGains: unknown[] = [];
  readonly createdOscillators: unknown[] = [];
  private param() {
    return { value: 0, events: [] as Array<{ value: number; time: number }>, setValueAtTime(v: number, t: number) { this.value = v; this.events.push({ value: v, time: t }); return this; }, cancelScheduledValues() { return this; }, setTargetAtTime(v: number) { this.value = v; return this; }, linearRampToValueAtTime() { return this; } };
  }
  createGain() {
    const node = { gain: this.param(), connect: () => node, disconnect: () => {}, };
    this.createdGains.push(node);
    return node as never;
  }
  createBiquadFilter() {
    const node = {
      type: "lowpass",
      frequency: this.param(),
      Q: this.param(),
      gain: this.param(),
      connect: () => node,
      disconnect: () => {},
    };
    this.createdFilters.push(node as never);
    return node as never;
  }
  createDynamicsCompressor() {
    return { threshold: this.param(), knee: this.param(), ratio: this.param(), attack: this.param(), release: this.param(), reduction: 0, connect: () => {}, disconnect: () => {} } as never;
  }
  createWaveShaper() {
    return { curve: null, oversample: "none", connect: () => {}, disconnect: () => {} } as never;
  }
  createDelay() { return { delayTime: this.param(), connect: () => {}, disconnect: () => {} } as never; }
  createOscillator() { return { frequency: this.param(), start: () => {}, stop: () => {}, connect: () => {}, disconnect: () => {} } as never; }
  createChannelSplitter() { return { connect: () => {}, disconnect: () => {} } as never; }
  createChannelMerger() { return { connect: () => {}, disconnect: () => {} } as never; }
}
const bands = (ctx: RecordingContext) => [
  ctx.createdFilters.find((f) => f.type === "lowshelf")!,
  ctx.createdFilters.find((f) => f.type === "peaking")!,
  ctx.createdFilters.find((f) => f.type === "highshelf")!,
];
function build(params?: Partial<TrackInsertParams>) {
  const ctx = new RecordingContext();
  const strip = new ChannelStrip(ctx as unknown as BaseAudioContext, { ...resolveTrackInsert("chords"), ...params });
  return { ctx, strip, bands: bands(ctx) };
}
let built: ReturnType<typeof build> | null = null;
beforeEach(() => {
  built = null;
});
afterEach(() => {
  built = null;
});
describe("an automated EQ band", () => {
  it("⭐ schedules onto the band's own AudioParam, at the time it was given", () => {
    built = build();
    built.strip.scheduleInsertParam("low.gainDb", 6, 1.25);
    const low = built.bands[0]!;
    expect(low.gain.events.at(-1)).toEqual({ value: 6, time: 1.25 });
    built.strip.scheduleInsertParam("mid.hz", 1200, 2);
    expect(built.bands[1]!.frequency.events.at(-1)).toEqual({ value: 1200, time: 2 });
    built.strip.scheduleInsertParam("high.q", 3, 3);
    expect(built.bands[2]!.Q.events.at(-1)).toEqual({ value: 3, time: 3 });
  });
  it("⭐ switches a bypassed band on when its lane runs, because a curve on a silent band is inaudible", () => {
    built = build({ low: { enabled: false, hz: 200, gainDb: 0, q: 0.8 } });
    expect(built.strip.getParams().low.enabled, "the static state is off to begin with").toBe(false);
    built.strip.scheduleInsertParam("low.gainDb", 5, 0.5);
    expect(built.strip.getParams().low.enabled, "a running lane switches its own band on").toBe(true);
    built.strip.scheduleInsertParam("low.gainDb", 5, 0.75);
    expect(built.bands[0]!.gain.events.at(-1)).toEqual({ value: 5, time: 0.75 });
  });
  it("⭐ clamps to the band's own range rather than to the level's", () => {
    built = build();
    built.strip.scheduleInsertParam("mid.gainDb", 99, 0);
    expect(built.bands[1]!.gain.events.at(-1)!.value).toBe(AUTOMATION_RANGES["mid.gainDb"].max);
    built.strip.scheduleInsertParam("high.hz", 1, 0);
    expect(built.bands[2]!.frequency.events.at(-1)!.value).toBe(AUTOMATION_RANGES["high.hz"].min);
  });
  it("ignores a name that is not a band field, rather than failing a step", () => {
    built = build();
    expect(() => built!.strip.scheduleInsertParam("nope.nope", 1, 0)).not.toThrow();
    expect(() => built!.strip.scheduleInsertParam("compThresholdDb", 1, 0)).not.toThrow();
  });
  it("⭐ offers exactly the band fields it can carry, so a selector cannot offer a lane with no axis", () => {
    expect(INSERT_AUTOMATION_PARAMETERS.length, "three bands × three fields").toBe(9);
    for (const parameter of INSERT_AUTOMATION_PARAMETERS) {
      expect(parameter.split(".")).toHaveLength(2);
      expect(AUTOMATION_RANGES[parameter], `${parameter} has a range`).toBeDefined();
    }
  });
});
