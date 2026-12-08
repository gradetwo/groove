import { LOGIC_TICKS_PER_QUARTER } from "./logicToArrangement";
import type { ImportedPart } from "./musicxmlImport";
import type { NoteEvent } from "../types/arrangementV2";
const ROOT_MAGIC = [0x23, 0x47, 0xc0, 0xab] as const;
const ROOT_HEADER = 0x18;
const RECORD_HEADER = 0x24;
const EVENT_LINE_SIZE = 16;
const CONTINUATION_BYTE = 7;
const CONTINUATION_FLAG = 0x80;
const NOTE_STATUS = 0x90;
const DECLARED_LENGTH_OFFSET = 0x10;
const RECORD_SIZE_OFFSET = 0x1c;
const CLUSTER_OFFSET = 8;
const NOTE_ORIGIN_TICKS = 38400;
const REGION_ORIGIN_TICKS = 34560;
const METER_MARKER = 0x30;
const TEMPO_MARKER = 0x60;
const TEMPO_SLOT_AUTHORITATIVE = 0x3a6;
const TEMPO_SLOT_FALLBACK = 0x92;
export function arrangementNoteCount(arrangement: { notesByTrack?: Record<string, readonly unknown[]> }): number {
  return Object.values(arrangement.notesByTrack ?? {}).reduce((total, lane) => total + lane.length, 0);
}
export interface LogicWrittenFiles { projectData: Uint8Array; metaData: Uint8Array; }
function setU32(bytes: Uint8Array, at: number, value: number): void {
  bytes[at] = value & 0xff;
  bytes[at + 1] = (value >>> 8) & 0xff;
  bytes[at + 2] = (value >>> 16) & 0xff;
  bytes[at + 3] = (value >>> 24) & 0xff;
}
export function logicNoteLines(notes: readonly NoteEvent[]): Uint8Array {
  const body = new Uint8Array(notes.length * EVENT_LINE_SIZE * 2);
  notes.forEach((note, index) => {
    const head = index * EVENT_LINE_SIZE * 2;
    const continuation = head + EVENT_LINE_SIZE;
    body[head] = NOTE_STATUS;
    body[head + CONTINUATION_BYTE] = 0;
    setU32(body, head + 4, Math.round(note.startBeats * LOGIC_TICKS_PER_QUARTER) + NOTE_ORIGIN_TICKS);
    body[head + 0x0b] = Math.max(1, Math.min(127, Math.round(note.velocity)));
    body[head + 0x0c] = note.pitch;
    body[continuation + CONTINUATION_BYTE] = CONTINUATION_FLAG;
    setU32(body, continuation + 0x0c, Math.max(1, Math.round(note.lengthBeats * LOGIC_TICKS_PER_QUARTER)));
  });
  return body;
}
function record(tag: string, body: Uint8Array, cluster = 0): Uint8Array {
  const out = new Uint8Array(RECORD_HEADER + body.length);
  for (let i = 0; i < 4; i += 1) out[i] = tag.charCodeAt(i) & 0xff;
  setU32(out, CLUSTER_OFFSET, cluster);
  setU32(out, RECORD_SIZE_OFFSET, body.length);
  out.set(body, RECORD_HEADER);
  return out;
}
function songRecord(bpm: number): Uint8Array {
  const ticks = Math.round(bpm * 10000);
  const body = new Uint8Array(TEMPO_SLOT_AUTHORITATIVE - RECORD_HEADER + 4);
  setU32(body, TEMPO_SLOT_AUTHORITATIVE - RECORD_HEADER, ticks);
  setU32(body, TEMPO_SLOT_FALLBACK - RECORD_HEADER, ticks);
  return record("gnoS", body);
}
export function logicMetaDataPlist(bpm: number, beatsPerMeasure = 4, beatType = 4, trackCount = 0): Uint8Array {
  const empty = (key: string) => `\t<key>${key}</key><array/>\n`;
  const integer = (key: string, value: number) => `\t<key>${key}</key><integer>${value}</integer>\n`;
  const bool = (key: string, value: boolean) => `\t<key>${key}</key><${value ? "true" : "false"}/>\n`;
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n` +
    `<plist version="1.0"><dict>\n` +
    `\t<key>BeatsPerMinute</key><real>${bpm}</real>\n` +
    `\t<key>SongSignatureNumerator</key><integer>${beatsPerMeasure}</integer>\n` +
    `\t<key>SongSignatureDenominator</key><integer>${beatType}</integer>\n` +
    integer("NumberOfTracks", trackCount) +
    integer("SampleRate", 44100) +
    integer("FrameRateIndex", 1) +
    integer("SurroundFormatIndex", 5) +
    integer("Version", 3) +
    bool("isTimeCodeBased", false) +
    bool("HasARAPlugins", false) +
    bool("HasGrid", false) +
    empty("PlaybackFiles") +
    empty("UnusedAudioFiles") +
    empty("AudioFiles") +
    empty("AlchemyFiles") +
    empty("QuicksamplerFiles") +
    empty("UltrabeatFiles") +
    empty("SamplerInstrumentsFiles") +
    empty("ImpulsResponsesFiles") +
    empty("VideoFiles") +
    `</dict></plist>\n`;
  return new TextEncoder().encode(xml);
}
export function logicProjectInformationPlist(alternativeIndex: number, variantName: string): Uint8Array {
  const names = `\t<key>VariantNames</key><dict><key>${alternativeIndex}</key><string>${escapeXml(variantName)}</string></dict>\n`;
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n` +
    `<plist version="1.0"><dict>\n` +
    `\t<key>ActiveVariant</key><integer>${alternativeIndex}</integer>\n` +
    `\t<key>BundleVersion</key><real>2.0</real>\n` +
    `\t<key>HasProjectFolder</key><false/>\n` +
    names +
    names.replace("VariantNames", "VariantNamesV2") +
    `</dict></plist>\n`;
  return new TextEncoder().encode(xml);
}
export function logicDisplayStatePlist(): Uint8Array {
  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n` +
    `<plist version="1.0"><dict>\n` +
    `\t<key>displayDataVersion</key><integer>1</integer>\n` +
    `\t<key>docPreferences</key><dict/>\n` +
    `\t<key>screenVisibleFrames</key><array/>\n` +
    `\t<key>screensetCurrSlot</key><integer>0</integer>\n` +
    `\t<key>screensetDictArray</key><array/>\n` +
    `</dict></plist>\n`;
  return new TextEncoder().encode(xml);
}
function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function regionRecord(cluster: number, name: string): Uint8Array {
  const nameBytes = new TextEncoder().encode(name);
  const nameOffsetInBody = 0x34 - RECORD_HEADER;
  const body = new Uint8Array(nameOffsetInBody + 2 + nameBytes.length + 4);
  body[nameOffsetInBody] = nameBytes.length & 0xff;
  body[nameOffsetInBody + 1] = (nameBytes.length >>> 8) & 0xff;
  body.set(nameBytes, nameOffsetInBody + 2);
      setU32(body, nameOffsetInBody + 2 + nameBytes.length, 0);
  return record("qeSM", body, cluster);
}
function meterRecord(beatsPerMeasure: number, beatType: number): Uint8Array {
  const body = new Uint8Array(80);
  setU32(body, 0, METER_MARKER);
  body[0x0b] = Math.round(Math.log2(beatType));
  body[0x0c] = beatsPerMeasure;
  return record("qSvE", body);
}
function tempoRecord(): Uint8Array {
  const body = new Uint8Array(EVENT_LINE_SIZE);
  setU32(body, 0, TEMPO_MARKER);
  return record("qSvE", body);
}
export function arrangementToLogicFiles(parts: readonly ImportedPart[], bpm = 120): LogicWrittenFiles {
  const records: Uint8Array[] = [meterRecord(4, 4), tempoRecord(), songRecord(bpm)];
  parts.forEach((part, index) => {
    const cluster = index + 1;
    records.push(regionRecord(cluster, part.name));
    records.push(record("qSvE", logicNoteLines(part.notes), cluster));
  });
  const payloadLength = records.reduce((total, r) => total + r.length, 0);
  const projectData = new Uint8Array(ROOT_HEADER + payloadLength);
  ROOT_MAGIC.forEach((byte, index) => {
    projectData[index] = byte;
  });
  setU32(projectData, DECLARED_LENGTH_OFFSET, payloadLength);
  let at = ROOT_HEADER;
  for (const r of records) {
    projectData.set(r, at);
    at += r.length;
  }
  return { projectData, metaData: logicMetaDataPlist(bpm, 4, 4, parts.length) };
}
export interface LogicProjectBundle { files: Record<string, Uint8Array>; }
export function logicProjectBundle(
  parts: readonly ImportedPart[],
  bpm = 120,
  alternative = "000",
  variantName = "Arrangement"
): LogicProjectBundle {
  const { projectData } = arrangementToLogicFiles(parts, bpm);
  const parsed = Number.parseInt(alternative, 10);
  const alternativeIndex = Number.isFinite(parsed) ? parsed : 0;
  return {
    files: {
      [`Alternatives/${alternative}/ProjectData`]: projectData,
      [`Alternatives/${alternative}/MetaData.plist`]: logicMetaDataPlist(bpm, 4, 4, parts.length),
      [`Alternatives/${alternative}/DisplayState.plist`]: logicDisplayStatePlist(),
      "Resources/ProjectInformation.plist": logicProjectInformationPlist(alternativeIndex, variantName),
    },
  };
}
