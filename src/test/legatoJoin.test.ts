import { describe, expect, it } from "vitest";
import { LEGATO_TECHNIQUES, decideLegatoJoin, planLegatoJoins, techniqueOfAsset } from "../audio/legatoJoin";
import type { OfflineAudioLaneEvent } from "../audio/offlineAudioLanes";
import { chordChangeReattacks } from "../data/stringTechniques";
const SUSTAIN = "vsco2ce:ViolinEnsSusVib";
const PIZZ = "vsco2ce:ViolinEnsPizz";
const PIANO = "salamander-grand";
function event(overrides: Partial<OfflineAudioLaneEvent> & Pick<OfflineAudioLaneEvent, "atSeconds" | "pitch">): OfflineAudioLaneEvent {
  return { trackIndex: 0, track_id: "lead", name: "弦乐", assetId: SUSTAIN, seconds: 4.25, gainDb: 0, ...overrides };
}
function chords(count: number, pitchesPerChord: number[][], everySeconds: number, holdSeconds: number): OfflineAudioLaneEvent[] {
  const events: OfflineAudioLaneEvent[] = [];
  for (let index = 0; index < count; index += 1) {
    const atSeconds = 16 + index * everySeconds;
    for (const pitch of pitchesPerChord[index % pitchesPerChord.length]!) {
      events.push(event({ atSeconds, pitch, seconds: holdSeconds }));
    }
  }
  return events;
}
const OWNER_CHORDS = [[57, 60, 64], [58, 62, 65], [60, 64, 67], [62, 65, 69]];
describe("the legato-or-bow-change rule", () => {
  it("⭐ joins all three notes at every one of the owner's chord changes", () => {
    const events = chords(20, OWNER_CHORDS, 4, 4.25);
    const { reading, events: marked } = planLegatoJoins(events);
    expect(reading.overlappingOnsets).toBe(19);
    expect(reading.notesAtOverlaps).toBe(57);
    expect(reading.joins).toBe(57);
    expect(reading.reattacks).toBe(0);
    const lane = reading.lanes[0]!;
    expect(lane.technique).toBe("sustain");
    expect(lane.legatoCapable).toBe(true);
    expect(lane.refusals).toEqual([]);
    const detector = chordChangeReattacks(
      {
        tracks: [{ id: "strings", name: "弦乐" }],
        notesByTrack: {
          strings: events.map((one) => ({ pitch: one.pitch!, startBeats: (one.atSeconds * 120) / 60, lengthBeats: 8.5, velocity: 50 })),
        },
      },
      120
    );
    expect(detector[0]!.changesTotal).toBe(reading.overlappingOnsets);
    const joined = marked.filter((one) => one.legato !== undefined);
    expect(joined).toHaveLength(57);
    expect(joined.every((one) => one.legato!.overlapSeconds === 0.25)).toBe(true);
    expect(joined.filter((one) => one.atSeconds === 24).map((one) => one.legato!.fromPitch)).toEqual([58, 62, 65]);
    expect(marked.filter((one) => one.voiceRank !== undefined)).toHaveLength(60);
    expect(marked.filter((one) => one.atSeconds === 24).map((one) => one.voiceRank)).toEqual([0, 1, 2]);
  });
  it("⭐ refuses the join when the pitch is repeated, because a repeated note is a new stroke", () => {
    const events = [event({ atSeconds: 0, pitch: 60, seconds: 4.25 }), event({ atSeconds: 4, pitch: 60, seconds: 4.25 })];
    const { reading, events: marked } = planLegatoJoins(events);
    expect(reading.overlappingOnsets).toBe(1);
    expect(reading.notesAtOverlaps).toBe(1);
    expect(reading.joins).toBe(0);
    expect(reading.reattacks).toBe(1);
    expect(reading.lanes[0]!.refusals[0]!.reason).toBe("repeated-pitch");
    expect(marked[1]!.legato).toBeUndefined();
  });
  it("⭐ refuses to join a staccato-class technique, and one bad layer of a chord does not silence the others", () => {
    for (const assetId of [PIZZ]) {
      const events = chords(4, OWNER_CHORDS, 4, 4.25).map((one) => ({ ...one, assetId }));
      const { reading } = planLegatoJoins(events);
      expect(reading.joins).toBe(0);
      expect(reading.lanes[0]!.legatoCapable).toBe(false);
      expect(reading.lanes[0]!.technique).toBe("pizzicato");
      expect(new Set(reading.lanes[0]!.refusals.map((one) => one.reason))).toEqual(new Set(["technique-is-not-sustained"]));
      expect(reading.reattacks).toBe(9);
    }
  });
  it("⭐ refuses when the previous note has already released, because that is a gap and not an overlap", () => {
    const events = chords(4, OWNER_CHORDS, 4, 3.5);
    const { reading } = planLegatoJoins(events);
    expect(reading.overlappingOnsets).toBe(0);
    expect(reading.joins).toBe(0);
    expect(reading.reattacks).toBe(0);
    expect(reading.lanes).toEqual([]);
  });
  it("refuses a recording that is not a bowed string at all", () => {
    const events = chords(4, OWNER_CHORDS, 4, 4.25).map((one) => ({ ...one, assetId: PIANO }));
    const { reading } = planLegatoJoins(events);
    expect(reading.lanes[0]!.technique).toBeUndefined();
    expect(reading.lanes[0]!.legatoCapable).toBe(false);
    expect(reading.lanes[0]!.refusals[0]!.reason).toBe("technique-is-not-sustained");
    expect(reading.joins).toBe(0);
  });
  it("⭐ pairs a chord's voices by pitch, so a voice the previous chord does not have starts its own attack", () => {
    const events = [
      ...[60, 64].map((pitch) => event({ atSeconds: 16, pitch, seconds: 4.25 })),
      ...[55, 59, 62].map((pitch) => event({ atSeconds: 20, pitch, seconds: 4.25 })),
    ];
    const { reading, events: marked } = planLegatoJoins(events);
    expect(reading.joins).toBe(2);
    expect(reading.reattacks).toBe(1);
    expect(reading.lanes[0]!.refusals.map((one) => one.reason)).toEqual(["no-voice-to-continue"]);
    expect(marked.filter((one) => one.atSeconds === 20 && one.legato).map((one) => one.legato!.rank)).toEqual([0, 1]);
    expect(marked.filter((one) => one.atSeconds === 20).map((one) => one.voiceRank)).toEqual([0, 1, 2]);
  });
  it("refuses to carry a voice across a program change, because that is a different instrument", () => {
    const events = [event({ atSeconds: 0, pitch: 60, seconds: 4.25 }), event({ atSeconds: 4, pitch: 64, seconds: 4.25, assetId: PIZZ })];
    const { reading } = planLegatoJoins(events);
    expect(reading.joins).toBe(0);
    expect(reading.lanes[0]!.refusals[0]!.reason).toBe("no-voice-to-continue");
  });
  it("refuses when the previous note's length is not stated, rather than assuming it is still sounding", () => {
    const events = [
      event({ atSeconds: 16, pitch: 60, seconds: 4.25 }),
      event({ atSeconds: 16, pitch: 64, seconds: undefined }),
      event({ atSeconds: 20, pitch: 62, seconds: 4.25 }),
      event({ atSeconds: 20, pitch: 65, seconds: 4.25 }),
    ];
    const { reading, events: marked } = planLegatoJoins(events);
    expect(reading.overlappingOnsets).toBe(1);
    expect(reading.joins).toBe(1);
    expect(reading.lanes[0]!.refusals.map((one) => one.reason)).toEqual(["previous-length-unknown"]);
    expect(marked.filter((one) => one.atSeconds === 20 && one.legato).map((one) => one.legato!.rank)).toEqual([0]);
  });
  it("never crosses lanes: two tracks with the same pitches are two decisions", () => {
    const events = [
      event({ atSeconds: 0, pitch: 60, seconds: 4.25, trackIndex: 0 }),
      event({ atSeconds: 4, pitch: 64, seconds: 4.25, trackIndex: 0 }),
      event({ atSeconds: 4, pitch: 64, seconds: 4.25, trackIndex: 1, name: "other" }),
    ];
    const { reading } = planLegatoJoins(events);
    expect(reading.lanes.map((one) => one.trackIndex)).toEqual([0]);
    expect(reading.joins).toBe(1);
  });
});
describe("the rule's four questions", () => {
  it("answers legato only when the previous note is sounding, the pitch moves, and the bow does not stop", () => {
    expect(decideLegatoJoin({ previousEndSeconds: 4.25, startSeconds: 4, previousPitch: 60, pitch: 64, technique: "sustain" })).toMatchObject({ kind: "legato" });
    for (const technique of LEGATO_TECHNIQUES) {
      expect(decideLegatoJoin({ previousEndSeconds: 4.25, startSeconds: 4, previousPitch: 60, pitch: 64, technique }).kind).toBe("legato");
    }
  });
  it("refuses each of the four by its own name", () => {
    const base = { previousEndSeconds: 4.25, startSeconds: 4, previousPitch: 60, pitch: 64, technique: "sustain" as const };
    expect(decideLegatoJoin({ ...base, previousEndSeconds: 4 })).toMatchObject({ kind: "bow-change", refusal: "previous-already-released" });
    expect(decideLegatoJoin({ ...base, pitch: 60 })).toMatchObject({ kind: "bow-change", refusal: "repeated-pitch" });
    expect(decideLegatoJoin({ ...base, technique: "spiccato" })).toMatchObject({ kind: "bow-change", refusal: "technique-is-not-sustained" });
    expect(decideLegatoJoin({ ...base, technique: "tremolo" })).toMatchObject({ kind: "bow-change", refusal: "technique-is-not-sustained" });
    expect(decideLegatoJoin({ ...base, technique: undefined })).toMatchObject({ kind: "bow-change", refusal: "technique-is-not-sustained" });
  });
  it("reads the technique off the recording's catalogue id", () => {
    expect(techniqueOfAsset(SUSTAIN)).toBe("sustain");
    expect(techniqueOfAsset(PIZZ)).toBe("pizzicato");
    expect(techniqueOfAsset(PIANO)).toBeUndefined();
  });
});
