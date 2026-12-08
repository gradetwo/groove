import { unzipSync } from "fflate";
import { parseXml, type XmlElement } from "./xml";
import type { NoteEvent } from "../types/arrangementV2";
export interface ImportedPart { name: string; notes: NoteEvent[]; }
export interface TimeSignature { beatsPerMeasure: number; beatType: number; startBeats: number; }
export interface MusicXmlImport {
  parts: ImportedPart[];
  title?: string;
  tempoBpm?: number;
  beatsPerMeasure?: number;
  beatType?: number;
  timeSignatureChanges?: TimeSignature[];
  problems: string[];
}
export type MusicXmlFormat = "xml" | "mxl";
export interface MusicXmlBytesImport extends MusicXmlImport { format: MusicXmlFormat; }
interface ParsedNote {
  midi?: number;
  duration: number;
  isChord: boolean;
  isRest: boolean;
  tieStart: boolean;
  tieStop: boolean;
  isGrace: boolean;
  voice?: string;
  syllable?: string;
}
interface PartMetadata { tempoBpm?: number; timeSignature?: TimeSignature; }
const STEP_SEMITONES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function tieKey(note: ParsedNote): string {
  return `${note.voice ?? "1"}|${note.midi ?? -1}`;
}
function pitchToMidi(pitch: XmlElement): number | undefined {
  const step = pitch.querySelector("step")?.textContent?.trim().toUpperCase();
  const octave = Number(pitch.querySelector("octave")?.textContent ?? NaN);
  const alter = Number(pitch.querySelector("alter")?.textContent ?? 0);
  if (!step || !(step in STEP_SEMITONES) || !Number.isFinite(octave)) return undefined;
  const midi = (octave + 1) * 12 + STEP_SEMITONES[step]! + (Number.isFinite(alter) ? alter : 0);
  return midi >= 0 && midi <= 127 ? midi : undefined;
}
function parseNoteElement(element: XmlElement): ParsedNote {
  const isRest = element.querySelector("rest") !== null;
  const isChord = element.querySelector("chord") !== null;
  const isGrace = element.querySelector("grace") !== null;
  const pitch = element.querySelector("pitch");
  const duration = Number(element.querySelector("duration")?.textContent ?? 0);
  const ties = Array.from(element.querySelectorAll("tie, tied")).map((node) => node.getAttribute("type"));
  const syllable = element.querySelector("lyric > text")?.textContent?.trim();
  const voice = element.querySelector("voice")?.textContent?.trim();
  return { ...(pitch ? { midi: pitchToMidi(pitch) } : {}), duration: Number.isFinite(duration) ? duration : 0, isChord, isRest, tieStart: ties.includes("start"), tieStop: ties.includes("stop"), isGrace, ...(syllable ? { syllable } : {}), ...(voice ? { voice } : {}) };
}
function readTempo(direction: XmlElement): number | undefined {
  const perMinute = Number(direction.querySelector("metronome > per-minute")?.textContent ?? NaN);
  if (Number.isFinite(perMinute) && perMinute > 0) return perMinute;
  const tempo = Number(direction.querySelector("sound")?.getAttribute("tempo") ?? NaN);
  return Number.isFinite(tempo) && tempo > 0 ? tempo : undefined;
}
function readTimeSignature(attributes: XmlElement): { beatsPerMeasure: number; beatType: number } | undefined {
  const beats = Number(attributes.querySelector("time > beats")?.textContent ?? NaN);
  const beatType = Number(attributes.querySelector("time > beat-type")?.textContent ?? NaN);
  if (!Number.isFinite(beats) || !Number.isFinite(beatType) || beats <= 0 || beatType <= 0) return undefined;
  return { beatsPerMeasure: beats, beatType };
}
function readPart(part: XmlElement, problems: string[], metadata: PartMetadata): NoteEvent[] {
  const notes: NoteEvent[] = [];
  const measures = Array.from(part.children).filter((child) => child.tagName === "measure");
  let divisions = 1;
  let measureLengthDivisions = 16;
  let measureStartBeats = 0;
  const open = new Map<string, { index: number; startBeats: number }>();
  measures.forEach((measure, measureIndex) => {
    const label = `measure ${measureIndex + 1}`;
    let cursorDivisions = 0;
    let chordStartDivisions = 0;
    let chordHeadIndex = -1;
    for (const child of Array.from(measure.children)) {
      if (child.tagName === "attributes") {
        const statedDivisions = Number(child.querySelector("divisions")?.textContent ?? NaN);
        if (Number.isFinite(statedDivisions) && statedDivisions > 0) divisions = statedDivisions;
        const signature = readTimeSignature(child);
        if (signature) {
          measureLengthDivisions = divisions * signature.beatsPerMeasure * (4 / signature.beatType);
          const change: TimeSignature = { ...signature, startBeats: measureStartBeats + cursorDivisions / divisions };
          if (!metadata.timeSignature) metadata.timeSignature = change;
          else if (metadata.timeSignature.beatsPerMeasure !== change.beatsPerMeasure || metadata.timeSignature.beatType !== change.beatType) {
            problems.push(
              `${label}: the time signature changes to ${change.beatsPerMeasure}/${change.beatType} at beat ${formatBeats(change.startBeats)}, and only the first signature is reported`
            );
          }
        }
        continue;
      }
      if (child.tagName === "direction") {
        const tempo = readTempo(child);
        if (tempo !== undefined && metadata.tempoBpm === undefined) metadata.tempoBpm = tempo;
        continue;
      }
      if (child.tagName === "backup") {
        const amount = Number(child.querySelector("duration")?.textContent ?? NaN);
        cursorDivisions -= Number.isFinite(amount) ? amount : 0;
        continue;
      }
      if (child.tagName === "forward") {
        const amount = Number(child.querySelector("duration")?.textContent ?? NaN);
        cursorDivisions += Number.isFinite(amount) ? amount : 0;
        continue;
      }
      if (child.tagName !== "note") continue;
      const parsed = parseNoteElement(child);
      const startDivisions = parsed.isChord ? chordStartDivisions : cursorDivisions;
      const beforeMeasure = startDivisions < 0;
      const startBeats = measureStartBeats + Math.max(0, startDivisions) / divisions;
      const lengthBeats = parsed.duration / divisions;
      if (beforeMeasure) {
        problems.push(`${label}: a backup moved the cursor before the measure's start, so a note was placed at its beginning`);
      }
      if (parsed.isGrace) {
        problems.push(`${label}: a grace note was read as a normal one, because this model has no grace notes`);
      }
      if (parsed.duration === 0 && !parsed.isChord) {
        problems.push(`${label}: a note without a duration was skipped`);
        continue;
      }
      if (!parsed.isRest && parsed.midi !== undefined) {
        const resolution = 1 / 4;
        const endsAt = startBeats + lengthBeats;
        const tieBeginning = open.get(tieKey(parsed));
        if (tieBeginning && parsed.tieStop) {
          const existing = notes[tieBeginning.index]!;
          notes[tieBeginning.index] = { ...existing, lengthBeats: Math.max(existing.lengthBeats, endsAt - existing.startBeats) };
          open.delete(tieKey(parsed));
          if (parsed.tieStart) open.set(tieKey(parsed), { index: tieBeginning.index, startBeats: existing.startBeats });
          if (!parsed.isChord) {
            chordHeadIndex = tieBeginning.index;
            if (parsed.syllable && notes[chordHeadIndex]!.syllable === undefined) {
              notes[chordHeadIndex] = { ...notes[chordHeadIndex]!, syllable: parsed.syllable };
            }
          }
        } else {
          notes.push({ pitch: parsed.midi, startBeats: Math.round(startBeats / resolution) * resolution, lengthBeats: Math.max(lengthBeats, resolution), velocity: 100, ...(parsed.syllable && !parsed.isChord ? { syllable: parsed.syllable } : {}) });
          if (parsed.tieStart) open.set(tieKey(parsed), { index: notes.length - 1, startBeats });
          if (!parsed.isChord) chordHeadIndex = notes.length - 1;
        }
        if (parsed.isChord && parsed.syllable && chordHeadIndex >= 0 && notes[chordHeadIndex]!.syllable === undefined) {
          notes[chordHeadIndex] = { ...notes[chordHeadIndex]!, syllable: parsed.syllable };
        }
      }
      if (!parsed.isChord) {
        chordStartDivisions = cursorDivisions;
        cursorDivisions += parsed.duration;
      }
    }
    measureStartBeats += measureLengthDivisions / divisions;
  });
  if (open.size > 0) problems.push(`${open.size} tie(s) never ended and were left as written`);
  return notes.sort((a, b) => a.startBeats - b.startBeats || a.pitch - b.pitch);
}
function formatBeats(beats: number): string {
  return Number.isInteger(beats) ? String(beats) : beats.toFixed(2);
}
function assemble(parts: ImportedPart[], names: string[], metadata: PartMetadata, problems: string[], title?: string): MusicXmlImport {
  if (names.length !== parts.length) problems.push(`the part list names ${names.length} part(s) and the score contains ${parts.length}`);
  const changes = metadata.timeSignature ? [metadata.timeSignature] : [];
  return { parts, ...(title ? { title } : {}), ...(metadata.tempoBpm === undefined ? {} : { tempoBpm: metadata.tempoBpm }), ...(metadata.timeSignature === undefined ? {} : { beatsPerMeasure: metadata.timeSignature.beatsPerMeasure, beatType: metadata.timeSignature.beatType }), ...(changes.length > 0 ? { timeSignatureChanges: changes } : {}), problems };
}
export function fromMusicXml(xml: string): MusicXmlImport {
  const problems: string[] = [];
  let root: XmlElement;
  try {
    root = parseXml(stripByteOrderMark(xml)).documentElement;
  } catch (error) {
    throw new Error(`the document is not well-formed XML: ${(error as Error).message}`);
  }
  if (root.tagName !== "score-partwise") {
    throw new Error(`unsupported MusicXML root "${root.tagName}" — only score-partwise is read`);
  }
  const names = Array.from(root.querySelectorAll("part-list part-name")).map((node) => node.textContent?.trim() || "Part");
  const metadata: PartMetadata = {};
  const parts: ImportedPart[] = Array.from(root.children).filter((child) => child.tagName === "part").map((part, index) => ({
    name: names[index] ?? `Part ${index + 1}`,
    notes: readPart(part, problems, metadata),
  }));
  const title = root.querySelector("work > work-title")?.textContent?.trim();
  return assemble(parts, names, metadata, problems, title || undefined);
}
function stripByteOrderMark(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04] as const;
function decodeUtf8(bytes: Uint8Array): string {
  return stripByteOrderMark(new TextDecoder().decode(bytes));
}
export function looksLikeZip(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && ZIP_SIGNATURE.every((byte, index) => bytes[index] === byte);
}
function scoreFromZip(bytes: Uint8Array): string {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch (error) {
    throw new Error(`the zip could not be read: ${(error as Error).message}`);
  }
  const names = Object.keys(entries);
  const mimetype = entries["mimetype"];
  if (mimetype) {
    const stated = decodeUtf8(mimetype).trim();
    if (stated && stated !== "application/vnd.recordare.musicxml") {
      throw new Error(`this zip is not a MusicXML container: its mimetype is "${stated}"`);
    }
  }
  const container = entries["META-INF/container.xml"];
  if (container) {
    const containerDoc = parseXml(decodeUtf8(container));
    for (const rootfile of Array.from(containerDoc.documentElement.querySelectorAll("rootfile"))) {
      const path = rootfile.getAttribute("full-path");
      if (!path || !entries[path]) continue;
      return decodeUtf8(entries[path]!);
    }
    throw new Error("this zip's META-INF/container.xml names no root file that is in the zip");
  }
  const candidates = names.filter((name) => /\.(musicxml|xml)$/i.test(name) && !name.startsWith("META-INF/"));
  if (candidates.length === 0) throw new Error("this zip has no META-INF/container.xml and no .musicxml entry, so there is no score to read in it");
  if (candidates.length > 1) throw new Error(`this zip has no META-INF/container.xml and ${candidates.length} candidate scores (${candidates.join(", ")}), so which one is the score is a guess`);
  return decodeUtf8(entries[candidates[0]!]!);
}
export async function fromMusicXmlBytes(bytes: Uint8Array): Promise<MusicXmlBytesImport> {
  if (!looksLikeZip(bytes)) {
    return { format: "xml", ...fromMusicXml(decodeUtf8(bytes)) };
  }
  let xml: string;
  try {
    xml = scoreFromZip(bytes);
  } catch (error) {
    throw new Error(`this file is a compressed MusicXML (.mxl) and could not be read: ${(error as Error).message}`);
  }
  try {
    return { format: "mxl", ...fromMusicXml(xml) };
  } catch (error) {
    throw new Error(`this file is a compressed MusicXML (.mxl) whose score could not be read: ${(error as Error).message}`);
  }
}
