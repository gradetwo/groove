import { describe, expect, it } from "vitest";
import { compileArrangementToLanes, compileArrangementToSongInput } from "../data/arrangementCompile";
import { planAudioLaneEvents } from "../audio/audioLanePlan";
import type { SampleAsset } from "../data/sampleCatalogue";
import type { ArrangementV2 } from "../types/arrangementV2";
const arrangement: ArrangementV2 = { songId: "s", sourceSlots: ["A"], tracks: [{ id: "t1", kind: "sampler", name: "Drums", sample: { assetId: "virtuosity-drums-basic" } }] };
describe("a v2 arrangement reaching the planner", () => {
  it("plans lane events for a sampler track, so an audio track is audible rather than only compilable", () => {
    const song = compileArrangementToSongInput(arrangement, { t1: [0, 1, 2, 3].map((beat) => ({ pitch: 36, startBeats: beat, lengthBeats: 0.25, velocity: 100 })) }) as never;
    const asset: SampleAsset = { assetId: "virtuosity-drums-basic", name: "Virtuosity Drums", kind: "one-shot", seconds: 1 };
    const plan = planAudioLaneEvents(song, [asset]);
    const events = (plan as { events?: unknown[] }).events ?? [];
    expect(events.length).toBeGreaterThan(0);
  });
  it("plans nothing for an arrangement whose only track is a folder", () => {
    const onlyFolder: ArrangementV2 = { songId: "s", sourceSlots: [], tracks: [{ id: "f", kind: "folder", name: "Drums" }] };
    const song = compileArrangementToSongInput(onlyFolder) as never;
    const folderAsset: SampleAsset = { assetId: "virtuosity-drums-basic", name: "Virtuosity Drums", kind: "one-shot", seconds: 1 };
    const events = ((planAudioLaneEvents(song, [folderAsset]) as { events?: unknown[] }).events ?? []) as unknown[];
    expect(events.length).toBe(0);
  });
});
describe("the compile's own output, which a cast could hide", () => {
  it("writes steps as 0/1 numbers and pitches as numbers, whatever the model holds", () => {
    const arrangement = { songId: "s", sourceSlots: [] as string[], tracks: [{ id: "t1", kind: "synth" as const, name: "Keys" }] };
    const lanes = compileArrangementToLanes(arrangement as never, { t1: [{ pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 }, { pitch: 64, startBeats: 1, lengthBeats: 0.5, velocity: 100 }] });
    const steps = lanes[0]!.track.steps ?? [];
    expect(steps.every((value) => typeof value === "number")).toBe(true);
    expect(steps.filter((value) => value !== 0)).toHaveLength(2);
    const pitches = lanes[0]!.track.pitch ?? [];
    expect(pitches.every((value) => typeof value === "number")).toBe(true);
    expect(pitches.filter((value) => value !== 0)).toEqual([60, 64]);
  });
  it("plans one event per lane per bar, which is why the planner cannot catch a broken lane", () => {
    const arrangement = { songId: "s", sourceSlots: [] as string[], tracks: [{ id: "t1", kind: "sampler" as const, name: "Drums", sample: { assetId: "virtuosity-drums-basic" } }] };
    const song = compileArrangementToSongInput(arrangement as never, {
      t1: [0, 1, 2, 3].map((beat) => ({ pitch: 36, startBeats: beat, lengthBeats: 0.25, velocity: 100 })),
    });
    const asset: SampleAsset = { assetId: "virtuosity-drums-basic", name: "Virtuosity Drums", kind: "one-shot", seconds: 1 };
    const plan = planAudioLaneEvents(song as never, [asset]) as { events?: { laneId?: string; atBar?: number }[] };
    expect(plan.events).toHaveLength(1);
    const lane = (song as { clips: { A: { tracks: { steps?: number[] }[] } } }).clips.A.tracks[0]!;
    expect((lane.steps ?? []).filter((value) => value !== 0)).toHaveLength(4);
  });
});
