import { APP_VERSION } from "../../version";
import type { ArrangementV2 } from "../../types/arrangementV2";
import { CLIP_SLOTS, type ClipSlot, type SongSection } from "../../types/song";
export const ARRANGEMENT_PACKAGE_FORMAT = "groove-arrangement";
export interface ArrangementSongStructure { chain: ClipSlot[]; sections: SongSection[]; }
export interface ArrangementPackage {
  format: typeof ARRANGEMENT_PACKAGE_FORMAT;
  appVersion: string;
  writtenAt: string;
  arrangement: ArrangementV2;
  song?: ArrangementSongStructure;
}
const CLIP_SLOT_NAMES: readonly string[] = CLIP_SLOTS;
const OLD_SHAPE_KEYS = ["clips", "slots", "sections", "project"] as const;
function completeSong(song: ArrangementSongStructure | undefined): ArrangementSongStructure | undefined {
  if (!song) return undefined;
  if (!Array.isArray(song.chain) || song.chain.length === 0) return undefined;
  if (!Array.isArray(song.sections) || song.sections.length === 0) return undefined;
  return song;
}
export function buildArrangementPackage(
  arrangement: ArrangementV2,
  appVersion: string = APP_VERSION,
  writtenAt: string = new Date().toISOString(),
  song?: ArrangementSongStructure
): ArrangementPackage {
  const carried = completeSong(song);
  return { format: ARRANGEMENT_PACKAGE_FORMAT, appVersion, writtenAt, arrangement, ...(carried === undefined ? {} : { song: carried }) };
}
export function validateArrangementPackage(data: unknown): ArrangementPackage {
  if (!data || typeof data !== "object") throw new Error("Invalid arrangement package: not an object");
  const pkg = data as Record<string, unknown>;
  if (pkg.format !== ARRANGEMENT_PACKAGE_FORMAT) {
    throw new Error(`Invalid arrangement package: format is ${String(pkg.format)}, expected ${ARRANGEMENT_PACKAGE_FORMAT}`);
  }
  if (typeof pkg.appVersion !== "string" || !pkg.appVersion) {
    throw new Error("Invalid arrangement package: appVersion is missing");
  }
  const arrangement = pkg.arrangement as Record<string, unknown> | undefined;
  if (!arrangement || typeof arrangement !== "object") {
    throw new Error("Invalid arrangement package: arrangement is missing");
  }
  const found = OLD_SHAPE_KEYS.filter((key) => key in arrangement || key in pkg);
  if (found.length) {
    throw new Error(`Invalid arrangement package: it carries the v1 shape (${found.join(", ")})`);
  }
  if (!Array.isArray(arrangement.tracks)) {
    throw new Error("Invalid arrangement package: arrangement is missing its tracks");
  }
  if (pkg.song !== undefined) {
    const song = pkg.song as { chain?: unknown; sections?: unknown };
    if (!song || typeof song !== "object") throw new Error("Invalid arrangement package: song must be an object");
    if (!Array.isArray(song.chain) || song.chain.length === 0) {
      throw new Error("Invalid arrangement package: song is missing its chain (sections without a chain are not a song)");
    }
    song.chain.forEach((slot, index) => {
      if (typeof slot !== "string" || !CLIP_SLOT_NAMES.includes(slot)) {
        throw new Error(`Invalid arrangement package: song.chain[${index}] is ${JSON.stringify(slot)}, not one of ${CLIP_SLOT_NAMES.join("/")}`);
      }
    });
    if (!Array.isArray(song.sections) || song.sections.length === 0) {
      throw new Error("Invalid arrangement package: song is missing its sections");
    }
    song.sections.forEach((raw, index) => {
      const section = raw as { id?: unknown; slot?: unknown; bars?: unknown; mute?: unknown };
      if (!section || typeof section !== "object") {
        throw new Error(`Invalid arrangement package: song.sections[${index}] is not an object`);
      }
      if (typeof section.id !== "string" || section.id.length === 0) {
        throw new Error(`Invalid arrangement package: song.sections[${index}].id must be a non-empty string`);
      }
      if (typeof section.slot !== "string" || !CLIP_SLOT_NAMES.includes(section.slot)) {
        throw new Error(`Invalid arrangement package: song.sections[${index}].slot is ${JSON.stringify(section.slot)}, not one of ${CLIP_SLOT_NAMES.join("/")}`);
      }
      if (typeof section.bars !== "number" || !Number.isFinite(section.bars) || section.bars < 1) {
        throw new Error(`Invalid arrangement package: song.sections[${index}].bars must be a finite number of at least 1`);
      }
      if (section.mute !== undefined && (!Array.isArray(section.mute) || section.mute.some((id) => typeof id !== "string"))) {
        throw new Error(`Invalid arrangement package: song.sections[${index}].mute must be a list of track ids`);
      }
    });
  }
  const notes = arrangement.notesByTrack;
  if (notes !== undefined) {
    if (!notes || typeof notes !== "object" || Array.isArray(notes)) {
      throw new Error("Invalid arrangement package: notesByTrack is not a map of track id to notes");
    }
    for (const [trackId, list] of Object.entries(notes as Record<string, unknown>)) {
      if (!Array.isArray(list)) throw new Error(`Invalid arrangement package: the notes of "${trackId}" are not an array`);
      for (const entry of list as Array<Record<string, unknown>>) {
        if (!entry || typeof entry !== "object") throw new Error(`Invalid arrangement package: "${trackId}" carries a note that is not an object`);
        const { pitch, velocity, startBeats, lengthBeats } = entry;
        if (typeof pitch !== "number" || !Number.isInteger(pitch) || pitch < 0 || pitch > 127) {
          throw new Error(`Invalid arrangement package: "${trackId}" has a note with pitch ${String(pitch)} — a MIDI pitch is a whole number from 0 to 127`);
        }
        if (typeof velocity !== "number" || !Number.isFinite(velocity) || velocity < 1 || velocity > 127) {
          throw new Error(`Invalid arrangement package: "${trackId}" has a note with velocity ${String(velocity)} — a velocity is from 1 to 127`);
        }
        if (typeof startBeats !== "number" || !Number.isFinite(startBeats) || startBeats < 0) {
          throw new Error(`Invalid arrangement package: "${trackId}" has a note starting at ${String(startBeats)} beats — a start is zero or later`);
        }
        if (typeof lengthBeats !== "number" || !Number.isFinite(lengthBeats) || lengthBeats <= 0) {
          throw new Error(`Invalid arrangement package: "${trackId}" has a note ${String(lengthBeats)} beats long — a length is greater than zero`);
        }
      }
    }
  }
  const bars = arrangement.bars;
  if (bars !== undefined && (typeof bars !== "number" || !Number.isInteger(bars) || bars < 1 || bars > 4096)) {
    throw new Error(`Invalid arrangement package: bars is ${String(bars)} — a whole number from 1 to 4096`);
  }
  const bpm = arrangement.bpm;
  if (bpm !== undefined && (typeof bpm !== "number" || !Number.isFinite(bpm) || bpm < 20 || bpm > 400)) {
    throw new Error(`Invalid arrangement package: bpm is ${String(bpm)} — a tempo from 20 to 400`);
  }
  return pkg as unknown as ArrangementPackage;
}
export function arrangementFromPackage(data: unknown): ArrangementV2 {
  return validateArrangementPackage(data).arrangement;
}
export function songFromPackage(data: unknown): ArrangementSongStructure | null {
  const song = validateArrangementPackage(data).song;
  return song ?? null;
}
