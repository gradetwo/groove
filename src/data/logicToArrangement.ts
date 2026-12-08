import type { NoteEvent } from "../types/arrangementV2";
import type { ImportedPart } from "./musicxmlImport";
export const LOGIC_TICKS_PER_QUARTER = 960;
const REGION_ORIGIN_TICKS = 34560;
const NOTE_ORIGIN_TICKS = 38400;
export interface LogicProjectInput { projectData: Uint8Array; metaData: Uint8Array; }
export interface LogicProjectImport { parts: ImportedPart[]; problems: string[]; tempoBpm?: number; timeSignature?: string; }
export interface LogicProjectInfo { activeVariant?: string; }
type PlistValue = string | number | boolean | Date | Uint8Array | PlistValue[] | { [key: string]: PlistValue };
export function parsePlist(bytes: Uint8Array): PlistValue {
  if (bytes.length >= 6 && bytes[0] === 0x62 && bytes[1] === 0x70 && bytes[2] === 0x6c && bytes[3] === 0x69) {
    return parseBinaryPlist(bytes);
  }
  const text = decodeUtf8(bytes);
  return parseXmlPlist(text);
}
function decodeUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder === "undefined") {
    let out = "";
    for (const byte of bytes) out += String.fromCharCode(byte);
    return out;
  }
  return new TextDecoder("utf-8").decode(bytes);
}
interface BinaryPlistReader { bytes: Uint8Array; offsetIntSize: number; objectRefSize: number; offsets: number[]; }
function readUint(bytes: Uint8Array, offset: number, size: number): number {
  if (size === 8) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset, 8);
    return view.getUint32(0, false) * 4294967296 + view.getUint32(4, false);
  }
  let value = 0;
  for (let index = 0; index < size; index += 1) value = value * 256 + bytes[offset + index]!;
  return value;
}
function parseBinaryPlist(bytes: Uint8Array): PlistValue {
  const trailer = bytes.length - 32;
  const offsetIntSize = bytes[trailer + 6]!;
  const objectRefSize = bytes[trailer + 7]!;
  const objectCount = readUint(bytes, trailer + 8, 8);
  const topObject = readUint(bytes, trailer + 16, 8);
  const offsetTableStart = readUint(bytes, trailer + 24, 8);
  const offsets: number[] = [];
  for (let index = 0; index < objectCount; index += 1) {
    offsets.push(readUint(bytes, offsetTableStart + index * offsetIntSize, offsetIntSize));
  }
  const reader: BinaryPlistReader = { bytes, offsetIntSize, objectRefSize, offsets };
  return readBinaryObject(reader, topObject);
}
function readBinaryObject(reader: BinaryPlistReader, index: number): PlistValue {
  const { bytes, offsets, objectRefSize } = reader;
  const start = offsets[index]!;
  const marker = bytes[start]!;
  const kind = marker >> 4;
  const info = marker & 0x0f;
  const body = start + 1;
  const length = (): { length: number; start: number } => {
    if (info !== 0x0f) return { length: info, start: body };
    const sizeMarker = bytes[body]!;
    const sizeBytes = 1 << (sizeMarker & 0x0f);
    return { length: readUint(bytes, body + 1, sizeBytes), start: body + 1 + sizeBytes };
  };
  switch (kind) {
    case 0x0:
      if (info === 0x0) return false;
      if (info === 0x8) return true;
      return 0;
    case 0x1: {
      const size = 1 << info;
      return readUint(bytes, body, size);
    }
    case 0x2: {
      const size = 1 << info;
      if (size === 4) return new DataView(bytes.buffer, bytes.byteOffset + body, 4).getFloat32(0, false);
      if (size === 8) return new DataView(bytes.buffer, bytes.byteOffset + body, 8).getFloat64(0, false);
      return readUint(bytes, body, size);
    }
    case 0x3: {
      if (info !== 0x3) return 0;
      const seconds = new DataView(bytes.buffer, bytes.byteOffset + body, 8).getFloat64(0, false);
      return new Date(Date.UTC(2001, 0, 1) + seconds * 1000);
    }
    case 0x4: {
      const { length: count, start: from } = length();
      return bytes.slice(from, from + count);
    }
    case 0x5: {
      const { length: count, start: from } = length();
      let out = "";
      for (let at = 0; at < count; at += 1) out += String.fromCharCode(bytes[from + at]!);
      return out;
    }
    case 0x6: {
      const { length: count, start: from } = length();
      let out = "";
      for (let at = 0; at < count; at += 1) out += String.fromCharCode(readUint(bytes, from + at * 2, 2));
      return out;
    }
    case 0xa: {
      const { length: count, start: from } = length();
      const items: PlistValue[] = [];
      for (let at = 0; at < count; at += 1) {
        items.push(readBinaryObject(reader, readUint(bytes, from + at * objectRefSize, objectRefSize)));
      }
      return items;
    }
    case 0xd: {
      const { length: count, start: from } = length();
      const out: { [key: string]: PlistValue } = {};
      for (let at = 0; at < count; at += 1) {
        const key = readBinaryObject(reader, readUint(bytes, from + at * objectRefSize, objectRefSize));
        const value = readBinaryObject(reader, readUint(bytes, from + count * objectRefSize + at * objectRefSize, objectRefSize));
        out[String(key)] = value;
      }
      return out;
    }
    default:
      return 0;
  }
}
const XML_ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
function decodeXmlText(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (whole, entity: string) => {
    if (entity.startsWith("#x") || entity.startsWith("#X")) return String.fromCodePoint(parseInt(entity.slice(2), 16));
    if (entity.startsWith("#")) return String.fromCodePoint(parseInt(entity.slice(1), 10));
    return XML_ENTITIES[entity] ?? whole;
  });
}
function parseXmlPlist(text: string): PlistValue {
  const out: { [key: string]: PlistValue } = {};
  const keyPattern = /<key>([\s\S]*?)<\/key>/g;
  const matches: { key: string; end: number }[] = [];
  for (let match = keyPattern.exec(text); match !== null; match = keyPattern.exec(text)) {
    matches.push({ key: decodeXmlText(match[1]!), end: match.index + match[0].length });
  }
  for (let index = 0; index < matches.length; index += 1) {
    const { key, end } = matches[index]!;
    const limit = index + 1 < matches.length ? matches[index + 1]!.end : text.length;
    const segment = text.slice(end, limit);
    const value = readXmlValue(segment);
    if (value !== undefined) out[key] = value;
  }
  return out;
}
function readXmlValue(segment: string): PlistValue | undefined {
  const open = /<(\w+)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/.exec(segment);
  if (open === null) return undefined;
  const tag = open[1]!;
  const inner = open[2]!;
  if (tag === "string") return decodeXmlText(inner);
  if (tag === "integer") return Number(decodeXmlText(inner).trim());
  if (tag === "real") return Number(decodeXmlText(inner).trim());
  if (tag === "true") return true;
  if (tag === "false") return false;
  if (tag === "data") return new Uint8Array(0);
  return undefined;
}
function asRecord(value: PlistValue): { [key: string]: PlistValue } | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Uint8Array) && !(value instanceof Date)
    ? (value as { [key: string]: PlistValue })
    : undefined;
}
function numberOf(value: PlistValue | undefined): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}
export function activeVariant(projectInformation: Uint8Array): string | undefined {
  const record = asRecord(parsePlist(projectInformation));
  if (record === undefined) return undefined;
  const direct = record["ActiveVariant"];
  if (direct === undefined) return undefined;
  const text = String(direct).trim();
  if (text === "") return undefined;
  return /^\d+$/.test(text) ? text.padStart(3, "0") : text;
}
interface LogicRecord { tag: string; cluster: number; payload: Uint8Array; }
const ROOT_MAGIC = [0x23, 0x47, 0xc0, 0xab];
const RECORD_HEADER = 0x24;
function u32(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24)) >>> 0;
}
function u16(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}
function readRecords(bytes: Uint8Array): { records: LogicRecord[]; problems: string[] } {
  const problems: string[] = [];
  if (bytes.length < 0x18 || !ROOT_MAGIC.every((byte, index) => bytes[index] === byte)) {
    return { records: [], problems: ["the project data does not begin with the Logic root frame magic (23 47 C0 AB) — this is not a ProjectData file"] };
  }
  const declared = u32(bytes, 0x10);
  if (declared !== bytes.length - 0x18) {
    problems.push(`ProjectData declares ${declared} payload bytes but holds ${bytes.length - 0x18} — reading what is there`);
  }
  const records: LogicRecord[] = [];
  let offset = 0x18;
  while (offset + RECORD_HEADER <= bytes.length) {
    const tag = String.fromCharCode(bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!);
    const payloadSize = u32(bytes, offset + 0x1c);
    const end = offset + RECORD_HEADER + payloadSize;
    if (end > bytes.length || payloadSize > bytes.length) {
      problems.push(`a ${tag} record at offset ${offset} claims ${payloadSize} payload bytes, past the end of the file — stopping the record walk there`);
      break;
    }
    records.push({ tag, cluster: u32(bytes, offset + 8), payload: bytes.subarray(offset, end) });
    offset = end;
  }
  return { records, problems };
}
function recordName(payload: Uint8Array, offset: number): { name?: string; invalidUtf8: boolean } {
  if (offset + 2 > payload.length) return { invalidUtf8: false };
  const length = u16(payload, offset);
  if (length === 0 || offset + 2 + length > payload.length) return { invalidUtf8: false };
  const bytes = payload.subarray(offset + 2, offset + 2 + length);
  const trimmed = bytes[bytes.length - 1] === 0 ? bytes.subarray(0, bytes.length - 1) : bytes;
  if (trimmed.length === 0) return { invalidUtf8: false };
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(trimmed);
    return { name: text, invalidUtf8: false };
  } catch {
    return { invalidUtf8: true };
  }
}
const EMPTY_SEQUENCE_MARKER = 0xf1;
const TEMPO_MARKER = 0x60;
const METER_MARKER = 0x30;
const EVENT_LINE_SIZE = 16;
const CONTINUATION_BYTE = 7;
const CONTINUATION_FLAG = 0x80;
const NOTE_STATUS_NIBBLE = 0x9;
const NOTE_STATUS_MASK = 0xf0;
const SEQUENCE_TAIL_SIZE = EVENT_LINE_SIZE;
function firstPayloadWord(record: LogicRecord): number | undefined {
  return record.payload.length >= RECORD_HEADER + 4 ? u32(record.payload, RECORD_HEADER) : undefined;
}
function isContinuationLine(line: Uint8Array): boolean {
  return (line[CONTINUATION_BYTE]! & CONTINUATION_FLAG) !== 0;
}
function isNoteStatus(status: number): boolean {
  return (status & NOTE_STATUS_MASK) === NOTE_STATUS_NIBBLE << 4;
}
interface NoteEventAt { at: number; hasDataLine: boolean; }
function lineRun(payload: Uint8Array): NoteEventAt[] {
  const events: NoteEventAt[] = [];
  let at = 0;
  while (at + EVENT_LINE_SIZE <= payload.length) {
    const line = payload.subarray(at, at + EVENT_LINE_SIZE);
    if (u16(line, 0) === EMPTY_SEQUENCE_MARKER) break;
    if (isContinuationLine(line)) break;
    let next = at + EVENT_LINE_SIZE;
    while (
      next + EVENT_LINE_SIZE <= payload.length &&
      isContinuationLine(payload.subarray(next, next + EVENT_LINE_SIZE))
    ) {
      next += EVENT_LINE_SIZE;
    }
    if (isNoteStatus(line[0]!)) events.push({ at, hasDataLine: next > at + EVENT_LINE_SIZE });
    at = next;
  }
  return events;
}
function isCheckableEmpty(payload: Uint8Array): boolean {
  return payload.length <= SEQUENCE_TAIL_SIZE;
}
function isNoteSequence(record: LogicRecord): boolean {
  if (record.tag !== "qSvE" || record.payload.length < RECORD_HEADER + EVENT_LINE_SIZE) return false;
  const body = record.payload.subarray(RECORD_HEADER);
  if (u16(body, 0) === EMPTY_SEQUENCE_MARKER) return true;
  return isNoteStatus(body[0]!) && !isContinuationLine(body);
}
function isTempoSequence(record: LogicRecord): boolean {
  return record.tag === "qSvE" && firstPayloadWord(record) === TEMPO_MARKER;
}
function isMeterSequence(record: LogicRecord): boolean {
  return record.tag === "qSvE" && record.payload.length >= RECORD_HEADER + 80 && firstPayloadWord(record) === METER_MARKER;
}
interface TempoReading { bpm?: number; points: number; }
function readTempo(records: LogicRecord[]): TempoReading {
  const song = records.find((record) => record.tag === "gnoS");
  if (song === undefined) return { points: 0 };
  const payload = song.payload;
  const points = records .filter(isTempoSequence)
    .reduce((total, record) => total + Math.floor((record.payload.length - RECORD_HEADER) / 32), 0);
  let raw: number | undefined;
  for (const offset of [0x3a6, 0x92, 0xea]) {
    if (offset + 4 > payload.length) continue;
    const value = u32(payload, offset);
    if (value > 0 && value < 100000000) {
      raw = value;
      break;
    }
  }
  if (raw === undefined) return { points };
  return { bpm: Math.round((raw / 10000) * 1000) / 1000, points };
}
interface MeterReading { timeSignature?: string; changes: number; }
function readMeter(records: LogicRecord[]): MeterReading {
  const meter = records.find(isMeterSequence);
  if (meter === undefined) return { changes: 0 };
  const payload = meter.payload.subarray(RECORD_HEADER);
  const exponent = payload[0x0b]!;
  const numerator = payload[0x0c]!;
  if (numerator === 0 || exponent > 8) return { changes: 0 };
  const denominator = 1 << exponent;
  const changes = Math.max(0, Math.floor((payload.length - 80) / 48));
  return { timeSignature: `${numerator}/${denominator}`, changes };
}
interface NoteReading { startTicks: number; lengthTicks: number; pitch: number; velocity: number; }
function readNotes(payload: Uint8Array): { notes: NoteReading[]; zeroLength: number } {
  const notes: NoteReading[] = [];
  let zeroLength = 0;
  for (const event of lineRun(payload)) {
    const lengthTicks = event.hasDataLine ? u32(payload, event.at + 0x1c) : 0;
    const pitch = payload[event.at + 0x0c]!;
    if (pitch === 0 || pitch > 127) continue;
    if (lengthTicks === 0) zeroLength += 1;
    notes.push({ startTicks: u32(payload, event.at + 4) - NOTE_ORIGIN_TICKS, lengthTicks, pitch, velocity: payload[event.at + 0x0b]! });
  }
  return { notes, zeroLength };
}
function countAudioRegions(records: LogicRecord[]): number {
  const audioTags = new Set(["gRuA", "lFuA"]);
  return records.filter((record) => audioTags.has(record.tag)).length;
}
export function scanPluginNames(projectData: Uint8Array): string[] {
  const found = new Set<string>();
  const limit = Math.min(projectData.length, 4_000_000);
  let text = "";
  const CHUNK = 8192;
  for (let offset = 0; offset < limit; offset += CHUNK) {
    const end = Math.min(offset + CHUNK, limit);
    let piece = "";
    for (let index = offset; index < end; index += 1) piece += String.fromCharCode(projectData[index]!);
    text += piece;
  }
  for (const match of text.matchAll(/\bAU[A-Z][A-Za-z0-9]{2,20}\b/g)) found.add(match[0]);
  for (const name of ["ES2", "ES1", "EXS24", "Sampler", "Ultrabeat", "Drum Kit Designer", "Sculpture", "Retro Synth", "Alchemy", "Drummer"]) {
    if (text.includes(name)) found.add(name);
  }
  return [...found].sort();
}
function containsEmbeddedXml(payload: Uint8Array): boolean {
  const limit = Math.min(payload.length - 5, 65536);
  for (let offset = 0; offset <= limit; offset += 1) {
    if (
      payload[offset] === 0x3c &&
      payload[offset + 1] === 0x3f &&
      payload[offset + 2] === 0x78 &&
      payload[offset + 3] === 0x6d &&
      payload[offset + 4] === 0x6c
    ) {
      return true;
    }
  }
  return false;
}
function isDrummerName(name: string | undefined): boolean {
  if (name === undefined) return false;
  return /drummer|session player/i.test(name);
}
export function fromLogicProject(input: LogicProjectInput): LogicProjectImport {
  const { records, problems } = readRecords(input.projectData);
  if (records.length === 0 && problems.length > 0) {
    return { parts: [], problems };
  }
  const meta = asRecord(parsePlist(input.metaData)) ?? {};
  const metaBpm = numberOf(meta["BeatsPerMinute"]);
  const metaNumerator = numberOf(meta["SongSignatureNumerator"]);
  const metaDenominator = numberOf(meta["SongSignatureDenominator"]);
  const tempo = readTempo(records);
  const meter = readMeter(records);
  if (tempo.bpm === undefined) {
    problems.push("the project states no tempo this reader can find; the arrangement's own tempo applies");
  }
  if (tempo.points > 1) {
    problems.push(`the project holds ${tempo.points} tempo points and this model can hold one tempo — only the project's initial tempo is imported`);
  }
  if (metaBpm !== undefined && tempo.bpm !== undefined && Math.abs(metaBpm - tempo.bpm) > 0.001) {
    problems.push(`MetaData.plist says ${metaBpm} BPM and ProjectData says ${tempo.bpm} BPM — ProjectData is the authoritative copy and is what was imported`);
  }
  if (meter.timeSignature === undefined) {
    problems.push("the project states no time signature this reader can find; 4/4 applies");
  }
  if (metaNumerator !== undefined && metaDenominator !== undefined && metaDenominator !== 0) {
    const stated = `${metaNumerator}/${metaDenominator}`;
    if (meter.timeSignature !== undefined && meter.timeSignature !== stated) {
      problems.push(`MetaData.plist says ${stated} and ProjectData says ${meter.timeSignature} — ProjectData is the authoritative copy and is what was imported`);
    }
  }
  if (meter.changes > 0) {
    problems.push(`the project holds ${meter.changes} time-signature change(s) and this model can hold one meter — only the initial signature is imported`);
  }
  const notePayloadsByCluster = new Map<number, Uint8Array[]>();
  for (const record of records) {
    if (!isNoteSequence(record)) continue;
    const list = notePayloadsByCluster.get(record.cluster) ?? [];
    list.push(record.payload.subarray(RECORD_HEADER));
    notePayloadsByCluster.set(record.cluster, list);
  }
  const parts: ImportedPart[] = [];
  let zeroLengthNotes = 0;
  let regionsWithoutNotes = 0;
  let unreadableNames = 0;
  let unreadableNoteForms = 0;
  const seenClusters = new Set<number>();
  for (const record of records) {
    if (record.tag !== "qeSM") continue;
    const payloads = notePayloadsByCluster.get(record.cluster);
    if (payloads === undefined || seenClusters.has(record.cluster)) continue;
    seenClusters.add(record.cluster);
    const named = recordName(record.payload, 0x34);
    if (named.invalidUtf8) unreadableNames += 1;
    const name = named.name;
    const notes: NoteEvent[] = [];
    let regionZeroLength = 0;
    for (const payload of payloads) {
      const reading = readNotes(payload);
      regionZeroLength += reading.zeroLength;
      if (reading.notes.length === 0 && !isCheckableEmpty(payload)) unreadableNoteForms += 1;
      for (const note of reading.notes) {
        notes.push({ startBeats: note.startTicks / LOGIC_TICKS_PER_QUARTER, lengthBeats: note.lengthTicks / LOGIC_TICKS_PER_QUARTER, pitch: note.pitch, velocity: note.velocity });
      }
    }
    zeroLengthNotes += regionZeroLength;
    if (notes.length === 0) {
      regionsWithoutNotes += 1;
      continue;
    }
    parts.push({ name: name ?? `Region ${parts.length + 1}`, notes });
  }
  if (regionsWithoutNotes > 0) {
    problems.push(`${regionsWithoutNotes} MIDI region(s) hold no notes and were not added as tracks`);
  }
  if (unreadableNames > 0) {
    problems.push(`${unreadableNames} region name(s) are not valid UTF-8 and were replaced with a generic name`);
  }
  if (zeroLengthNotes > 0) {
    problems.push(`${zeroLengthNotes} note(s) were stored with a length of zero ticks and were imported as zero-length notes`);
  }
  problems.push(
    unreadableNoteForms === 0
      ? "region start positions could not be read reliably from this ProjectData version, so every part is imported from beat 0 with its internal note timing preserved — the notes are correct, their position on the timeline is not yet"
      : `region start positions could not be read reliably from this ProjectData version, so every part is imported from beat 0 with its internal note timing preserved — and on top of that, ${unreadableNoteForms} note sequence(s) are in an event form this reader does not recognise, so the notes they hold were not imported at all`
  );
  const audioRegions = countAudioRegions(records);
  if (audioRegions > 0) {
    problems.push(
      `${audioRegions} audio region reference(s) were not imported: groove has no audio track kind (TrackKindV2 is drumkit/instrument/sampler/fx/folder), so audio tracks and their regions have no counterpart here`
    );
  }
  const automationRecords = records.filter((record) => record.tag === "rpyH").length;
  if (automationRecords > 0) {
    problems.push(`automation (volume/pan envelopes, ${automationRecords} record(s)) has no counterpart in this model and was not imported`);
  }
  const pluginNames = scanPluginNames(input.projectData);
  if (pluginNames.length > 0) {
    problems.push(
      `AU plugin chains have no counterpart in this model; the project mentions: ${pluginNames.join(", ")} — remap these by hand`
    );
  }
  const embeddedXml = records.filter((record) => record.tag === "ivnE" && containsEmbeddedXml(record.payload)).length;
  if (embeddedXml > 0) {
    problems.push(`${embeddedXml} environment record(s) embed plugin state as XML, which was not read; the plugin chain was not imported`);
  }
  const drummerParts = parts.filter((part) => isDrummerName(part.name));
  if (drummerParts.length > 0) {
    problems.push(
      `${drummerParts.length} Drummer/Session Player track(s) (${drummerParts.map((part) => part.name).join(", ")}) were converted from their MIDI — the notes survive, but "Logic generated this" is a fact this model cannot hold and it is lost`
    );
  }
  const result: LogicProjectImport = { parts, problems };
  if (tempo.bpm !== undefined) result.tempoBpm = tempo.bpm;
  if (meter.timeSignature !== undefined) result.timeSignature = meter.timeSignature;
  return result;
}
function decodeBase64(value: string, what: string): Uint8Array {
  const trimmed = value.trim();
  if (trimmed === "") throw new Error(`\`${what}\` is empty — it must be the base64 of the file's bytes`);
  if (typeof Buffer !== "undefined") {
    const bytes = Buffer.from(trimmed, "base64");
    if (bytes.length === 0) throw new Error(`\`${what}\` is not valid base64`);
    return new Uint8Array(bytes);
  }
  const binary = atob(trimmed);
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) out[index] = binary.charCodeAt(index);
  return out;
}
export interface LogicProjectBase64Input { projectDataBase64: string; metaDataBase64: string; }
export function fromLogicProjectBase64(input: LogicProjectBase64Input): LogicProjectImport {
  return fromLogicProject({ projectData: decodeBase64(input.projectDataBase64, "projectDataBase64"), metaData: decodeBase64(input.metaDataBase64, "metaDataBase64") });
}
