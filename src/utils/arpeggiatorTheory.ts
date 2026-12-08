import { ChordDefinition, getChordMidiNotes, formatChordName } from "./chordTheory";
export type ArpPatternType = "up" | "down" | "up_down" | "random" | "converge";
export type ArpRate = "1/8" | "1/16" | "1/8T" | "1/16T";
export type StrumDirection = "down" | "up" | "alternate";
export interface ArpConfig { pattern: ArpPatternType; rate: ArpRate; octaves: number; gate: number; }
export interface StrumConfig { direction: StrumDirection; speedMs: number; }
export const DEFAULT_ARP_CONFIG: ArpConfig = { pattern: "up_down", rate: "1/16", octaves: 2, gate: 0.8 };
export const DEFAULT_STRUM_CONFIG: StrumConfig = { direction: "down", speedMs: 25 };
export interface BakedArpeggioResult {
  steps: number[];
  pitches: (number | null)[];
  velocities: number[];
  gates: number[];
  targetTrackId: "lead" | "chords";
  totalHits: number;
}
export function expandVoicingAcrossOctaves(baseNotes: number[], octaves = 1): number[] {
  if (baseNotes.length === 0) return [];
  const unique = Array.from(new Set(baseNotes)).sort((a, b) => a - b);
  const result: number[] = [];
  for (let oct = 0; oct < octaves; oct++) {
    const shift = oct * 12;
    unique.forEach((midi) => {
      const shifted = midi + shift;
      if (shifted <= 108 && !result.includes(shifted)) {
        result.push(shifted);
      }
    });
  }
  return result.sort((a, b) => a - b);
}
export function expandArpeggioVoicing(voicing: number[], octaves = 1): number[] {
  const upper = voicing.filter((n) => n >= 48);
  return expandVoicingAcrossOctaves(upper.length > 0 ? upper : voicing, octaves);
}
export function buildArpeggioPattern(notes: number[], pattern: ArpPatternType): number[] {
  if (notes.length <= 1) return [...notes];
  const sortedAsc = [...notes].sort((a, b) => a - b);
  switch (pattern) {
    case "up":
      return sortedAsc;
    case "down":
      return [...sortedAsc].reverse();
    case "up_down": {
      const descMiddle = sortedAsc.slice(1, -1).reverse();
      return [...sortedAsc, ...descMiddle];
    }
    case "converge": {
      const result: number[] = [];
      let left = 0;
      let right = sortedAsc.length - 1;
      while (left <= right) {
        if (left === right) {
          result.push(sortedAsc[left]);
        } else {
          result.push(sortedAsc[left]);
          result.push(sortedAsc[right]);
        }
        left++;
        right--;
      }
      return result;
    }
    case "random": {
      return [...sortedAsc];
    }
    default:
      return sortedAsc;
  }
}
export function calculateStrumTiming(
  notes: number[],
  direction: StrumDirection,
  speedMs: number,
  chordIndex = 0
): Array<{ midi: number; delaySec: number; velocityScale: number }> {
  if (notes.length === 0) return [];
  const actualDir =
    direction === "alternate"
      ? chordIndex % 2 === 0
        ? "down"
        : "up"
      : direction;
  const sorted = [...notes].sort((a, b) => a - b);
  const ordered = actualDir === "down" ? sorted : [...sorted].reverse();
  const stepDelaySec = Math.max(0.005, Math.min(0.1, speedMs / 1000));
  return ordered.map((midi, i) => {
    const velocityScale = 1.0 - (i / ordered.length) * 0.15;
    return { midi, delaySec: i * stepDelaySec, velocityScale };
  });
}
export function bakeProgressionToSequencer(options: { chords: ChordDefinition[]; arpConfig?: Partial<ArpConfig>; totalSteps?: number; targetTrackId?: "lead" | "chords"; baseVelocity?: number; }): BakedArpeggioResult {
  const {
    chords,
    arpConfig: userConfig,
    totalSteps = 16,
    targetTrackId = "lead",
    baseVelocity = 105,
  } = options;
  const config: ArpConfig = { ...DEFAULT_ARP_CONFIG, ...userConfig };
  const steps = Array(totalSteps).fill(0);
  const pitches: (number | null)[] = Array(totalSteps).fill(null);
  const velocities = Array(totalSteps).fill(0);
  const gates = Array(totalSteps).fill(config.gate);
  if (chords.length === 0) {
    return { steps, pitches, velocities, gates, targetTrackId, totalHits: 0 };
  }
  const chordCount = chords.length;
  const stepsPerChord = Math.max(1, Math.floor(totalSteps / chordCount));
  const stepInterval = config.rate === "1/8" ? 2 : 1;
  let totalHits = 0;
  chords.forEach((chordDef, cIdx) => {
    const chordStartStep = cIdx * stepsPerChord;
    const chordEndStep = Math.min(totalSteps, (cIdx + 1) * stepsPerChord);
    const rawNotes = getChordMidiNotes(chordDef.root, chordDef.quality, 4, chordDef.inversion || 0, "piano");
    const expanded = expandArpeggioVoicing(rawNotes, config.octaves);
    const arpSequence = buildArpeggioPattern(expanded, config.pattern);
    let patternIdx = 0;
    for (let s = chordStartStep; s < chordEndStep; s += stepInterval) {
      if (s >= totalSteps) break;
      let midi = arpSequence[patternIdx % arpSequence.length];
      if (config.pattern === "random") {
        const randIdx = Math.floor(Math.random() * expanded.length);
        midi = expanded[randIdx];
      }
      steps[s] = 1;
      pitches[s] = midi;
      const isChordDownbeat = s === chordStartStep;
      velocities[s] = isChordDownbeat ? Math.min(127, baseVelocity + 15) : baseVelocity;
      gates[s] = config.gate;
      totalHits++;
      patternIdx++;
    }
  });
  return { steps, pitches, velocities, gates, targetTrackId, totalHits };
}
