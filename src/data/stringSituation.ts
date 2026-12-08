import {
  LENGTH_REMEDIES,
  chooseTechnique,
  dynamicSteps,
  instrumentIdentityFor,
  resolveLengthConstraint,
  ruleFor,
  velocityLayerFor,
  type LengthRemedy,
  type LengthVerdict,
  type StringInstrument,
  type StringSituation,
  type StringTechnique,
  type TechniqueRejection,
} from "./stringTechniques";
import type { NoteEvent } from "../types/arrangementV2";
export interface StringSituationSpec { instrument: StringInstrument; situation: StringSituation; }
export interface SituationLengthReading {
  verdict: LengthVerdict;
  lengthBeats: number;
  seconds: number;
  pitch: number;
  counts: { fits: number; risky: number; exceeds: number };
  remedies: readonly LengthRemedy[];
}
export interface SituationVelocityReading { layers: number; used: number[]; atEdge: number; unlayered: number[]; note: string; }
export interface SituationRangeReading {
  lowest: number;
  highest: number;
  programLowest: number;
  programHighest: number;
  inside: number;
  outside: number;
  situationRange?: readonly [number, number];
}
export interface SituationPlacement {
  spec: StringSituationSpec;
  notes: number;
  technique?: StringTechnique;
  assetId?: string;
  instrument?: string;
  firstChoice: boolean;
  rejected: TechniqueRejection[];
  range?: SituationRangeReading;
  length?: SituationLengthReading;
  velocity?: SituationVelocityReading;
  refused?: string;
  note: string;
  problems: string[];
}
function rejectionReason(rejection: TechniqueRejection): string {
  switch (rejection.reason) {
    case "not-mirrored":
      return "its bytes are not in the mirror";
    case "no-program":
      return "the library has no such program";
    case "out-of-range":
      return "it does not cover the part's register";
    case "length-exceeds":
      return "its recording is shorter than the note";
  }
}
function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
function medianPitch(notes: readonly NoteEvent[]): number {
  const pitches = [...notes.map((note) => note.pitch)].sort((a, b) => a - b);
  return pitches[Math.floor((pitches.length - 1) / 2)]!;
}
function longestNote(notes: readonly NoteEvent[]): NoteEvent {
  return notes.reduce((longest, note) => (note.lengthBeats > longest.lengthBeats ? note : longest), notes[0]!);
}
function lengthSentence(length: SituationLengthReading): string {
  const { verdict, seconds } = length;
  if (verdict.kind === "fits") {
    return `fits — the longest note is ${seconds} s, inside the program's shortest sample by ${verdict.headroomSeconds} s`;
  }
  if (verdict.kind === "risky") {
    return `risky — the longest note is ${seconds} s, past the shortest sample (${verdict.safeSeconds} s) but inside the longest (${verdict.maxSampleSeconds} s), so whether it sounds whole depends on which pitch's sample answered`;
  }
  return `exceeds — the longest note is ${seconds} s, past the program's longest sample (${verdict.maxSampleSeconds} s), so the recording stops before the note does`;
}
function remedySentence(remedies: readonly LengthRemedy[]): string {
  const parts = remedies.map((remedy, index) => `(${index + 1}) ${remedy.remedy}: ${remedy.cost}`);
  return `three next steps, each with its cost: ${parts.join(" ")}`;
}
export function placementForPart(
  spec: StringSituationSpec,
  notes: readonly NoteEvent[],
  bpm: number
): SituationPlacement {
  const tempo = Number.isFinite(bpm) && bpm > 0 ? bpm : 120;
  const base = { spec, notes: notes.length, firstChoice: false, rejected: [] as TechniqueRejection[], problems: [] as string[] };
  if (notes.length === 0) {
    return {
      ...base,
      refused: `the part holds no notes, so there is nothing to read a register or a length from`,
      note: `${spec.situation} on ${spec.instrument}: not applied — the part holds no notes.`,
    };
  }
  const rule = ruleFor(spec.situation);
  if (!rule) {
    return {
      ...base,
      refused: `"${spec.situation}" is not a situation the string rule table covers`,
      note: `${spec.instrument}: the situation "${spec.situation}" is not one this table answers.`,
    };
  }
  const lowest = notes.reduce((value, note) => Math.min(value, note.pitch), notes[0]!.pitch);
  const highest = notes.reduce((value, note) => Math.max(value, note.pitch), notes[0]!.pitch);
  if (rule.range && (lowest < rule.range[0] || highest > rule.range[1])) {
    const refused =
      `the situation "${spec.situation}" lives in MIDI ${rule.range[0]}–${rule.range[1]}, and this part's compass is ${lowest}–${highest}, ` +
      `so the situation does not describe it — split the part at the register boundary, or name the instrument directly`;
    return {
      ...base,
      refused,
      note: `${spec.situation} on ${spec.instrument}: not applied — part compass ${lowest}–${highest}, outside the situation's own register ${rule.range[0]}–${rule.range[1]}.`,
      problems: [refused],
    };
  }
  const longest = longestNote(notes);
  const choice = chooseTechnique({ instrument: spec.instrument, situation: spec.situation, note: medianPitch(notes), lengthBeats: longest.lengthBeats, bpm: tempo });
  if (!choice.program || !choice.assetId) {
    const rejected = choice.rejected.map((rejection) => `${rejection.technique} (${rejectionReason(rejection)})`);
    const refused =
      `no program serves "${spec.situation}" on ${spec.instrument} for this part` +
      (rejected.length ? `: ${rejected.join(", ")}` : "") +
      ` — list_arrangement_instruments names the recordings that do exist`;
    return {
      ...base,
      rejected: choice.rejected,
      refused,
      note: `${spec.situation} on ${spec.instrument}: no technique could be chosen — ${rejected.join(", ") || "the rule has no preference that this instrument has a row for"}.`,
      problems: [refused],
    };
  }
  const program = choice.program;
  const identity = instrumentIdentityFor(program);
  let outsideCount = 0;
  let fitsCount = 0, riskyCount = 0, exceedsCount = 0, atEdgeCount = 0;
  const usedSet = new Set<number>();
  const unlayeredSet = new Set<number>();
  for (let i = 0; i < notes.length; i++) {
    const n = notes[i]!;
    if (n.pitch < program.lowestNote || n.pitch > program.highestNote) outsideCount++;
    const vKind = resolveLengthConstraint(program, n.lengthBeats, tempo).kind;
    if (vKind === "fits") fitsCount++;
    else if (vKind === "risky") riskyCount++;
    else exceedsCount++;
    const lc = velocityLayerFor(program, n.velocity);
    if (lc !== undefined) {
      usedSet.add(lc.index);
      if (lc.atEdge) atEdgeCount++;
    } else {
      unlayeredSet.add(n.velocity);
    }
  }
  const range: SituationRangeReading = { lowest, highest, programLowest: program.lowestNote, programHighest: program.highestNote, inside: notes.length - outsideCount, outside: outsideCount, ...(rule.range ? { situationRange: rule.range } : {}) };
  const counts = { fits: fitsCount, risky: riskyCount, exceeds: exceedsCount };
  const verdict = choice.length ?? resolveLengthConstraint(program, longest.lengthBeats, tempo);
  const length: SituationLengthReading = { verdict, lengthBeats: longest.lengthBeats, seconds: round3((longest.lengthBeats * 60) / tempo), pitch: longest.pitch, counts, remedies: verdict.kind === "exceeds" ? LENGTH_REMEDIES : [] };
  const used = [...usedSet].sort((a, b) => a - b);
  const unlayered = [...unlayeredSet].sort((a, b) => a - b);
  const velocity: SituationVelocityReading = {
    layers: dynamicSteps(program),
    used,
    atEdge: atEdgeCount,
    unlayered,
    note:
      `velocity selects a recorded take rather than shaping one: ${dynamicSteps(program)} layer(s) exist` +
      (used.length ? `, and the part's velocities reach layer ${used.join(", ")}` : "") +
      (dynamicSteps(program) === 1 ? ` — one layer means a velocity ramp changes nothing at all` : ``) +
      (unlayered.length ? `; ${unlayered.length} velocity value(s) fall outside every declared layer and are reported rather than clamped` : ``),
  };
  const fallback = choice.rejected
    .map((rejection) => `${rejection.technique} was asked for first and ${rejectionReason(rejection)}`)
    .join("; ");
  const note =
    `${spec.situation} on ${spec.instrument}: ${program.technique} → ${program.assetId}, written as track instrument "${identity}"` +
    (choice.firstChoice ? ` (the rule's first choice)` : ` (a fallback — ${fallback})`) +
    `; ${notes.length} note(s), compass ${lowest}–${highest}, ${range.inside} inside the program's ${program.lowestNote}–${program.highestNote}` +
    (range.outside ? `, ${range.outside} outside` : ``) +
    `; length ${lengthSentence(length)}; ${velocity.note}.`;
  const problems: string[] = [];
  if (!choice.firstChoice && fallback) {
    problems.push(
      `${spec.situation} on ${spec.instrument}: ${fallback}, so "${identity}" (${program.technique}) is what plays — ${program.assetId}. ` +
        `That is a different gesture from the one asked for, and it is reported rather than passed off as the first choice.`
    );
  }
  if (range.outside > 0) {
    problems.push(
      `${range.outside} of ${notes.length} note(s) of this part fall outside ${program.assetId}'s compass (${program.lowestNote}–${program.highestNote}), ` +
        `so those notes have no sample on this program — move them into range, or split the part`
    );
  }
  if (verdict.kind === "exceeds") {
    problems.push(
      `${program.assetId} is a one-shot recording: the part's longest note is ${length.seconds} s and the program's longest sample is ${verdict.maxSampleSeconds} s, ` +
        `so the note will stop early. ${remedySentence(LENGTH_REMEDIES)}`
    );
  }
  return { ...base, technique: program.technique, assetId: program.assetId, instrument: identity, firstChoice: choice.firstChoice, rejected: choice.rejected, range, length, velocity, note, problems };
}
export function placementForTrack(spec: StringSituationSpec): SituationPlacement {
  const base = { spec, notes: 0, firstChoice: false, rejected: [] as TechniqueRejection[], problems: [] as string[] };
  const rule = ruleFor(spec.situation);
  if (!rule) {
    return {
      ...base,
      refused: `"${spec.situation}" is not a situation the string rule table covers`,
      note: `${spec.instrument}: the situation "${spec.situation}" is not one this table answers.`,
    };
  }
  const choice = chooseTechnique({ instrument: spec.instrument, situation: spec.situation });
  const open = `the part's register and note lengths are not checked yet, because no notes exist — they are read when a part is imported (placementForPart)`;
  if (!choice.program || !choice.assetId) {
    const rejected = choice.rejected.map((rejection) => `${rejection.technique} (${rejectionReason(rejection)})`);
    const refused =
      `no program serves "${spec.situation}" on ${spec.instrument}` +
      (rejected.length ? `: ${rejected.join(", ")}` : "") +
      ` — list_arrangement_instruments names the recordings that do exist`;
    return { ...base, rejected: choice.rejected, refused, note: `${spec.situation} on ${spec.instrument}: no technique could be chosen — ${rejected.join(", ") || "the rule has no preference this instrument has a row for"}.`, problems: [refused] };
  }
  const program = choice.program;
  if (rule.range && !(program.lowestNote >= rule.range[0] && program.highestNote <= rule.range[1])) {
    const refused =
      `the situation "${spec.situation}" lives in MIDI ${rule.range[0]}–${rule.range[1]}, and ${program.assetId}'s compass is ${program.lowestNote}–${program.highestNote}, ` +
      `which is a plucked string but not that situation — name the instrument directly if that is what you mean`;
    return {
      ...base,
      rejected: choice.rejected,
      refused,
      note: `${spec.situation} on ${spec.instrument}: not applied — ${program.assetId} spans ${program.lowestNote}–${program.highestNote}, outside the situation's own register ${rule.range[0]}–${rule.range[1]}.`,
      problems: [refused],
    };
  }
  const identity = instrumentIdentityFor(program);
  const fallback = choice.rejected
    .map((rejection) => `${rejection.technique} was asked for first and ${rejectionReason(rejection)}`)
    .join("; ");
  const note =
    `${spec.situation} on ${spec.instrument}: ${program.technique} → ${program.assetId}, written as track instrument "${identity}"` +
    (choice.firstChoice ? ` (the rule's first choice)` : ` (a fallback — ${fallback})`) +
    `; ${open}.`;
  const problems: string[] = [];
  if (!choice.firstChoice && fallback) {
    problems.push(
      `${spec.situation} on ${spec.instrument}: ${fallback}, so "${identity}" (${program.technique}) is what plays — ${program.assetId}. ` +
        `That is a different gesture from the one asked for, and it is reported rather than passed off as the first choice.`
    );
  }
  return { ...base, technique: program.technique, assetId: program.assetId, instrument: identity, firstChoice: choice.firstChoice, rejected: choice.rejected, note, problems };
}
