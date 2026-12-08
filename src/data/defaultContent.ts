import type { SequencerTrack } from "../types/genre";
import type { TrackKindV2 } from "../types/arrangementV2";
import { DRUM_ROLE_NOTES } from "../audio/drumRoles";
export const DEFAULT_SAMPLER_ASSET = "virtuosity-drums-basic";
function steps(every: number, offset = 0): number[] {
  return Array.from({ length: 16 }, (_, index) => (index % every === offset ? 1 : 0));
}
export interface DefaultContent { steps: number[]; pitches?: number[]; sample?: SequencerTrack["sample"]; }
function noteForRole(role: "kick" | "snare" | "hihat"): number {
  const row = DRUM_ROLE_NOTES[role];
  if (!row) {
    throw new Error(`DRUM_ROLE_NOTES (src/audio/drumRoles.ts) has no note for "${role}", so the drum starter pattern cannot be written`);
  }
  return row.note;
}
const DRUM_STARTER: ReadonlyArray<{ step: number; role: "kick" | "snare" | "hihat" }> = [{ step: 0, role: "kick" }, { step: 2, role: "hihat" }, { step: 4, role: "snare" }, { step: 6, role: "hihat" }, { step: 8, role: "kick" }, { step: 10, role: "hihat" }, { step: 12, role: "snare" }, { step: 14, role: "hihat" }];
function drumStarter(): DefaultContent {
  const drumSteps = new Array(16).fill(0);
  const pitches = new Array(16).fill(0);
  for (const { step, role } of DRUM_STARTER) {
    drumSteps[step] = 1;
    pitches[step] = noteForRole(role);
  }
  return { steps: drumSteps, pitches };
}
export function defaultContentFor(kind: TrackKindV2): DefaultContent {
  switch (kind) {
    case "drumkit":
      return drumStarter();
    case "synth":
      return { steps: steps(4) };
    case "sampler":
      return { steps: steps(4), sample: { assetId: DEFAULT_SAMPLER_ASSET } };
    case "fx":
    case "folder":
      return { steps: new Array(16).fill(0) };
  }
}
