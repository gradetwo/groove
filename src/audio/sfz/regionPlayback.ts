import { regionsForNote, roundRobinPick } from "./parse";
import type { SfzRegion, SwitchGate } from "./parse";

export interface RegionPlayback {
  sample: string;
  rootKey: number;
  semitones: number;
  ratio: number;
  tuneCents: number;
  seqPosition: number;
  switchState?: number;
  switchLabel?: string;
}

const SEMITONE_OFFSET = 128;
const SEMITONE_RATIO = new Float64Array(257);
for (let i = 0; i <= 256; i++) {
  SEMITONE_RATIO[i] = Math.pow(2, (i - SEMITONE_OFFSET) / 12);
}

function semitoneRatio(semitones: number): number {
  const idx = semitones + SEMITONE_OFFSET;
  if (idx >= 0 && idx <= 256 && (semitones | 0) === semitones) return SEMITONE_RATIO[idx]!;
  return Math.pow(2, semitones / 12);
}

export function playbackForNote(
  regions: readonly SfzRegion[],
  note: number,
  { velocity = 100, nth = 0, switch: keyswitch, switchDefault, down, up, previousNote, previousVelocity }: {
    velocity?: number;
    nth?: number;
  } & SwitchGate = {}
): RegionPlayback | null {
  const covering = regionsForNote(regions, note, velocity, 1, {
    switch: keyswitch,
    switchDefault,
    down,
    up,
    previousNote,
    previousVelocity,
  });
  if (covering.length === 0) return null;
  const region = roundRobinPick(covering, nth);
  if (!region) return null;

  const semitones = region.pitchKeycenter === undefined ? 0 : note - region.pitchKeycenter;
  const baseRatio = semitoneRatio(semitones);
  const ratio = region.tuneCents === 0 ? baseRatio : baseRatio * Math.pow(2, region.tuneCents / 1200);
  const effectiveSwitch = keyswitch ?? switchDefault;

  return {
    sample: region.sample,
    rootKey: region.pitchKeycenter ?? note,
    semitones,
    ratio,
    tuneCents: region.tuneCents,
    seqPosition: region.seqPosition,
    ...(effectiveSwitch === undefined ? {} : { switchState: effectiveSwitch }),
    ...(region.opcodes.sw_label === undefined ? {} : { switchLabel: region.opcodes.sw_label }),
  };
}

export function shiftedRatio(ratio: number, semitones: number): number {
  return ratio * semitoneRatio(semitones);
}

export function playbackGap(regions: readonly SfzRegion[], note: number): string {
  if (regions.length === 0) return `note ${note} has no playback: the SFZ file defines no regions at all`;
  let lowest = Infinity;
  let highest = -Infinity;
  for (let i = 0; i < regions.length; i++) {
    const r = regions[i]!;
    if (r.lokey < lowest) lowest = r.lokey;
    if (r.hikey > highest) highest = r.hikey;
  }
  return `note ${note} has no playback: the file's regions cover keys ${lowest}–${highest}`;
}
