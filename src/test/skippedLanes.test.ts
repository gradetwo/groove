import { describe, expect, it } from "vitest";
import { audioLaneReplyFields } from "../../mcp/pattern";
import type { OfflineAudioLaneReport } from "../../src/audio/offlineAudioLanes";
import type { LegatoJoinReading } from "../../src/audio/legatoJoin";
import type { LegatoVoiceReading } from "../../src/audio/legatoVoices";
const report = (overrides: Partial<OfflineAudioLaneReport> = {}): OfflineAudioLaneReport => ({ lanes: [], events: 0, problems: [], ...overrides });
describe("the audio-lane fields of a render reply", () => {
  it("says nothing at all for a render with no audio lane, which is the additive promise", () => {
    expect(audioLaneReplyFields(report())).toEqual({});
    expect(audioLaneReplyFields(undefined)).toEqual({});
  });
  it("does **not** claim a lane was skipped when its bytes reached the mix", () => {
    const fields = audioLaneReplyFields(report({ lanes: [{ trackIndex: 0, track_id: "audio", laneId: "riser", name: "Riser" }], events: 1 }));
    expect(fields.skippedLanes).toBeUndefined();
    expect(fields).toEqual({ renderedAudioLanes: [{ track_id: "audio", laneId: "riser", name: "Riser" }] });
  });
  it("names a lane that could not be mixed, with the reason and the asset it named", () => {
    const fields = audioLaneReplyFields(
      report({
        problems: [
          { trackIndex: 1, track_id: "audio", laneId: "vox", name: "Vox Chop", assetId: "not-in-the-catalogue", reason: 'no sample "not-in-the-catalogue" — the catalogue holds riser' },
        ],
      })
    );
    const skipped = fields.skippedLanes as Array<Record<string, unknown>>;
    expect(skipped).toHaveLength(1);
    expect(skipped[0]).toMatchObject({ track_id: "audio", laneId: "vox", name: "Vox Chop", assetId: "not-in-the-catalogue" });
    expect(String(skipped[0]!.reason)).toMatch(/not-in-the-catalogue/);
    expect(String(fields.skippedNote)).toMatch(/each entry names the lane and why/);
  });
  it("names the rendered lanes and the dropped ones from the same report, without conflating them", () => {
    const fields = audioLaneReplyFields(
      report({ lanes: [{ trackIndex: 0, track_id: "audio", name: "Rendered" }], problems: [{ trackIndex: 1, track_id: "audio", name: "Dropped", reason: "no sample" }] })
    );
    expect((fields.renderedAudioLanes as unknown[]).length).toBe(1);
    expect((fields.skippedLanes as unknown[]).length).toBe(1);
    expect((fields.renderedAudioLanes as Array<Record<string, unknown>>)[0]!.name).toBe("Rendered");
    expect((fields.skippedLanes as Array<Record<string, unknown>>)[0]!.name).toBe("Dropped");
  });
  it("lists a partly-rendered lane under both, because the rest of it did reach the mix", () => {
    const fields = audioLaneReplyFields(
      report({
        lanes: [{ trackIndex: 0, track_id: "audio", name: "Kit" }],
        events: 3,
        problems: [{ trackIndex: 0, track_id: "audio", name: "Kit", assetId: "probe-kit", reason: "note 60 has no playback" }],
      })
    );
    expect((fields.renderedAudioLanes as unknown[]).length).toBe(1);
    expect((fields.skippedLanes as unknown[]).length).toBe(1);
    expect(String((fields.skippedLanes as Array<Record<string, unknown>>)[0]!.reason)).toMatch(/note 60/);
  });
});
const PLANNED: LegatoJoinReading = {
  overlappingOnsets: 19,
  notesAtOverlaps: 57,
  joins: 57,
  reattacks: 0,
  lanes: [
    {
      trackIndex: 0,
      name: "弦乐",
      assetId: "vsco2ce:ViolinEnsSusVib",
      technique: "sustain",
      legatoCapable: true,
      overlappingOnsets: 19,
      notesAtOverlaps: 57,
      joins: 57,
      reattacks: 0,
      refusals: [],
    },
  ],
};
const VOICES: LegatoVoiceReading = {
  joins: 32,
  refusals: Array.from({ length: 25 }, (_value, index) => ({ reason: "recording-would-run-out" as const, trackIndex: 0, name: "弦乐", atSeconds: 24 + index, pitch: 67, fromPitch: 67, because: "the recording has only 1.795 s left" })),
};
describe("the legato reading in a render reply", () => {
  it("keeps the rule's answer and the voice layer's apart, and derives the attacks that remain", () => {
    const fields = audioLaneReplyFields(report({ legato: { planned: PLANNED, voices: VOICES } }));
    expect(fields.audioLaneLegato).toMatchObject({ overlappingChordChanges: 19, notesOnThem: 57, handedOverByTheRule: 57, refusedByTheRule: 0, carriedByTheVoice: 32, refusedByTheVoice: 25, attacksOnSoundingChords: 25 });
    expect((fields.audioLaneLegato as { refusedBecause: Record<string, number> }).refusedBecause).toEqual({ "recording-would-run-out": 25 });
    expect((fields.audioLaneLegato as { lanes: Array<Record<string, unknown>> }).lanes[0]).toMatchObject({ track_index: 0, name: "弦乐", assetId: "vsco2ce:ViolinEnsSusVib", technique: "sustain", legatoCapable: true, handedOver: 57, refused: 0 });
    expect(String(fields.audioLaneLegatoNote)).toMatch(/attacksOnSoundingChords/);
  });
  it("reports every requested handover as an attack when no voice reading was handed over", () => {
    const fields = audioLaneReplyFields(report({ legato: { planned: PLANNED } }));
    expect(fields.audioLaneLegato).toMatchObject({ handedOverByTheRule: 57, attacksOnSoundingChords: 57 });
    expect((fields.audioLaneLegato as Record<string, unknown>).carriedByTheVoice).toBeUndefined();
    expect((fields.audioLaneLegato as Record<string, unknown>).refusedBecause).toBeUndefined();
  });
  it("says nothing about legato for a report whose notes never overlapped, which is the additive promise", () => {
    expect(audioLaneReplyFields(report({ lanes: [{ trackIndex: 0, track_id: "audio", name: "Riser" }], events: 2 }))).toEqual({ renderedAudioLanes: [{ track_id: "audio", name: "Riser" }] });
  });
});
