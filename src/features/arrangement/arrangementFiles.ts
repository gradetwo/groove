import type { ArrangementV2, NoteEvent } from "../../types/arrangementV2";
import type { GrooveProject, GrooveProjectArrangement } from "../../types/project";
import type { MidiArrangementImport } from "../../data/midiToArrangement";
import { arrangementToMidi } from "../../data/arrangementToMidi";
import { unzipSync, zipSync } from "fflate";
import { logicProjectBundle } from "../../data/arrangementToLogic";
import { fromLogicProjectBase64 } from "../../data/logicToArrangement";
import { arrangementWithImportedParts, arrangementFromGroovePackage, type ArrangementImportResult } from "../../data/arrangementImport";
import { barsOf } from "../../audio/chunkedMasterWav";
import { compileArrangementToPattern } from "../../data/arrangementCompile";
import type { MusicXmlBytesImport } from "../../data/musicxmlImport";
import { DEFAULT_FX_STATE } from "../../audio/EffectsRack";
export const ARRANGEMENT_FILE_STEM = "arrangement";
export interface ProducedFile { filename: string; blob: Blob; }
export interface ProducedMidi extends ProducedFile { kind: "midi"; tracks: number; notes: number; problems: string[]; }
export interface ProducedGroove extends ProducedFile { kind: "groove"; name: string; }
export interface ProducedAls extends ProducedFile { kind: "als"; }
export interface ProducedAudio extends ProducedFile {
  kind: "wav" | "mp3" | "aac" | "opus" | "stems";
  workletsUnavailable: boolean;
  gs1HostFailures: number;
  limiterKind: string;
  bitrateKbps?: number;
}
export interface ProducedMusicXml extends ProducedFile { kind: "musicxml"; notes: number; }
export interface ImportCounts { tracks: number; notes: number; problems: string[]; }
export type ArrangementImportOutcome =
  | ({ ok: true; filename: string } & ImportCounts & { arrangement: ArrangementV2; format: string; mapped?: number })
  | { ok: false; filename: string; reason: string };
