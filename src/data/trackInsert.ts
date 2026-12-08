import type { MixTrackId } from "./genreMix";
export interface TrackEqBand { enabled: boolean; hz: number; gainDb: number; q: number; }
export const STEREO_WIDTH_MAX_DELAY_SEC = 0.06;
export interface TrackInsertParams {
  hpfEnabled: boolean;
  hpfHz: number;
  low: TrackEqBand;
  mid: TrackEqBand;
  high: TrackEqBand;
  compEnabled: boolean;
  compThresholdDb: number;
  compRatio: number;
  compAttackSec: number;
  compReleaseSec: number;
  compMakeupDb: number;
  driveEnabled: boolean;
  driveAmount: number;
  driveMix: number;
  width?: number;
}
export interface TrackEqBandPatch { enabled?: boolean; hz?: number; gainDb?: number; q?: number; }
export interface TrackInsertPatch {
  hpfEnabled?: boolean;
  hpfHz?: number;
  low?: TrackEqBandPatch;
  mid?: TrackEqBandPatch;
  high?: TrackEqBandPatch;
  compEnabled?: boolean;
  compThresholdDb?: number;
  compRatio?: number;
  compAttackSec?: number;
  compReleaseSec?: number;
  compMakeupDb?: number;
  driveEnabled?: boolean;
  driveAmount?: number;
  driveMix?: number;
  width?: number;
}
export const INSERT_HPF_MIN_HZ = 20;
export const INSERT_HPF_MAX_HZ = 1000;
export const INSERT_EQ_MIN_HZ = 20;
export const INSERT_EQ_MAX_HZ = 18000;
export const INSERT_EQ_MIN_GAIN_DB = -18;
export const INSERT_EQ_MAX_GAIN_DB = 18;
export const INSERT_EQ_MIN_Q = 0.2;
export const INSERT_EQ_MAX_Q = 12;
export const INSERT_COMP_MIN_THRESHOLD_DB = -60;
export const INSERT_COMP_MAX_THRESHOLD_DB = 0;
export const INSERT_COMP_MIN_RATIO = 1;
export const INSERT_COMP_MAX_RATIO = 20;
export const INSERT_COMP_MIN_ATTACK_SEC = 0.0005;
export const INSERT_COMP_MAX_ATTACK_SEC = 0.2;
export const INSERT_COMP_MIN_RELEASE_SEC = 0.02;
export const INSERT_COMP_MAX_RELEASE_SEC = 1.5;
export const INSERT_COMP_MIN_MAKEUP_DB = 0;
export const INSERT_COMP_MAX_MAKEUP_DB = 12;
export const INSERT_DRIVE_MIN = 1;
export const INSERT_DRIVE_MAX = 8;
export const INSERT_DRIVE_MIX_MAX = 1;
const band = (
  enabled: boolean,
  hz: number,
  gainDb: number,
  q = 0.9
): TrackEqBand => ({ enabled, hz, gainDb, q });
export const ROLE_INSERT_DEFAULTS: Record<MixTrackId, TrackInsertParams> = {
  kick: { hpfEnabled: true, hpfHz: 28, low: band(true, 60, 2.0, 0.8), mid: band(true, 420, -3.0, 1.0), high: band(false, 8000, 0, 0.9), compEnabled: true, compThresholdDb: -12, compRatio: 4, compAttackSec: 0.012, compReleaseSec: 0.12, compMakeupDb: 3, driveEnabled: false, driveAmount: 1.6, driveMix: 0.5 },
  snare: { hpfEnabled: true, hpfHz: 150, low: band(false, 120, 0, 0.8), mid: band(true, 220, 1.5, 0.9), high: band(true, 6500, 3.0, 0.8), compEnabled: true, compThresholdDb: -14, compRatio: 4, compAttackSec: 0.005, compReleaseSec: 0.1, compMakeupDb: 3, driveEnabled: false, driveAmount: 1.5, driveMix: 0.4 },
  hihat: { hpfEnabled: true, hpfHz: 400, low: band(false, 200, 0, 0.8), mid: band(true, 3200, -2.0, 1.2), high: band(true, 9000, 2.0, 0.8), compEnabled: true, compThresholdDb: -20, compRatio: 2, compAttackSec: 0.003, compReleaseSec: 0.08, compMakeupDb: 1, driveEnabled: false, driveAmount: 1.4, driveMix: 0.4 },
  percussion: { hpfEnabled: true, hpfHz: 200, low: band(false, 250, 0, 0.8), mid: band(true, 1200, 2.0, 1.1), high: band(true, 7000, 2.0, 0.8), compEnabled: true, compThresholdDb: -16, compRatio: 3, compAttackSec: 0.004, compReleaseSec: 0.09, compMakeupDb: 2.5, driveEnabled: false, driveAmount: 1.5, driveMix: 0.4 },
  bass: { hpfEnabled: true, hpfHz: 35, low: band(true, 80, 2.0, 0.8), mid: band(true, 500, -2.0, 1.0), high: band(false, 6000, 0, 0.9), compEnabled: true, compThresholdDb: -14, compRatio: 3, compAttackSec: 0.015, compReleaseSec: 0.15, compMakeupDb: 3, driveEnabled: false, driveAmount: 1.8, driveMix: 0.5 },
  chords: { hpfEnabled: true, hpfHz: 180, low: band(true, 220, 1.0, 0.8), mid: band(true, 900, -2.0, 0.9), high: band(true, 8000, 1.0, 0.8), compEnabled: true, compThresholdDb: -18, compRatio: 2, compAttackSec: 0.02, compReleaseSec: 0.2, compMakeupDb: 2, driveEnabled: false, driveAmount: 1.4, driveMix: 0.4 },
  lead: { hpfEnabled: true, hpfHz: 200, low: band(false, 300, 0, 0.8), mid: band(true, 2500, 2.5, 1.0), high: band(true, 9000, 1.5, 0.8), compEnabled: true, compThresholdDb: -16, compRatio: 3, compAttackSec: 0.01, compReleaseSec: 0.12, compMakeupDb: 2.5, driveEnabled: false, driveAmount: 1.6, driveMix: 0.45 },
  fx: { hpfEnabled: true, hpfHz: 120, low: band(false, 200, 0, 0.8), mid: band(false, 1500, 0, 1.0), high: band(false, 9000, 0, 0.8), compEnabled: true, compThresholdDb: -20, compRatio: 2, compAttackSec: 0.02, compReleaseSec: 0.25, compMakeupDb: 1, driveEnabled: false, driveAmount: 1.4, driveMix: 0.4 },
};
export function bypassTrackInsert(): TrackInsertParams {
  const role = ROLE_INSERT_DEFAULTS.kick;
  return { ...role, hpfEnabled: false, low: { ...role.low, enabled: false }, mid: { ...role.mid, enabled: false }, high: { ...role.high, enabled: false }, compEnabled: false, compMakeupDb: 0, driveEnabled: false, driveMix: 0, width: 0 };
}
export function resolveTrackInsert(role: MixTrackId | string | null | undefined): TrackInsertParams {
  const key = (typeof role === "string" ? role : "") as MixTrackId;
  const found = ROLE_INSERT_DEFAULTS[key];
  const base = found ?? ROLE_INSERT_DEFAULTS.chords;
  return { ...base, low: { ...base.low }, mid: { ...base.mid }, high: { ...base.high }, width: base.width ?? 0 };
}
export function isTrackInsertBypassed(params: TrackInsertParams): boolean {
  return (!params.hpfEnabled && !params.low.enabled && !params.mid.enabled && !params.high.enabled && !params.compEnabled && !params.driveEnabled);
}
export const INSERT_ROLES: readonly MixTrackId[] = ["kick", "snare", "hihat", "percussion", "bass", "chords", "lead", "fx"] as const;
