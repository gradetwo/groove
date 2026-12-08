import { satisfyTones } from "./prosody";
export interface MelodyOptions {
  tones?: number[];
  tonic: number;
  mode?: "major" | "minor";
  bars?: number;
  form?: "AABA" | "ABAB";
  range?: [number, number];
  seed?: number;
  density?: number;
}
export interface GeneratedMelody {
  prosody?: { checked: number; adjusted: number; remaining: number };
  steps: number[];
  pitch: number[];
  velocity: number[];
  gate: number[];
  contour: string[];
  phrases: Array<{ label: string; contour: string; fromStep: number; toStep: number }>;
  range: [number, number];
  seed: number;
  statistics: { notes: number; slots: number; distinctPitches: number; intervalRange: [number, number] };
}
export function melodyNotes(
  melody: Pick<GeneratedMelody, "steps" | "pitch" | "velocity" | "gate">,
  beatsPerStep: number = 4 / STEPS_PER_BAR
): Array<{ pitch: number; startBeats: number; lengthBeats: number; velocity: number }> {
  const count = Math.min(melody.steps.length, melody.pitch.length, melody.velocity.length, melody.gate.length);
  const notes = [];
  for (let index = 0; index < count; index += 1) {
    notes.push({
      pitch: melody.pitch[index]!,
      startBeats: Number((melody.steps[index]! * beatsPerStep).toFixed(6)),
      lengthBeats: Number((Math.max(melody.gate[index]!, 1) * beatsPerStep).toFixed(6)),
      velocity: melody.velocity[index]!,
    });
  }
  return notes;
}
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] } as const;
const CONTOURS = ["arch", "valley", "rising", "falling"] as const;
const STEPS_PER_BAR = 16;
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function contourHeights(kind: string, n: number): number[] {
  return Array.from({ length: n }, (_, index) => {
    const x = n <= 1 ? 0 : index / (n - 1);
    switch (kind) {
      case "valley":
        return 1 - Math.sin(Math.PI * x);
      case "rising":
        return x;
      case "falling":
        return 1 - x;
      default:
        return Math.sin(Math.PI * x);
    }
  });
}
const degreeToMidi = (degree: number, tonic: number, scale: readonly number[]) => {
  const octave = Math.floor(degree / scale.length);
  return tonic + scale[((degree % scale.length) + scale.length) % scale.length] + octave * 12;
};
export function generateMelody(options: MelodyOptions): GeneratedMelody {
  const tonic = Math.max(0, Math.min(108, Math.round(options.tonic)));
  const mode = options.mode ?? "major";
  const scale = SCALES[mode];
  const bars = Math.max(2, Math.min(32, Math.floor(options.bars ?? 8)));
  const seed = options.seed ?? 1;
  const random = rng(seed);
  const form = options.form === "ABAB" ? ["A", "B", "A", "B"] : ["A", "A", "B", "A"];
  const requested = options.range ?? [tonic, tonic + 24];
  const lo = Math.max(0, Math.min(requested[0], requested[1]));
  const hi = Math.min(127, Math.max(lo + 12, Math.min(requested[1], lo + 24)));
  const span = Math.max(1, hi - lo);
  const slots = bars * STEPS_PER_BAR;
  const steps = new Array(slots).fill(0);
  const pitch = new Array(slots).fill(0);
  const velocity = new Array(slots).fill(0);
  const gate = new Array(slots).fill(1);
  const phrases: GeneratedMelody["phrases"] = [];
  const contours: string[] = [];
  const perPhrase = Math.max(2, Math.round(bars / 4));
  const density = Math.max(0.1, Math.min(1, options.density ?? 0.55));
  const phraseCache = new Map<string, { kind: string; degrees: number[] }>();
  const chosen = new Map<string, { kind: string; degrees: number[] }>();
  const built = new Map<string, number>();
  for (const label of ["A", "B"]) {
    const kind = label === "B" ? "valley" : CONTOURS[Math.floor(random() * 2)];
    const count = perPhrase * 4;
    const heights = contourHeights(kind, count);
    const degrees = heights.map((height, index) => {
      const base = Math.round((height * span) / 2);
      const wobble = random() < 0.25 ? (random() < 0.5 ? -1 : 1) : 0;
      return base + wobble;
    });
    phraseCache.set(label, { kind, degrees });
  }
  for (let phraseIndex = 0; phraseIndex < 4; phraseIndex += 1) {
    const label = form[phraseIndex];
    if (!chosen.has(label)) chosen.set(label, phraseCache.get(label)!);
    const { kind, degrees } = chosen.get(label)!;
    contours.push(kind);
    const fromStep = phraseIndex * perPhrase * STEPS_PER_BAR;
    const toStep = Math.min(slots, fromStep + perPhrase * STEPS_PER_BAR);
    if (fromStep >= toStep) break;
    phrases.push({ label, contour: kind, fromStep, toStep });
    const firstOccurrence = built.get(label);
    if (firstOccurrence !== undefined) {
      const length = Math.max(0, toStep - fromStep);
      steps.splice(fromStep, length, ...steps.slice(firstOccurrence, firstOccurrence + length));
      pitch.splice(fromStep, length, ...pitch.slice(firstOccurrence, firstOccurrence + length));
      velocity.splice(fromStep, length, ...velocity.slice(firstOccurrence, firstOccurrence + length));
      gate.splice(fromStep, length, ...gate.slice(firstOccurrence, firstOccurrence + length));
      continue;
    }
    built.set(label, fromStep);
    let n = 0;
    for (let step = fromStep; step < toStep; step += 2) {
      const degree = degrees[n % degrees.length];
      n += 1;
      if (random() > density) continue;
      const midi = Math.max(lo, Math.min(hi, degreeToMidi(degree, lo, scale)));
      steps[step] = 1;
      pitch[step] = midi;
      velocity[step] = 70 + Math.round(random() * 40);
      gate[step] = steps[step + 2] ? 2 : 1;
    }
  }
  const soundingIndexes = pitch.map((_, index) => index).filter((index) => steps[index] > 0);
  const sounding = pitch.filter((_, index) => steps[index] > 0);
  const prosodyFeedback = (() => {
    const tones = options.tones;
    if (!tones || tones.length === 0 || sounding.length === 0) return null;
    const checked = Math.min(tones.length, sounding.length);
    const repaired = satisfyTones(sounding.slice(0, checked), tones.slice(0, checked), { range: [lo, hi] });
    for (let i = 0; i < checked; i += 1) pitch[soundingIndexes[i]!] = repaired.pitches[i]!;
    return { checked, adjusted: repaired.adjusted, remaining: repaired.remaining };
  })();
  const intervals: number[] = [];
  for (let i = 1; i < sounding.length; i += 1) intervals.push(sounding[i] - sounding[i - 1]);
  return {
    steps,
    pitch,
    velocity,
    gate,
    ...(prosodyFeedback ? { prosody: prosodyFeedback } : {}),
    contour: contours,
    phrases,
    range: [lo, hi],
    seed,
    statistics: { notes: sounding.length, slots, distinctPitches: new Set(sounding).size, intervalRange: intervals.length ? [Math.min(...intervals), Math.max(...intervals)] : [0, 0] },
  };
}
