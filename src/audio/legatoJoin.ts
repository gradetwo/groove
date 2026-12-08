import type { StringTechnique } from "../data/stringTechniques";
import { STRING_TECHNIQUES } from "../data/stringTechniques";
const TECHNIQUE_BY_ASSET = new Map(STRING_TECHNIQUES.map((p) => [p.assetId, p.technique]));
export const LEGATO_TECHNIQUES: readonly StringTechnique[] = ["sustain", "non-vibrato", "quiet"];
export const JOIN_EPSILON_SECONDS = 1e-6;
export type JoinRefusal =
  | "previous-already-released"
  | "previous-length-unknown"
  | "repeated-pitch"
  | "technique-is-not-sustained"
  | "no-voice-to-continue"
  | "recording-would-run-out"
  | "voice-cannot-be-extended";
export interface LegatoJoinDecision { kind: "legato" | "bow-change"; because: string; refusal?: JoinRefusal; }
export function techniqueOfAsset(assetId: string): StringTechnique | undefined {
  return TECHNIQUE_BY_ASSET.get(assetId);
}
export function decideLegatoJoin(input: { previousEndSeconds: number; startSeconds: number; previousPitch: number; pitch: number; technique: StringTechnique | undefined; }): LegatoJoinDecision {
  const { previousEndSeconds, startSeconds, previousPitch, pitch, technique } = input;
  if (!(previousEndSeconds > startSeconds + JOIN_EPSILON_SECONDS)) {
    return {
      kind: "bow-change",
      refusal: "previous-already-released",
      because: `the previous voice ended at ${previousEndSeconds} s, at or before this note's ${startSeconds} s, so there is no overlap to join`,
    };
  }
  if (pitch === previousPitch) {
    return {
      kind: "bow-change",
      refusal: "repeated-pitch",
      because: `the voice being continued is already sounding ${previousPitch} and this note is ${pitch}: a repeated pitch is a new stroke, not a finger change`,
    };
  }
  if (technique === undefined) {
    return { kind: "bow-change", refusal: "technique-is-not-sustained", because: "the lane's recording is not a bowed-string program, so there is no bow to carry on" };
  }
  if (!LEGATO_TECHNIQUES.includes(technique)) {
    return {
      kind: "bow-change",
      refusal: "technique-is-not-sustained",
      because: `\`${technique}\` is a new stroke by definition, not a bow that continues`,
    };
  }
  return {
    kind: "legato",
    because: `the voice sounding ${previousPitch} has not released (${previousEndSeconds} s > ${startSeconds} s), this note is ${pitch}, and \`${technique}\` is a bow that does not stop`,
  };
}
export interface LegatoJoinMark { rank: number; fromPitch: number; fromSeconds: number; overlapSeconds: number; because: string; }
export interface LegatoJoinCandidate {
  trackIndex: number;
  name: string;
  assetId: string;
  pitch?: number;
  atSeconds: number;
  seconds?: number;
  voiceRank?: number;
  legato?: LegatoJoinMark;
  handedOn?: boolean;
}
export interface LegatoJoinRefusal { trackIndex: number; name: string; atSeconds: number; pitch: number; reason: JoinRefusal; because: string; }
export interface LegatoJoinLaneReport {
  trackIndex: number;
  name: string;
  assetId: string;
  technique: StringTechnique | undefined;
  legatoCapable: boolean;
  overlappingOnsets: number;
  notesAtOverlaps: number;
  joins: number;
  reattacks: number;
  refusals: LegatoJoinRefusal[];
}
export interface LegatoJoinReading { overlappingOnsets: number; notesAtOverlaps: number; joins: number; reattacks: number; lanes: LegatoJoinLaneReport[]; }
export interface LegatoJoinPass<T extends LegatoJoinCandidate = LegatoJoinCandidate> { events: T[]; reading: LegatoJoinReading; }
const ONSET_TOLERANCE = 1e-6;
function onsetKey(atSeconds: number): number {
  return Math.round(atSeconds / ONSET_TOLERANCE) * ONSET_TOLERANCE;
}
export function planLegatoJoins<T extends LegatoJoinCandidate>(events: readonly T[]): LegatoJoinPass<T> {
  const out: T[] = events.map((event) => ({ ...event }));
  const reading: LegatoJoinReading = { overlappingOnsets: 0, notesAtOverlaps: 0, joins: 0, reattacks: 0, lanes: [] };
  const laneOrder: number[] = [];
  const byLane = new Map<number, number[]>();
  out.forEach((event, index) => {
    if (event.pitch === undefined) return;
    const lane = byLane.get(event.trackIndex);
    if (lane) lane.push(index);
    else {
      byLane.set(event.trackIndex, [index]);
      laneOrder.push(event.trackIndex);
    }
  });
  for (const trackIndex of laneOrder) {
    const indexes = byLane.get(trackIndex)!;
    const first = out[indexes[0]!]!;
    const assetId = first.assetId;
    const technique = techniqueOfAsset(assetId);
    const legatoCapable = technique !== undefined && LEGATO_TECHNIQUES.includes(technique);
    const report: LegatoJoinLaneReport = { trackIndex, name: first.name, assetId, technique, legatoCapable, overlappingOnsets: 0, notesAtOverlaps: 0, joins: 0, reattacks: 0, refusals: [] };
    const groups = new Map<number, number[]>();
    for (const index of indexes) {
      const key = onsetKey(out[index]!.atSeconds);
      groups.set(key, [...(groups.get(key) ?? []), index]);
    }
    const onsets = [...groups.keys()].sort((a, b) => a - b);
    const ranked: number[][] = onsets.map((key) =>
      [...groups.get(key)!].sort((a, b) => (out[a]!.pitch ?? 0) - (out[b]!.pitch ?? 0) || a - b)
    );
    ranked.forEach((onset) => onset.forEach((index, rank) => (out[index]!.voiceRank = rank)));
    if (onsets.length < 2) continue;
    for (let index = 0; index + 1 < onsets.length; index += 1) {
      const previous = ranked[index]!;
      const next = ranked[index + 1]!;
      const previousEnds = previous.map((eventIndex) => {
        const event = out[eventIndex]!;
        return event.seconds === undefined ? undefined : event.atSeconds + event.seconds;
      });
      const known = previousEnds.filter((end): end is number => end !== undefined);
      const latestEnd = known.length > 0 ? Math.max(...known) : undefined;
      const nextStart = out[next[0]!]!.atSeconds;
      const overlaps = latestEnd !== undefined && latestEnd > nextStart + JOIN_EPSILON_SECONDS;
      if (!overlaps) continue;
      report.overlappingOnsets += 1;
      report.notesAtOverlaps += next.length;
      reading.overlappingOnsets += 1;
      reading.notesAtOverlaps += next.length;
      next.forEach((eventIndex, rank) => {
        const event = out[eventIndex]!;
        const predecessorIndex = previous[rank];
        if (predecessorIndex === undefined) {
          const refusal: LegatoJoinRefusal = {
            trackIndex,
            name: report.name,
            atSeconds: event.atSeconds,
            pitch: event.pitch!,
            reason: "no-voice-to-continue",
            because: "the previous onset has no voice at this rank, so this note has nothing to be handed from",
          };
          report.refusals.push(refusal);
          report.reattacks += 1;
          reading.reattacks += 1;
          return;
        }
        const predecessor = out[predecessorIndex]!;
        const previousEnd = predecessor.seconds === undefined ? undefined : predecessor.atSeconds + predecessor.seconds;
        if (previousEnd === undefined) {
          report.refusals.push({
            trackIndex,
            name: report.name,
            atSeconds: event.atSeconds,
            pitch: event.pitch!,
            reason: "previous-length-unknown",
            because: "the previous voice's length is not stated, so whether it is still sounding cannot be measured",
          });
          report.reattacks += 1;
          reading.reattacks += 1;
          return;
        }
        if (predecessor.assetId !== event.assetId) {
          report.refusals.push({
            trackIndex,
            name: report.name,
            atSeconds: event.atSeconds,
            pitch: event.pitch!,
            reason: "no-voice-to-continue",
            because: `the previous voice plays "${predecessor.assetId}" and this note plays "${event.assetId}", so a program change would be carried rather than a bow`,
          });
          report.reattacks += 1;
          reading.reattacks += 1;
          return;
        }
        const decision = decideLegatoJoin({ previousEndSeconds: previousEnd, startSeconds: event.atSeconds, previousPitch: predecessor.pitch!, pitch: event.pitch!, technique });
        if (decision.kind === "bow-change") {
          report.refusals.push({ trackIndex, name: report.name, atSeconds: event.atSeconds, pitch: event.pitch!, reason: decision.refusal!, because: decision.because });
          report.reattacks += 1;
          reading.reattacks += 1;
          return;
        }
        out[eventIndex]!.legato = { rank, fromPitch: predecessor.pitch!, fromSeconds: predecessor.atSeconds, overlapSeconds: previousEnd - event.atSeconds, because: decision.because };
        out[predecessorIndex]!.handedOn = true;
        report.joins += 1;
        reading.joins += 1;
      });
    }
    if (report.overlappingOnsets > 0) reading.lanes.push(report);
  }
  return { events: out, reading };
}
