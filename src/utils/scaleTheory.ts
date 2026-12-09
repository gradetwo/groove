export interface ScaleDefinition {
  id: string;
  name: { zh: string; en: string };
  intervals: number[];
  degreeLabels: string[];
  desc: { zh: string; en: string };
}
export const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const;
export function midiToNoteName(midi: number): string {
  if (!midi || midi <= 0) return "--";
  const noteIdx = midi % 12;
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[noteIdx]}${octave}`;
}
export type NoteName = typeof NOTE_NAMES[number];
export const FLAT_TO_SHARP: Record<string, NoteName> = { Db: "C#", Eb: "D#", Gb: "F#", Ab: "G#", Bb: "A#", C: "C", D: "D", E: "E", F: "F", G: "G", A: "A", B: "B", "C#": "C#", "D#": "D#", "F#": "F#", "G#": "G#", "A#": "A#" };
const ROOT_PC: Record<string, number> = { C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11 };
export const SCALES: Record<string, ScaleDefinition> = {
  chromatic: {
    id: "chromatic", name: { zh: "半音阶 (全部音符)", en: "Chromatic (All Notes)" },
    intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    degreeLabels: ["1", "#1", "2", "#2", "3", "4", "#4", "5", "#5", "6", "#6", "7"],
    desc: { zh: "自由使用全部 12 个半音，无任何音高限制", en: "Full 12-semitone chromatic scale without restrictions" },
  },
  minor_pentatonic: {
    id: "minor_pentatonic", name: { zh: "小调五声", en: "Minor Pentatonic" },
    intervals: [0, 3, 5, 7, 10], degreeLabels: ["1", "b3", "4", "5", "b7"],
    desc: { zh: "最不易走音的即兴音阶，广泛用于摇滚、布鲁斯与电子", en: "Virtually zero chance of wrong notes, foundational for Rock, Blues & EDM" },
  },
  minor: {
    id: "minor", name: { zh: "自然小调 (Aeolian)", en: "Natural Minor (Aeolian)" },
    intervals: [0, 2, 3, 5, 7, 8, 10], degreeLabels: ["1", "2", "b3", "4", "5", "b6", "b7"],
    desc: { zh: "深沉、忧郁、戏剧性，电子舞曲与流行音乐的标准基石", en: "Emotional, moody and dramatic, the bedrock of Electronic & Pop" },
  },
  major: {
    id: "major", name: { zh: "自然大调 (Ionian)", en: "Natural Major (Ionian)" },
    intervals: [0, 2, 4, 5, 7, 9, 11], degreeLabels: ["1", "2", "3", "4", "5", "6", "7"],
    desc: { zh: "明亮、开阔、积极，适用于流行、放克与大调律动", en: "Bright, uplifting, and clear, ideal for Pop, Funk & House anthems" },
  },
  major_pentatonic: {
    id: "major_pentatonic", name: { zh: "大调五声", en: "Major Pentatonic" },
    intervals: [0, 2, 4, 7, 9], degreeLabels: ["1", "2", "3", "5", "6"],
    desc: { zh: "温润通透，极富歌唱性，常见于民谣、乡村与温暖放克", en: "Soulful, warm and melodic, widely used in Gospel, R&B and Soul" },
  },
  blues: {
    id: "blues", name: { zh: "布鲁斯音阶", en: "Blues Scale" },
    intervals: [0, 3, 5, 6, 7, 10], degreeLabels: ["1", "b3", "4", "b5", "5", "b7"],
    desc: { zh: "加入灵魂蓝音 (b5 蓝调音)，带来浓厚根源与撕裂张力", en: "Features the iconic blue note (b5) for earthy soul and grit" },
  },
  dorian: {
    id: "dorian", name: { zh: "多利亚调式 (Dorian)", en: "Dorian Mode" },
    intervals: [0, 2, 3, 5, 7, 9, 10], degreeLabels: ["1", "2", "b3", "4", "5", "6", "b7"],
    desc: { zh: "略带爵士光泽的小调，升6度赋予其不落俗套的摩登感", en: "Jazzy minor mode with natural 6th, defining Disco, Funk & French House" },
  },
  phrygian_dominant: {
    id: "phrygian_dominant", name: { zh: "弗里吉亚属调式", en: "Phrygian Dominant" },
    intervals: [0, 1, 4, 5, 7, 8, 10], degreeLabels: ["1", "b2", "3", "4", "5", "b6", "b7"],
    desc: { zh: "西班牙/中东异域色彩，广泛用于 Psytrance、重金属与电影原声", en: "Exotic Spanish/Middle-Eastern flavor, staple of Psytrance & Heavy Metal" },
  },
  harmonic_minor: {
    id: "harmonic_minor", name: { zh: "和声小调", en: "Harmonic Minor" },
    intervals: [0, 2, 3, 5, 7, 8, 11], degreeLabels: ["1", "2", "b3", "4", "5", "b6", "7"],
    desc: { zh: "大7度带来强烈古典哥特与新古典神秘张力", en: "Raised 7th delivers classical tension and gothic neoclassical elegance" },
  },
  hirajoshi: {
    id: "hirajoshi", name: { zh: "平调子 (Hirajoshi)", en: "Hirajoshi" },
    intervals: [0, 2, 3, 7, 8], degreeLabels: ["1", "2", "b3", "5", "b6"],
    desc: { zh: "传统日本琴韵五声，神秘禅意，常用于 Cyberpunk 与 Ambient", en: "Traditional Japanese pentatonic scale, evoking cinematic cyber/ambient tension" },
  },
  mixolydian: {
    id: "mixolydian", name: { zh: "混合多利亚 (Mixolydian)", en: "Mixolydian Mode" },
    intervals: [0, 2, 4, 5, 7, 9, 10], degreeLabels: ["1", "2", "3", "4", "5", "6", "b7"],
    desc: { zh: "属7音大调，经典摇滚、放克与电子即兴的标配", en: "Major mode with dominant 7th, beloved in Classic Rock & Funk" },
  },
};
interface ScaleLut { mask: number; degrees: (string | null)[]; quantizeDelta: Int8Array; }
const SCALE_LUTS: Record<string, ScaleLut> = {};
for (const [id, def] of Object.entries(SCALES)) {
  let mask = 0;
  const degrees: (string | null)[] = new Array(12).fill(null);
  for (let i = 0; i < def.intervals.length; i++) {
    const iv = def.intervals[i]!;
    mask |= 1 << iv;
    degrees[iv] = i === 0 ? "R" : def.degreeLabels[i] || `${i + 1}`;
  }
  const quantizeDelta = new Int8Array(12);
  for (let pc = 0; pc < 12; pc++) {
    if ((mask & (1 << pc)) !== 0) {
      quantizeDelta[pc] = 0;
      continue;
    }
    for (let off = 1; off <= 6; off++) {
      if ((mask & (1 << ((pc - off + 12) % 12))) !== 0) {
        quantizeDelta[pc] = -off;
        break;
      }
      if ((mask & (1 << ((pc + off) % 12))) !== 0) {
        quantizeDelta[pc] = off;
        break;
      }
    }
  }
  SCALE_LUTS[id] = { mask, degrees, quantizeDelta };
}
const DEFAULT_LUT = SCALE_LUTS.minor!;
export function normalizeRootNote(note: string): NoteName {
  return FLAT_TO_SHARP[note.trim()] || "C";
}
const parsedScaleCache = new Map<string, { root: NoteName; scaleId: string }>();
export function parseScaleString(scaleStr?: string): { root: NoteName; scaleId: string } {
  if (!scaleStr) return { root: "C", scaleId: "minor" };
  const hit = parsedScaleCache.get(scaleStr);
  if (hit) return { root: hit.root, scaleId: hit.scaleId };
  const parts = scaleStr.trim().split(/[\s_]+/);
  if (parts.length === 0) return { root: "C", scaleId: "minor" };
  const root = normalizeRootNote(parts[0]!);
  const rawScale = parts.slice(1).join("_").toLowerCase();
  let scaleId = "minor";
  if (rawScale) {
    if (rawScale.includes("pentatonic")) scaleId = rawScale.includes("maj") ? "major_pentatonic" : "minor_pentatonic";
    else if (rawScale.includes("blues")) scaleId = "blues";
    else if (rawScale.includes("dorian")) scaleId = "dorian";
    else if (rawScale.includes("phrygian")) scaleId = "phrygian_dominant";
    else if (rawScale.includes("harmonic")) scaleId = "harmonic_minor";
    else if (rawScale.includes("hirajoshi")) scaleId = "hirajoshi";
    else if (rawScale.includes("mixo")) scaleId = "mixolydian";
    else if (rawScale.includes("chrom")) scaleId = "chromatic";
    else if (rawScale.includes("maj")) scaleId = "major";
  }
  const res = { root, scaleId };
  if (parsedScaleCache.size < 256) parsedScaleCache.set(scaleStr, res);
  return { root, scaleId };
}
export function isNoteInScale(midiNote: number, rootNote: NoteName, scaleId: string): boolean {
  if (midiNote <= 0) return false;
  if (scaleId === "chromatic") return true;
  const lut = SCALE_LUTS[scaleId] ?? DEFAULT_LUT;
  const rel = ((midiNote % 12) - (ROOT_PC[rootNote] ?? 0) + 12) % 12;
  return (lut.mask & (1 << rel)) !== 0;
}
export function getScaleDegree(midiNote: number, rootNote: NoteName, scaleId: string): string | null {
  if (midiNote <= 0) return null;
  const lut = SCALE_LUTS[scaleId] ?? DEFAULT_LUT;
  const rel = ((midiNote % 12) - (ROOT_PC[rootNote] ?? 0) + 12) % 12;
  return lut.degrees[rel]!;
}
export function quantizePitchToScale(midiNote: number, rootNote: NoteName, scaleId: string): number {
  if (midiNote <= 0 || scaleId === "chromatic") return midiNote;
  const lut = SCALE_LUTS[scaleId] ?? DEFAULT_LUT;
  const rel = ((midiNote % 12) - (ROOT_PC[rootNote] ?? 0) + 12) % 12;
  const delta = lut.quantizeDelta[rel]!;
  if (delta === 0) return midiNote;
  const cand = midiNote + delta;
  if (cand > 0) return cand;
  for (let offset = 1; offset <= 6; offset++) {
    const down = midiNote - offset;
    if (down > 0 && isNoteInScale(down, rootNote, scaleId)) return down;
    const up = midiNote + offset;
    if (isNoteInScale(up, rootNote, scaleId)) return up;
  }
  return midiNote;
}
export function quantizeTrackPitches(
  pitches: (number | null | undefined)[],
  rootNote: NoteName,
  scaleId: string
): (number | null)[] {
  const out = new Array<number | null>(pitches.length);
  for (let i = 0; i < pitches.length; i++) {
    const p = pitches[i];
    out[i] = p === null || p === undefined || p <= 0 ? (p ?? null) : quantizePitchToScale(p, rootNote, scaleId);
  }
  return out;
}
