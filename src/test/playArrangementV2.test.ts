import { describe, expect, it, vi } from "vitest";
import { playArrangementV2 } from "../audio/playArrangementV2";
import type { ArrangementV2 } from "../types/arrangementV2";
import type { SequencerPattern } from "../types/genre";
const player = () => ({ play: vi.fn(async (input: { pattern: SequencerPattern }) => ({ planned: input.pattern.tracks.length })) });
const capturingPlayer = () => {
  const calls: Array<{ samplerLanes: Array<{ sourceTrackId: string }> }> = [];
  return {
    calls,
    play: vi.fn(async (input: { pattern: SequencerPattern; samplerLanes: Array<{ sourceTrackId: string }> }) => {
      calls.push(input);
      return { planned: input.pattern.tracks.length };
    }),
  };
};
describe("playing a v2 arrangement", () => {
  it("hands the engine a lane for every sounding track, and reports what it planned", async () => {
    const engine = player();
    const arrangement: ArrangementV2 = { songId: "s", sourceSlots: [], tracks: [{ id: "t1", kind: "sampler", name: "Drums", sample: { assetId: "virtuosity-drums-basic" } }, { id: "t2", kind: "synth", name: "Bass" }] };
    const result = await playArrangementV2(arrangement, { t1: [{ pitch: 36, startBeats: 0, lengthBeats: 0.25, velocity: 100 }] }, engine as never);
    expect(engine.play).toHaveBeenCalledTimes(1);
    expect(result.compiledLanes).toBe(2);
    expect(result.planned).toBe(2);
  });
  it("hands the engine nothing when the only track is a folder, and says so", async () => {
    const engine = player();
    const arrangement: ArrangementV2 = { songId: "s", sourceSlots: [], tracks: [{ id: "f", kind: "folder", name: "Drums" }] };
    const result = await playArrangementV2(arrangement, {}, engine as never);
    expect(result.compiledLanes).toBe(0);
    expect(result.planned).toBe(0);
  });
  it("does not schedule a muted sampler lane, because the engine cannot silence a voice started outside it", async () => {
    const engine = capturingPlayer();
    const arrangement: ArrangementV2 = {
      songId: "s",
      sourceSlots: [],
      tracks: [{ id: "t1", kind: "sampler", name: "Muted", sample: { assetId: "a" }, muted: true }, { id: "t2", kind: "sampler", name: "Playing", sample: { assetId: "b" } }],
    };
    await playArrangementV2(arrangement, {}, engine as never);
    expect(engine.calls[0]!.samplerLanes.map((lane) => lane.sourceTrackId)).toEqual(["t2"]);
  });
  it("schedules only the soloed sampler lane when one track is soloed", async () => {
    const engine = capturingPlayer();
    const arrangement: ArrangementV2 = {
      songId: "s",
      sourceSlots: [],
      tracks: [{ id: "t1", kind: "sampler", name: "Soloed", sample: { assetId: "a" }, soloed: true }, { id: "t2", kind: "sampler", name: "Out", sample: { assetId: "b" } }],
    };
    await playArrangementV2(arrangement, {}, engine as never);
    expect(engine.calls[0]!.samplerLanes.map((lane) => lane.sourceTrackId)).toEqual(["t1"]);
  });
});