function safeFileStem(name: string): string {
  return (name .trim() .toLowerCase() .replace(/[^a-z0-9_\-\u4e00-\u9fa5]/gi, "_") .replace(/_+/g, "_") .substring(0, 40) || ARRANGEMENT_FILE_STEM);
}
function parseTimeSignature(signature: string | undefined): { beatsPerMeasure: number; beatType: number } {
  const match = /^(\d+)\s*\/\s*(\d+)$/.exec((signature ?? "").trim());
  const beatsPerMeasure = match ? Number(match[1]) : 4;
  const beatType = match ? Number(match[2]) : 4;
  if (!Number.isFinite(beatsPerMeasure) || !Number.isFinite(beatType) || beatsPerMeasure <= 0 || beatType <= 0) {
    return { beatsPerMeasure: 4, beatType: 4 };
  }
  return { beatsPerMeasure, beatType };
}
export function midiFileFor(arrangement: ArrangementV2, stem = ARRANGEMENT_FILE_STEM): ProducedMidi {
  const file = arrangementToMidi(arrangement);
  return {
    kind: "midi",
    filename: `${safeFileStem(stem)}.mid`,
    blob: new Blob([file.bytes as unknown as BlobPart], { type: "audio/midi" }),
    tracks: file.tracks.length,
    notes: file.notes,
    problems: file.problems,
  };
}
function compiledPatternFor(arrangement: ArrangementV2) {
  return compileArrangementToPattern(arrangement, arrangement.notesByTrack ?? {});
}
function grooveProjectFor(arrangement: ArrangementV2): GrooveProject {
  const pattern = compiledPatternFor(arrangement);
  const now = Date.now();
  return {
    id: `arrangement_${now}`,
    name: "Arrangement",
    genreId: ARRANGEMENT_FILE_STEM,
    genreName: "Arrangement",
    bpm: arrangement.bpm ?? 120,
    swing: 0,
    timeSignature: arrangement.timeSignature ?? "4/4",
    resolution: "1/16",
    stepCount: pattern.totalSteps ?? pattern.tracks[0]?.steps?.length ?? 16,
    patterns: { A: pattern, B: { ...pattern, tracks: [] } },
    activeSlot: "A",
    songMode: false,
    songChain: ["A"],
    loopRange: null,
    effectsRack: { ...DEFAULT_FX_STATE },
    drumKit: "808",
    isMetronome: false,
    isCountIn: false,
    tags: ["Arrangement"],
    isFavorite: false,
    createdAt: now,
    updatedAt: now,
  };
}
export async function grooveFileFor(
  arrangement: ArrangementV2,
  stem?: string,
  song?: { chain: string[]; sections: unknown[] }
): Promise<ProducedGroove> {
  const wantedStem = stem ?? arrangement.name ?? "arrangement";
  const { buildArrangementPackage, validateArrangementPackage } = await import("../sequencer/arrangementPackage");
  const pkg = buildArrangementPackage(arrangement, undefined, undefined, song as never);
  validateArrangementPackage(pkg);
  const safeStem = safeFileStem(wantedStem);
  return {
    kind: "groove",
    filename: `${safeStem}.groove`,
    blob: new Blob([JSON.stringify(pkg, null, 2)], { type: "application/json" }),
    name: safeStem,
  };
}
export async function alsFileFor(arrangement: ArrangementV2, name = "Arrangement"): Promise<ProducedAls> {
  const { exportAbletonLiveSet } = await import("../../audio/AbletonExporter");
  const result = await exportAbletonLiveSet({ bpm: arrangement.bpm ?? 120, pattern: compiledPatternFor(arrangement), genreName: name, scaleName: "chromatic" });
  return { kind: "als", filename: result.filename, blob: result.blob };
}
async function audioLaneOptions(pattern: ReturnType<typeof compileArrangementToPattern>) {
  const [{ prepareAudioLaneExport }, { appCatalogueRuntime }] = await Promise.all([import("../sequencer/hooks/audioLaneExport"), import("../../data/sampleCatalogueRuntime")]);
  return prepareAudioLaneExport(pattern, () => appCatalogueRuntime.load());
}
function renderOptionsFor(arrangement: ArrangementV2) {
  return { bpm: arrangement.bpm ?? 120, swing: 0, drumKit: "808" as const };
}
const CHUNKED_EXPORT_FROM_BARS = 16;
const CHUNKED_EXPORT_ENABLED = false;
export async function wavFileFor(
  arrangement: ArrangementV2,
  onProgress?: (fraction: number, elapsedSec: number) => void
): Promise<ProducedAudio> {
  const pattern = compiledPatternFor(arrangement);
  onProgress?.(0, 0);
  const lanes = await audioLaneOptions(pattern);
  const startedAt = Date.now();
  const options = {
    ...renderOptionsFor(arrangement),
    ...lanes.options,
    ...(onProgress
      ? {
          onRenderProgress: (renderedFrames: number, totalFrames: number) =>
            onProgress(totalFrames > 0 ? Math.min(1, renderedFrames / totalFrames) : 0, (Date.now() - startedAt) / 1000),
        }
      : {}),
  };
  if (CHUNKED_EXPORT_ENABLED && barsOf(pattern) >= CHUNKED_EXPORT_FROM_BARS) {
    const { exportMasterWavChunked } = await import("../../audio/chunkedMasterWav");
    const result = await exportMasterWavChunked(pattern, ARRANGEMENT_FILE_STEM, options);
    return {
      kind: "wav",
      filename: result.filename,
      blob: result.blob,
      workletsUnavailable: result.workletsUnavailable,
      gs1HostFailures: result.gs1HostFailures,
      limiterKind: result.limiterKind,
    };
  }
  const { exportMasterWav } = await import("../../audio/WavExporter");
  const result = await exportMasterWav(pattern, ARRANGEMENT_FILE_STEM, options);
  return {
    kind: "wav",
    filename: result.filename,
    blob: result.blob,
    workletsUnavailable: result.workletsUnavailable,
    gs1HostFailures: result.gs1HostFailures,
    limiterKind: result.limiterKind,
  };
}
export async function mp3FileFor(
  arrangement: ArrangementV2,
  options?: { preferCodec?: "aac" | "opus" | "mp3" }
): Promise<ProducedAudio> {
  const pattern = compiledPatternFor(arrangement);
  const lanes = await audioLaneOptions(pattern);
  const codec = options?.preferCodec ?? "mp3";
  try {
    const { isWebCodecsAudioSupported, exportMasterWebCodecs } = await import("../../audio/WebCodecsExporter");
    if (codec !== "mp3" && (await isWebCodecsAudioSupported(codec))) {
      const res = await exportMasterWebCodecs(pattern, ARRANGEMENT_FILE_STEM, { codec, ...renderOptionsFor(arrangement), ...lanes.options });
      return { kind: res.codec, filename: res.filename, blob: res.blob, workletsUnavailable: res.workletsUnavailable, gs1HostFailures: res.gs1HostFailures, limiterKind: res.limiterKind, bitrateKbps: res.bitrateKbps };
    }
  } catch {}
  const { exportMasterMp3 } = await import("../../audio/Mp3Exporter");
  const result = await exportMasterMp3(pattern, ARRANGEMENT_FILE_STEM, { ...renderOptionsFor(arrangement), ...lanes.options });
  return { kind: "mp3", filename: result.filename, blob: result.blob, workletsUnavailable: result.workletsUnavailable, gs1HostFailures: result.gs1HostFailures, limiterKind: result.limiterKind, bitrateKbps: result.bitrateKbps };
}
const aacFileFor = (a: ArrangementV2): Promise<ProducedAudio> => mp3FileFor(a, { preferCodec: "aac" });
const opusFileFor = (a: ArrangementV2): Promise<ProducedAudio> => mp3FileFor(a, { preferCodec: "opus" });
export async function stemsFileFor(arrangement: ArrangementV2): Promise<ProducedAudio> {
  const { exportStemsZip } = await import("../../audio/WavExporter");
  const pattern = compiledPatternFor(arrangement);
  const lanes = await audioLaneOptions(pattern);
  const result = await exportStemsZip(pattern, ARRANGEMENT_FILE_STEM, { ...renderOptionsFor(arrangement), ...lanes.options });
  return { kind: "stems", filename: result.filename, blob: result.blob, workletsUnavailable: result.workletsUnavailable, gs1HostFailures: result.gs1HostFailures, limiterKind: "rendered" };
}
export async function musicXmlFileFor(
  notes: readonly NoteEvent[],
  bars: number,
  options: { title?: string; timeSignature?: string; tempoBpm?: number } = {}
): Promise<ProducedMusicXml> {
  const { toMusicXml } = await import("../../data/musicxml");
  const { beatsPerMeasure, beatType } = parseTimeSignature(options.timeSignature);
  const title = options.title?.trim() || "Score";
  const xml = toMusicXml(notes, bars, { title, partName: title, beatsPerMeasure, beatType, ...(options.tempoBpm === undefined ? {} : { tempoBpm: options.tempoBpm }) });
  return {
    kind: "musicxml",
    filename: `${safeFileStem(title)}.musicxml`,
    blob: new Blob([xml], { type: "application/vnd.recordare.musicxml+xml" }),
    notes: notes.length,
  };
}
export function downloadProducedFile(file: ProducedFile): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const url = URL.createObjectURL(file.blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = file.filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export type ArrangementFileKind = "midi" | "groove" | "musicxml" | "unsupported" | "logic";
export function arrangementFileKind(filename: string): ArrangementFileKind {
  const lower = filename.trim().toLowerCase();
  if (lower.endsWith(".mid") || lower.endsWith(".midi")) return "midi";
  if (lower.endsWith(".groove")) return "groove";
  if (lower.endsWith(".musicxml") || lower.endsWith(".mxl") || lower.endsWith(".xml")) return "musicxml";
  if (lower.endsWith(".logicx.zip") || lower.endsWith(".zip")) return "logic";
  return "unsupported";
}
async function bytesOf(file: File): Promise<Uint8Array> {
  return new Uint8Array(await file.arrayBuffer());
}
export interface ReadMidiImport { filename: string; imported: MidiArrangementImport; }
export type MidiImportRead = { ok: true; read: ReadMidiImport } | { ok: false; filename: string; reason: string };
export async function importMidiIntoArrangement(
  arrangement: ArrangementV2,
  file: File,
  instruments?: Record<number, string>
): Promise<ArrangementImportOutcome> {
  const read = await readMidiForImport(file);
  if (!read.ok) return { ok: false, filename: read.filename, reason: read.reason };
  return placeMidiIntoArrangement(arrangement, read.read, instruments);
}
export async function readMidiForImport(file: File): Promise<MidiImportRead> {
  try {
    const { fromMidi } = await import("../../data/midiToArrangement");
    return { ok: true, read: { filename: file.name, imported: fromMidi(await bytesOf(file)) } };
  } catch (error) {
    return { ok: false, filename: file.name, reason: describeError(error) };
  }
}
export function placeMidiIntoArrangement(
  arrangement: ArrangementV2,
  read: ReadMidiImport,
  instruments?: Record<number, string>
): ArrangementImportOutcome {
  const { imported, filename } = read;
  const placed = arrangementWithImportedParts(arrangement, imported, instruments === undefined ? {} : { instruments });
  const next: ArrangementV2 = placed.arrangement;
  return {
    ok: true,
    filename,
    format: "midi",
    tracks: placed.tracks,
    notes: placed.notes,
    problems: placed.problems,
    ...(placed.mapped === undefined ? {} : { mapped: placed.mapped }),
    arrangement: next,
  };
}
export
async function importLogicIntoArrangement(arrangement: ArrangementV2, file: File): Promise<ArrangementImportOutcome> {
  try {
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
    const names = Object.keys(entries);
    const projectData = names.find((name) => /^Alternatives\/[^/]+\/ProjectData$/.test(name));
    if (!projectData) {
      return {
        ok: false,
        filename: file.name,
        reason: `"${file.name}" has no Alternatives/<n>/ProjectData, so it is not a Logic project this route reads`,
      };
    }
    const metaData = names.find((name) => /^Alternatives\/[^/]+\/MetaData\.plist$/.test(name));
    const imported = fromLogicProjectBase64({ projectDataBase64: toBase64(entries[projectData]!), metaDataBase64: toBase64(metaData ? entries[metaData]! : new Uint8Array()) });
    const placed = arrangementWithImportedParts(arrangement, { parts: imported.parts }, {});
    return {
      ok: true,
      filename: file.name,
      format: "logic",
      tracks: placed.tracks,
      notes: placed.notes,
      problems: [...(placed.problems ?? []), ...imported.problems],
      arrangement: placed.arrangement,
    };
  } catch (error) {
    return { ok: false, filename: file.name, reason: describeError(error) };
  }
}
function toBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  if (typeof Buffer !== "undefined") return Buffer.from(bytes).toString("base64");
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}
async function importGrooveIntoArrangement(arrangement: ArrangementV2, file: File): Promise<ArrangementImportOutcome> {
  try {
    const { arrangementFromPackage } = await import("../sequencer/arrangementPackage");
    const carried = arrangementFromPackage(JSON.parse(await file.text()));
    const imported: ArrangementImportResult = {
      arrangement: carried,
      trackIds: carried.tracks.map((track) => track.id),
      tracks: carried.tracks.length,
      notes: Object.values(carried.notesByTrack ?? {}).reduce((sum, list) => sum + list.length, 0),
      problems: [],
    };
    return { ok: true, filename: file.name, format: "groove", tracks: imported.tracks, notes: imported.notes, problems: imported.problems, arrangement: imported.arrangement };
  } catch (error) {
    return { ok: false, filename: file.name, reason: describeError(error) };
  }
}
export interface ReadMusicXmlImport { filename: string; imported: MusicXmlBytesImport; }
export type MusicXmlImportRead = { ok: true; read: ReadMusicXmlImport } | { ok: false; filename: string; reason: string };
export async function readMusicXmlForImport(file: File): Promise<MusicXmlImportRead> {
  try {
    const { fromMusicXmlBytes } = await import("../../data/musicxmlImport");
    return { ok: true, read: { filename: file.name, imported: await fromMusicXmlBytes(await bytesOf(file)) } };
  } catch (error) {
    return { ok: false, filename: file.name, reason: describeError(error) };
  }
}
export function placeMusicXmlIntoArrangement(
  arrangement: ArrangementV2,
  read: ReadMusicXmlImport,
  instruments?: Record<number, string>
): ArrangementImportOutcome {
  const { imported, filename } = read;
  const placed = arrangementWithImportedParts(arrangement, imported, instruments === undefined ? {} : { instruments });
  const beatType = imported.beatType;
  const beatsPerMeasure = imported.beatsPerMeasure;
  const next: ArrangementV2 = {
    ...placed.arrangement,
    ...(imported.tempoBpm === undefined ? {} : { bpm: imported.tempoBpm }),
    ...(beatsPerMeasure === undefined || beatType === undefined ? {} : { timeSignature: `${beatsPerMeasure}/${beatType}` }),
  };
  return {
    ok: true,
    filename,
    format: imported.format,
    tracks: placed.tracks,
    notes: placed.notes,
    problems: placed.problems,
    ...(placed.mapped === undefined ? {} : { mapped: placed.mapped }),
    arrangement: next,
  };
}
export async function importMusicXmlIntoArrangement(
  arrangement: ArrangementV2,
  file: File,
  instruments?: Record<number, string>
): Promise<ArrangementImportOutcome> {
  const read = await readMusicXmlForImport(file);
  if (!read.ok) return { ok: false, filename: read.filename, reason: read.reason };
  return placeMusicXmlIntoArrangement(arrangement, read.read, instruments);
}
export async function importArrangementFile(arrangement: ArrangementV2, file: File): Promise<ArrangementImportOutcome> {
  switch (arrangementFileKind(file.name)) {
    case "midi":
      return importMidiIntoArrangement(arrangement, file);
    case "groove":
      return importGrooveIntoArrangement(arrangement, file);
    case "musicxml":
      return importMusicXmlIntoArrangement(arrangement, file);
    case "logic":
      return importLogicIntoArrangement(arrangement, file);
    default:
      return { ok: false, filename: file.name, reason: `"${file.name}" is not a file this route reads (.mid, .midi, .groove, .musicxml, .mxl, .logicx.zip, .zip)` };
  }
}
import { describeError } from "../../utils/describeError";
export { describeError };
export interface ProducedLogic { kind: "logic"; filename: string; blob: Blob; tracks: number; notes: number; problems: string[]; }
export function logicFileFor(arrangement: ArrangementV2, stem = ARRANGEMENT_FILE_STEM): ProducedLogic {
  const parts = arrangement.tracks
    .filter((track) => track.kind !== "folder")
    .map((track) => ({ name: track.name, notes: arrangement.notesByTrack?.[track.id] ?? [] }));
  const bundle = logicProjectBundle(parts, arrangement.bpm ?? 120);
  const zipped = zipSync(bundle.files);
  return {
    kind: "logic",
    filename: `${safeFileStem(stem)}.logicx.zip`,
    blob: new Blob([zipped as unknown as BlobPart], { type: "application/zip" }),
    tracks: parts.length,
    notes: parts.reduce((total, part) => total + part.notes.length, 0),
    problems: [],
  };
}
