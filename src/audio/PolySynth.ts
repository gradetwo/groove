import type { PolyVoiceVariation } from "./noteVariation";
import { safeGain, safeFreq, safeVelocity } from "./dspGuards";
export interface Adsrenvelope { attack: number; decay: number; sustain: number; release: number; }
export interface SynthPreset {
  name: string;
  osc1Type: OscillatorType;
  osc2Type: OscillatorType;
  osc2DetuneCents: number;
  osc2Mix: number;
  filterCutoff: number;
  filterQ: number;
  adsr: Adsrenvelope;
  filterEnvOctaves?: number;
  filterEnvAttackScale?: number;
  filterEnvDecayScale?: number;
  resonanceCompDbPerQ?: number;
  filterSlope24?: boolean;
  keyTrackFilter?: number;
  noiseMix?: number;
  pitchSweepCents?: number;
  velocityToCutoff?: number;
  velocityToFilterEnv?: number;
  velocityToAttack?: number;
  velocityToDecay?: number;
  stereoSpread?: number;
  harmonics?: readonly number[];
  partials?: readonly InharmonicPartial[];
  partialsLevel?: number;
}
export interface InharmonicPartial { ratio: number; gain: number; decayScale?: number; }
export const BELL_PARTIALS: readonly InharmonicPartial[] = [
  { ratio: 0.56, gain: 0.85, decayScale: 1.0 },
  { ratio: 1.0, gain: 1.0, decayScale: 1.0 },
  { ratio: 1.19, gain: 0.6, decayScale: 0.8 },
  { ratio: 1.5, gain: 0.45, decayScale: 0.65 },
  { ratio: 2.0, gain: 0.5, decayScale: 0.5 },
  { ratio: 2.74, gain: 0.3, decayScale: 0.35 },
];
export const DEFAULT_SYNTH_PRESETS: Record<string, SynthPreset> = {
  analogLead: {
    name: "Analog Lead",
    osc1Type: "sawtooth",
    osc2Type: "square",
    osc2DetuneCents: 7,
    osc2Mix: 0.4,
    filterCutoff: 3800,
    filterQ: 2.5,
    adsr: { attack: 0.015, decay: 0.12, sustain: 0.7, release: 0.2 },
    velocityToCutoff: 1.1,
    velocityToFilterEnv: 0.6,
    velocityToAttack: 0.15,
    velocityToDecay: 0.2,
  },
  warmPad: {
    filterEnvOctaves: 0.55,
    filterEnvAttackScale: 2.0,
    name: "Warm Poly Pad",
    osc1Type: "triangle",
    osc2Type: "sawtooth",
    osc2DetuneCents: -9,
    osc2Mix: 0.35,
    filterCutoff: 2200,
    filterQ: 1.2,
    adsr: { attack: 0.15, decay: 0.3, sustain: 0.8, release: 0.6 },
    velocityToCutoff: 1.0,
    velocityToFilterEnv: 0.6,
    velocityToAttack: 0.05,
    velocityToDecay: 0.05,
  },
  deepPluck: {
    name: "Deep Pluck",
    osc1Type: "square",
    osc2Type: "sawtooth",
    osc2DetuneCents: 5,
    osc2Mix: 0.25,
    filterCutoff: 1800,
    filterQ: 3.0,
    adsr: { attack: 0.005, decay: 0.18, sustain: 0.15, release: 0.15 },
    velocityToCutoff: 1.9,
    velocityToFilterEnv: 1.2,
    velocityToAttack: 0.25,
    velocityToDecay: 0.45,
  },
  acidBass: {
    filterSlope24: true,
    filterEnvOctaves: 2.2,
    filterEnvAttackScale: 0.25,
    filterEnvDecayScale: 0.45,
    name: "Acid 303 Bass",
    osc1Type: "sawtooth",
    osc2Type: "square",
    osc2DetuneCents: 0,
    osc2Mix: 0.0,
    filterCutoff: 1200,
    filterQ: 6.0,
    adsr: { attack: 0.005, decay: 0.15, sustain: 0.2, release: 0.1 },
    velocityToCutoff: 2.2,
    velocityToFilterEnv: 1.4,
    velocityToAttack: 0.15,
    velocityToDecay: 0.3,
  },
  sawLead: {
    name: "Saw Lead",
    osc1Type: "sawtooth",
    osc2Type: "sawtooth",
    osc2DetuneCents: 12,
    osc2Mix: 0.5,
    filterCutoff: 4200,
    filterQ: 2.2,
    adsr: { attack: 0.012, decay: 0.15, sustain: 0.75, release: 0.22 },
    velocityToCutoff: 1.2,
    velocityToFilterEnv: 0.7,
    velocityToAttack: 0.15,
    velocityToDecay: 0.2,
  },
  squareLead: {
    name: "Square Lead",
    osc1Type: "square",
    osc2Type: "square",
    osc2DetuneCents: 8,
    osc2Mix: 0.3,
    filterCutoff: 3000,
    filterQ: 1.4,
    adsr: { attack: 0.008, decay: 0.12, sustain: 0.7, release: 0.18 },
    velocityToCutoff: 1.0,
    velocityToFilterEnv: 0.6,
    velocityToAttack: 0.15,
    velocityToDecay: 0.2,
  },
  guitarLead: {
    name: "Guitar Lead",
    osc1Type: "sawtooth",
    osc2Type: "triangle",
    osc2DetuneCents: 5,
    osc2Mix: 0.28,
    filterCutoff: 2700,
    filterQ: 3.5,
    adsr: { attack: 0.005, decay: 0.35, sustain: 0.28, release: 0.28 },
    velocityToCutoff: 1.6,
    velocityToFilterEnv: 1.0,
    velocityToAttack: 0.3,
    velocityToDecay: 0.3,
  },
  distortedGuitar: {
    name: "Distorted Guitar",
    osc1Type: "sawtooth",
    osc2Type: "sawtooth",
    osc2DetuneCents: 7,
    osc2Mix: 0.85,
    filterCutoff: 1500,
    filterQ: 6.5,
    adsr: { attack: 0.003, decay: 0.18, sustain: 0.18, release: 0.12 },
    velocityToCutoff: 1.7,
    velocityToFilterEnv: 1.1,
    velocityToAttack: 0.25,
    velocityToDecay: 0.3,
  },
  fluteLead: {
    name: "Flute Lead",
    osc1Type: "sine",
    osc2Type: "triangle",
    osc2DetuneCents: 6,
    osc2Mix: 0.28,
    filterCutoff: 2600,
    filterQ: 0.9,
    adsr: { attack: 0.12, decay: 0.18, sustain: 0.85, release: 0.32 },
    velocityToCutoff: 1.8,
    velocityToFilterEnv: 1.0,
    velocityToAttack: 0.6,
    velocityToDecay: 0.25,
  },
  pluckSynth: {
    name: "Pluck Synth",
    osc1Type: "triangle",
    osc2Type: "square",
    osc2DetuneCents: 4,
    osc2Mix: 0.3,
    filterCutoff: 2000,
    filterQ: 4.5,
    adsr: { attack: 0.003, decay: 0.14, sustain: 0.06, release: 0.12 },
    velocityToCutoff: 1.5,
    velocityToFilterEnv: 0.9,
    velocityToAttack: 0.2,
    velocityToDecay: 0.35,
  },
  supersaw: {
    filterEnvOctaves: 0.7,
    name: "Supersaw",
    osc1Type: "sawtooth",
    osc2Type: "sawtooth",
    osc2DetuneCents: 26,
    osc2Mix: 0.55,
    stereoSpread: 0.65,
    filterCutoff: 6500,
    filterQ: 1.0,
    adsr: { attack: 0.02, decay: 0.35, sustain: 0.85, release: 0.45 },
    velocityToCutoff: 0.9,
    velocityToFilterEnv: 0.5,
    velocityToAttack: 0.1,
    velocityToDecay: 0.15,
  },
  rhodesEp: {
    name: "Rhodes EP",
    osc1Type: "sine",
    osc2Type: "triangle",
    osc2DetuneCents: 4,
    osc2Mix: 0.32,
    filterCutoff: 3200,
    filterQ: 1.1,
    adsr: { attack: 0.004, decay: 0.9, sustain: 0.3, release: 0.5 },
    velocityToCutoff: 1.8,
    velocityToFilterEnv: 1.0,
    velocityToAttack: 0.6,
    velocityToDecay: 0.3,
  },
  m1Organ: {
    name: "M1 Organ",
    harmonics: [1, 0, 0.42, 0.36, 0, 0.24, 0, 0.16, 0, 0, 0, 0, 0.1],
    osc1Type: "square",
    osc2Type: "sine",
    osc2DetuneCents: 0,
    osc2Mix: 0.22,
    filterCutoff: 5200,
    filterQ: 0.7,
    adsr: { attack: 0.006, decay: 0.06, sustain: 0.95, release: 0.16 },
    velocityToCutoff: 0.7,
    velocityToFilterEnv: 0.4,
    velocityToAttack: 0.05,
    velocityToDecay: 0.05,
  },
  brassSynth: {
    filterEnvAttackScale: 2.4,
    filterEnvDecayScale: 1.3,
    name: "Brass Synth",
    osc1Type: "sawtooth",
    osc2Type: "square",
    osc2DetuneCents: 9,
    osc2Mix: 0.35,
    filterCutoff: 2500,
    filterQ: 2.4,
    adsr: { attack: 0.07, decay: 0.25, sustain: 0.8, release: 0.3 },
    velocityToCutoff: 1.8,
    velocityToFilterEnv: 1.1,
    velocityToAttack: 0.25,
    velocityToDecay: 0.2,
  },
  subBass: {
    name: "Sub Bass",
    osc1Type: "sine",
    osc2Type: "sine",
    osc2DetuneCents: 0,
    osc2Mix: 0.0,
    filterCutoff: 320,
    filterQ: 0.8,
    adsr: { attack: 0.004, decay: 0.14, sustain: 0.9, release: 0.14 },
    velocityToCutoff: 0.9,
    velocityToFilterEnv: 0.5,
    velocityToAttack: 0.1,
    velocityToDecay: 0.25,
  },
  bass808: {
    name: "808 Bass",
    osc1Type: "sine",
    osc2Type: "triangle",
    osc2DetuneCents: 3,
    osc2Mix: 0.12,
    filterCutoff: 480,
    filterQ: 0.9,
    adsr: { attack: 0.004, decay: 0.9, sustain: 0.55, release: 0.5 },
    velocityToCutoff: 1.1,
    velocityToFilterEnv: 0.6,
    velocityToAttack: 0.1,
    velocityToDecay: 0.3,
  },
  reeseBass: {
    name: "Reese Bass",
    osc1Type: "sawtooth",
    osc2Type: "sawtooth",
    osc2DetuneCents: 28,
    osc2Mix: 0.55,
    filterCutoff: 620,
    filterQ: 3.0,
    adsr: { attack: 0.012, decay: 0.35, sustain: 0.85, release: 0.3 },
    velocityToCutoff: 1.3,
    velocityToFilterEnv: 0.8,
    velocityToAttack: 0.1,
    velocityToDecay: 0.2,
  },
  walkingUpright: {
    name: "Walking Upright",
    osc1Type: "triangle",
    osc2Type: "sine",
    osc2DetuneCents: 2,
    osc2Mix: 0.3,
    filterCutoff: 700,
    filterQ: 2.0,
    adsr: { attack: 0.02, decay: 0.5, sustain: 0.15, release: 0.3 },
    velocityToCutoff: 1.5,
    velocityToFilterEnv: 1.0,
    velocityToAttack: 0.4,
    velocityToDecay: 0.3,
  },
  slapBass: {
    name: "Slap Bass",
    osc1Type: "square",
    osc2Type: "sawtooth",
    osc2DetuneCents: 6,
    osc2Mix: 0.3,
    filterCutoff: 2000,
    filterQ: 6.0,
    adsr: { attack: 0.002, decay: 0.2, sustain: 0.1, release: 0.12 },
    velocityToCutoff: 1.8,
    velocityToFilterEnv: 1.2,
    velocityToAttack: 0.3,
    velocityToDecay: 0.25,
  },
  distortedKickBass: {
    name: "Distorted Kick Bass",
    osc1Type: "sawtooth",
    osc2Type: "square",
    osc2DetuneCents: 0,
    osc2Mix: 0.25,
    filterCutoff: 900,
    filterQ: 5.0,
    adsr: { attack: 0.002, decay: 0.25, sustain: 0.4, release: 0.15 },
    velocityToCutoff: 1.2,
    velocityToFilterEnv: 0.7,
    velocityToAttack: 0.1,
    velocityToDecay: 0.25,
  },
  noiseSweep: {
    name: "Noise Sweep",
    osc1Type: "sawtooth",
    osc2Type: "sawtooth",
    osc2DetuneCents: 0,
    osc2Mix: 0.0,
    filterCutoff: 1200,
    filterQ: 5.0,
    adsr: { attack: 0.01, decay: 0.4, sustain: 0.4, release: 0.25 },
    velocityToCutoff: 0.8,
    velocityToFilterEnv: 0.5,
    velocityToAttack: 0.1,
    velocityToDecay: 0.1,
  },
  fingerBass: {
    name: "Fingerstyle Bass",
    osc1Type: "triangle",
    osc2Type: "sawtooth",
    osc2DetuneCents: 4,
    osc2Mix: 0.22,
    filterCutoff: 900,
    filterQ: 1.6,
    adsr: { attack: 0.008, decay: 0.45, sustain: 0.32, release: 0.22 },
    velocityToCutoff: 1.4,
    velocityToFilterEnv: 1.0,
    velocityToAttack: 0.4,
    velocityToDecay: 0.3,
  },
  pickBass: {
    name: "Picked Bass",
    osc1Type: "sawtooth",
    osc2Type: "square",
    osc2DetuneCents: 3,
    osc2Mix: 0.3,
    filterCutoff: 1400,
    filterQ: 2.6,
    adsr: { attack: 0.003, decay: 0.3, sustain: 0.38, release: 0.16 },
    velocityToCutoff: 1.5,
    velocityToFilterEnv: 1.1,
    velocityToAttack: 0.3,
    velocityToDecay: 0.3,
  },
  analogBass: {
    name: "Analog Synth Bass",
    osc1Type: "sawtooth",
    osc2Type: "square",
    osc2DetuneCents: 6,
    osc2Mix: 0.35,
    filterCutoff: 700,
    filterQ: 3.2,
    adsr: { attack: 0.006, decay: 0.28, sustain: 0.5, release: 0.18 },
    velocityToCutoff: 1.4,
    velocityToFilterEnv: 0.9,
    velocityToAttack: 0.1,
    velocityToDecay: 0.25,
  },
  saxLead: {
    name: "Sax Lead",
    osc1Type: "sawtooth",
    osc2Type: "square",
    osc2DetuneCents: 7,
    osc2Mix: 0.32,
    filterCutoff: 2900,
    filterQ: 2.0,
    adsr: { attack: 0.035, decay: 0.22, sustain: 0.82, release: 0.26 },
    velocityToCutoff: 1.6,
    velocityToFilterEnv: 1.0,
    velocityToAttack: 0.5,
    velocityToDecay: 0.25,
  },
  trumpetLead: {
    name: "Trumpet Lead",
    osc1Type: "sawtooth",
    osc2Type: "square",
    osc2DetuneCents: 10,
    osc2Mix: 0.38,
    filterCutoff: 4000,
    filterQ: 2.2,
    adsr: { attack: 0.045, decay: 0.18, sustain: 0.78, release: 0.22 },
    velocityToCutoff: 1.8,
    velocityToFilterEnv: 1.1,
    velocityToAttack: 0.5,
    velocityToDecay: 0.25,
  },
  mutedTrumpet: {
    name: "Muted Trumpet",
    osc1Type: "square",
    osc2Type: "sawtooth",
    osc2DetuneCents: 5,
    osc2Mix: 0.28,
    filterCutoff: 1900,
    filterQ: 4.0,
    adsr: { attack: 0.03, decay: 0.2, sustain: 0.75, release: 0.2 },
    velocityToCutoff: 1.4,
    velocityToFilterEnv: 0.9,
    velocityToAttack: 0.45,
    velocityToDecay: 0.25,
  },
  brassSection: {
    name: "Brass Section",
    osc1Type: "sawtooth",
    osc2Type: "sawtooth",
    osc2DetuneCents: 16,
    osc2Mix: 0.5,
    filterCutoff: 3200,
    filterQ: 1.8,
    adsr: { attack: 0.04, decay: 0.24, sustain: 0.8, release: 0.24 },
    velocityToCutoff: 2.0,
    velocityToFilterEnv: 1.2,
    velocityToAttack: 0.3,
    velocityToDecay: 0.2,
  },
  pianoLead: {
    name: "Acoustic Piano",
    osc1Type: "sawtooth",
    osc2Type: "sine",
    osc2DetuneCents: 3,
    osc2Mix: 0.24,
    filterCutoff: 4400,
    filterQ: 1.0,
    adsr: { attack: 0.002, decay: 1.2, sustain: 0.12, release: 0.4 },
    velocityToCutoff: 2.0,
    velocityToFilterEnv: 1.0,
    velocityToAttack: 0.5,
    velocityToDecay: 0.35,
  },
  organLead: {
    name: "Hammond Organ",
    harmonics: [1, 0, 0.3, 0.5, 0, 0.12],
    osc1Type: "square",
    osc2Type: "sine",
    osc2DetuneCents: 0,
    osc2Mix: 0.3,
    filterCutoff: 6200,
    filterQ: 0.6,
    adsr: { attack: 0.004, decay: 0.12, sustain: 0.94, release: 0.12 },
    velocityToCutoff: 1.0,
    velocityToFilterEnv: 0.6,
    velocityToAttack: 0.3,
    velocityToDecay: 0.2,
  },
  vibraphone: {
    name: "Vibraphone",
    osc1Type: "sine",
    osc2Type: "triangle",
    osc2DetuneCents: 2,
    osc2Mix: 0.3,
    filterCutoff: 5000,
    filterQ: 1.3,
    adsr: { attack: 0.002, decay: 1.6, sustain: 0.05, release: 0.8 },
    velocityToCutoff: 1.6,
    velocityToFilterEnv: 1.0,
    velocityToAttack: 0.4,
    velocityToDecay: 0.35,
  },
  stringsLead: {
    name: "String Ensemble",
    osc1Type: "sawtooth",
    osc2Type: "sawtooth",
    osc2DetuneCents: 18,
    osc2Mix: 0.5,
    filterCutoff: 3400,
    filterQ: 0.8,
    adsr: { attack: 0.35, decay: 0.4, sustain: 0.9, release: 0.9 },
    velocityToCutoff: 1.2,
    velocityToFilterEnv: 0.8,
    velocityToAttack: 0.25,
    velocityToDecay: 0.2,
  },
  pluckString: {
    name: "Plucked String",
    osc1Type: "triangle",
    osc2Type: "sawtooth",
    osc2DetuneCents: 6,
    osc2Mix: 0.24,
    filterCutoff: 2400,
    filterQ: 3.0,
    adsr: { attack: 0.002, decay: 0.5, sustain: 0.05, release: 0.28 },
    velocityToCutoff: 1.8,
    velocityToFilterEnv: 1.1,
    velocityToAttack: 0.3,
    velocityToDecay: 0.3,
  },
  panFlute: {
    name: "Pan Flute",
    osc1Type: "sine",
    osc2Type: "triangle",
    osc2DetuneCents: 5,
    osc2Mix: 0.22,
    filterCutoff: 3000,
    filterQ: 0.7,
    adsr: { attack: 0.06, decay: 0.16, sustain: 0.85, release: 0.28 },
    noiseMix: 0.16,
    velocityToCutoff: 2.1,
    velocityToFilterEnv: 1.3,
    velocityToAttack: 0.35,
    velocityToDecay: 0.2,
  },
  sitarLead: {
    name: "Sitar Lead",
    osc1Type: "sawtooth",
    osc2Type: "square",
    osc2DetuneCents: 22,
    osc2Mix: 0.42,
    filterCutoff: 3800,
    filterQ: 5.0,
    adsr: { attack: 0.002, decay: 0.9, sustain: 0.18, release: 0.5 },
    velocityToCutoff: 1.7,
    velocityToFilterEnv: 1.0,
    velocityToAttack: 0.3,
    velocityToDecay: 0.3,
  },
  accordionLead: {
    name: "Accordion Lead",
    osc1Type: "square",
    osc2Type: "sawtooth",
    osc2DetuneCents: 14,
    osc2Mix: 0.4,
    filterCutoff: 3400,
    filterQ: 1.6,
    adsr: { attack: 0.03, decay: 0.15, sustain: 0.85, release: 0.18 },
    velocityToCutoff: 1.4,
    velocityToFilterEnv: 0.9,
    velocityToAttack: 0.4,
    velocityToDecay: 0.25,
  },
  harmonicaLead: {
    name: "Harmonica Lead",
    osc1Type: "square",
    osc2Type: "triangle",
    osc2DetuneCents: 4,
    osc2Mix: 0.26,
    filterCutoff: 3200,
    filterQ: 3.4,
    adsr: { attack: 0.02, decay: 0.25, sustain: 0.6, release: 0.2 },
    velocityToCutoff: 1.6,
    velocityToFilterEnv: 1.0,
    velocityToAttack: 0.4,
    velocityToDecay: 0.25,
    noiseMix: 0.1,
  },
  marimbaLead: {
    name: "Marimba",
    osc1Type: "sine",
    osc2Type: "triangle",
    osc2DetuneCents: 0,
    osc2Mix: 0.2,
    filterCutoff: 2600,
    filterQ: 1.6,
    adsr: { attack: 0.001, decay: 0.55, sustain: 0.0, release: 0.35 },
    velocityToCutoff: 1.8,
    velocityToFilterEnv: 1.1,
    velocityToAttack: 0.3,
    velocityToDecay: 0.3,
  },
  bellLead: {
    name: "Bell Lead",
    osc1Type: "sine",
    osc2Type: "sine",
    osc2DetuneCents: 0,
    osc2Mix: 0,
    partials: BELL_PARTIALS,
    partialsLevel: 2.18,
    filterCutoff: 6000,
    filterQ: 1.0,
    adsr: { attack: 0.001, decay: 1.8, sustain: 0.0, release: 1.2 },
    velocityToCutoff: 1.6,
    velocityToFilterEnv: 1.0,
    velocityToAttack: 0.3,
    velocityToDecay: 0.3,
  },
  sineLead: {
    name: "Sine Glide Lead",
    osc1Type: "sine",
    osc2Type: "sawtooth",
    osc2DetuneCents: 0,
    osc2Mix: 0.18,
    filterCutoff: 4200,
    filterQ: 1.1,
    adsr: { attack: 0.012, decay: 0.3, sustain: 0.72, release: 0.3 },
    pitchSweepCents: -80,
    velocityToCutoff: 0.8,
    velocityToFilterEnv: 0.4,
    velocityToAttack: 0.1,
    velocityToDecay: 0.15,
  },
  fmLead: {
    name: "FM Lead",
    osc1Type: "sine",
    osc2Type: "square",
    osc2DetuneCents: 1207,
    osc2Mix: 0.45,
    filterCutoff: 5200,
    filterQ: 3.0,
    adsr: { attack: 0.002, decay: 0.22, sustain: 0.35, release: 0.14 },
    velocityToCutoff: 1.3,
    velocityToFilterEnv: 0.8,
    velocityToAttack: 0.15,
    velocityToDecay: 0.3,
  },
  cowbellLead: {
    name: "808 Cowbell Lead",
    osc1Type: "square",
    osc2Type: "square",
    osc2DetuneCents: 540,
    osc2Mix: 0.5,
    filterCutoff: 5000,
    filterQ: 6.0,
    adsr: { attack: 0.001, decay: 0.28, sustain: 0.04, release: 0.12 },
    velocityToCutoff: 1.2,
    velocityToFilterEnv: 0.8,
    velocityToAttack: 0.15,
    velocityToDecay: 0.3,
  },
  growlLead: {
    name: "Growl Lead",
    osc1Type: "square",
    osc2Type: "sawtooth",
    osc2DetuneCents: 40,
    osc2Mix: 0.55,
    filterCutoff: 1500,
    filterQ: 8.0,
    adsr: { attack: 0.008, decay: 0.4, sustain: 0.6, release: 0.2 },
    velocityToCutoff: 1.6,
    velocityToFilterEnv: 1.0,
    velocityToAttack: 0.2,
    velocityToDecay: 0.3,
  },
  hornStab: {
    name: "Horn Stab",
    osc1Type: "sawtooth",
    osc2Type: "sawtooth",
    osc2DetuneCents: 20,
    osc2Mix: 0.48,
    filterCutoff: 3000,
    filterQ: 3.0,
    adsr: { attack: 0.012, decay: 0.26, sustain: 0.1, release: 0.2 },
    velocityToCutoff: 1.9,
    velocityToFilterEnv: 1.2,
    velocityToAttack: 0.3,
    velocityToDecay: 0.25,
  },
  vinylCrackle: {
    name: "Vinyl Crackle",
    osc1Type: "sine",
    osc2Type: "sine",
    osc2DetuneCents: 0,
    osc2Mix: 0.0,
    filterCutoff: 7000,
    filterQ: 0.8,
    adsr: { attack: 0.004, decay: 0.12, sustain: 0.35, release: 0.5 },
    noiseMix: 0.9,
    velocityToCutoff: 0.5,
    velocityToFilterEnv: 0.3,
    velocityToAttack: 0.0,
    velocityToDecay: 0.0,
  },
  tapeStop: {
    name: "Tape Stop",
    osc1Type: "sawtooth",
    osc2Type: "square",
    osc2DetuneCents: 8,
    osc2Mix: 0.3,
    filterCutoff: 3000,
    filterQ: 2.0,
    adsr: { attack: 0.002, decay: 0.5, sustain: 0.3, release: 0.2 },
    pitchSweepCents: -2400,
    velocityToCutoff: 0.6,
    velocityToFilterEnv: 0.4,
    velocityToAttack: 0.0,
    velocityToDecay: 0.0,
  },
  reverseCymbal: {
    name: "Reverse Cymbal",
    osc1Type: "sine",
    osc2Type: "sine",
    osc2DetuneCents: 0,
    osc2Mix: 0.0,
    filterCutoff: 9000,
    filterQ: 0.7,
    adsr: { attack: 0.5, decay: 0.05, sustain: 0.9, release: 0.02 },
    noiseMix: 1.0,
    velocityToCutoff: 0.7,
    velocityToFilterEnv: 0.4,
    velocityToAttack: 0.0,
    velocityToDecay: 0.0,
  },
  noiseRise: {
    name: "Noise Rise",
    osc1Type: "sine",
    osc2Type: "sine",
    osc2DetuneCents: 0,
    osc2Mix: 0.0,
    filterCutoff: 4000,
    filterQ: 1.0,
    adsr: { attack: 1.1, decay: 0.1, sustain: 0.95, release: 0.05 },
    noiseMix: 1.0,
    pitchSweepCents: 700,
    velocityToCutoff: 0.8,
    velocityToFilterEnv: 0.5,
    velocityToAttack: 0.0,
    velocityToDecay: 0.0,
  },
  sweepDown: {
    name: "Sweep Down",
    osc1Type: "sawtooth",
    osc2Type: "sine",
    osc2DetuneCents: 0,
    osc2Mix: 0.15,
    filterCutoff: 5200,
    filterQ: 1.2,
    adsr: { attack: 0.005, decay: 0.8, sustain: 0.2, release: 0.3 },
    noiseMix: 0.5,
    pitchSweepCents: -1200,
    velocityToCutoff: 0.8,
    velocityToFilterEnv: 0.5,
    velocityToAttack: 0.0,
    velocityToDecay: 0.0,
  },
  subDrop: {
    name: "Sub Drop",
    osc1Type: "sine",
    osc2Type: "triangle",
    osc2DetuneCents: 0,
    osc2Mix: 0.1,
    filterCutoff: 300,
    filterQ: 1.0,
    adsr: { attack: 0.004, decay: 1.0, sustain: 0.3, release: 0.6 },
    pitchSweepCents: -1200,
    velocityToCutoff: 0.9,
    velocityToFilterEnv: 0.5,
    velocityToAttack: 0.0,
    velocityToDecay: 0.0,
  },
  laserZap: {
    name: "Laser Zap",
    osc1Type: "square",
    osc2Type: "sawtooth",
    osc2DetuneCents: 12,
    osc2Mix: 0.3,
    filterCutoff: 6000,
    filterQ: 4.0,
    adsr: { attack: 0.001, decay: 0.12, sustain: 0.0, release: 0.08 },
    pitchSweepCents: -1900,
    velocityToCutoff: 0.7,
    velocityToFilterEnv: 0.4,
    velocityToAttack: 0.0,
    velocityToDecay: 0.0,
  },
};
export interface PolyVoiceCleanup { sources: AudioScheduledSourceNode[]; gains: GainNode[]; stopTime: number; }
const MIDI_FREQ_LUT = Float64Array.from({ length: 128 }, (_, m) => 440 * Math.pow(2, (m - 69) / 12));
export function midiToFreq(midi: number): number {
  if (midi >= 0 && midi < 128 && (midi | 0) === midi) return MIDI_FREQ_LUT[midi]!;
  return 440 * Math.pow(2, (midi - 69) / 12);
}
export const VELOCITY_CURVE_EXPONENT = 2;
export function velocityScaledCutoff(
  preset: Pick<SynthPreset, "filterCutoff" | "keyTrackFilter" | "velocityToCutoff">,
  midiNote: number,
  velocity: number
): number {
  const base = keyTrackedCutoff(preset, midiNote);
  const depth = preset.velocityToCutoff ?? 0;
  if (!(depth > 0)) return base;
  return safeFreq(base * Math.pow(2, depth * (velocityCurve(velocity) - 1)), base);
}
export function keyTrackedCutoff(
  preset: Pick<SynthPreset, "filterCutoff" | "keyTrackFilter">,
  midiNote: number
): number {
  const depth = preset.keyTrackFilter ?? DEFAULT_KEY_TRACK_DEPTH;
  const authored = safeFreq(preset.filterCutoff, 12000);
  if (!(depth > 0)) return authored;
  const ratio = Math.pow(safeFreq(midiToFreq(midiNote), 440) / midiToFreq(KEY_TRACK_REFERENCE_MIDI), depth);
  return safeFreq(authored * ratio, 12000);
}
export const KEY_TRACK_REFERENCE_MIDI = 60;
export const DEFAULT_KEY_TRACK_DEPTH = 0.5;
export function velocityCurve(velocity: number): number {
  if (Number.isNaN(velocity) || velocity <= 0) return 0;
  if (velocity >= 1) return 1;
  return Math.pow(velocity, VELOCITY_CURVE_EXPONENT);
}
const FILTER_ENV_OCTAVES = Math.log2(2.5);
const RESONANCE_COMP_DB_PER_Q = 0.6;
const RESONANCE_COMP_MAX_DB = 6;
export function resonanceCompensationGainDb(
  filterQ: number,
  perQ: number = RESONANCE_COMP_DB_PER_Q
): number {
  if (!(perQ > 0)) return 0;
  const q = Number.isFinite(filterQ) ? filterQ : 1;
  const db = -Math.min(RESONANCE_COMP_MAX_DB, perQ * Math.max(0, q - 1));
  return db === 0 ? 0 : db;
}
const VELOCITY_FILTER_SETTLE_SEC = 0.0005;
export function stereoSpreadGains(spread: number): { left: number; right: number } {
  const amount = Number.isFinite(spread) ? Math.max(0, Math.min(1, spread)) : 0;
  const angle = ((1 + amount) * Math.PI) / 4;
  return { left: Math.cos(angle), right: Math.sin(angle) };
}
export function unisonOuterDetuneCents(
  osc2DetuneCents: number,
  multiple = UNISON_OUTER_DETUNE_MULTIPLE
): number {
  const base = Number.isFinite(osc2DetuneCents) ? osc2DetuneCents : 0;
  return base * multiple;
}
export const UNISON_OUTER_DETUNE_MULTIPLE = 1.6;
export function periodicWaveCoefficients(
  harmonics: readonly number[] | undefined
): { real: Float32Array; imag: Float32Array } | null {
  if (!harmonics || harmonics.length === 0) return null;
  const amp = harmonics.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = amp.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  const real = new Float32Array(amp.length + 1);
  const imag = new Float32Array(amp.length + 1);
  for (let i = 0; i < amp.length; i += 1) imag[i + 1] = amp[i] / total;
  return { real, imag };
}
export const MAX_INHARMONIC_PARTIALS = 6;
export interface NormalisedPartial { ratio: number; gain: number; decayScale: number; }
export function normalisedPartials(preset: Pick<SynthPreset, "partials" | "partialsLevel">): NormalisedPartial[] | null {
  const declared = preset.partials;
  if (!declared || declared.length === 0) return null;
  const usable = declared
    .filter((part) => Number.isFinite(part.ratio) && part.ratio > 0 && Number.isFinite(part.gain) && part.gain > 0)
    .slice(0, MAX_INHARMONIC_PARTIALS);
  if (usable.length === 0) return null;
  const total = usable.reduce((sum, part) => sum + part.gain, 0);
  const level = Number.isFinite(preset.partialsLevel ?? 1) ? Math.max(0, preset.partialsLevel ?? 1) : 1;
  if (total <= 0 || level <= 0) return null;
  return usable.map((part) => ({
    ratio: part.ratio,
    gain: (part.gain / total) * level,
    decayScale: (() => {
      const declared = part.decayScale ?? 1;
      return Number.isFinite(declared) && declared > 0 ? declared : 1;
    })(),
  }));
}
export function voiceOscillatorTypes(preset: SynthPreset): OscillatorType[] {
  const bank = normalisedPartials(preset);
  if (bank) return bank.map(() => "sine" as OscillatorType);
  const base: OscillatorType[] = [preset.osc1Type, preset.osc2Type];
  const spread = Math.max(0, Math.min(MAX_STEREO_SPREAD, preset.stereoSpread ?? 0));
  return spread > 0 ? [...base, preset.osc1Type, preset.osc1Type] : base;
}
export const MAX_STEREO_SPREAD = 0.7;
const noiseBufferCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function sharedNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const cached = noiseBufferCache.get(ctx);
  if (cached) return cached;
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.25));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x2f6e2b1;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    data[i] = (seed / 0xffffffff) * 2 - 1;
  }
  noiseBufferCache.set(ctx, buffer);
  return buffer;
}
export function playPolySynthNote(
  ctx: BaseAudioContext,
  dest: AudioNode,
  midiNote: number,
  time: number,
  durationSec: number,
  velocity: number,
  preset: SynthPreset = DEFAULT_SYNTH_PRESETS.analogLead,
  variation: PolyVoiceVariation | null = null
): PolyVoiceCleanup {
  const sources: AudioScheduledSourceNode[] = [];
  const gains: GainNode[] = [];
  const freq = safeFreq(midiToFreq(midiNote), 440);
  const safeVel = safeVelocity(velocity);
  const velCurve = velocityCurve(safeVel);
  const { osc1Type, osc2Type, osc2DetuneCents, osc2Mix, filterQ, adsr } = preset;
  const filterCutoff = keyTrackedCutoff(preset, midiNote) * (variation ? variation.cutoffScale : 1);
  const velocityToCutoff = preset.velocityToCutoff ?? 0;
  const velocityCutoff =
    velocityToCutoff === 0
      ? filterCutoff
      : safeFreq(filterCutoff * Math.pow(2, velocityToCutoff * (velCurve - 1)), filterCutoff);
  const attackScale = 1 + (preset.velocityToAttack ?? 0) * (1 - velCurve);
  const decayScale = 1 + (preset.velocityToDecay ?? 0) * (1 - velCurve);
  const partialBank = normalisedPartials(preset);
  let osc1: OscillatorNode | null = null;
  let osc2: OscillatorNode | null = null;
  let mixerOut: AudioNode;
  const gateEnd = time + Math.max(0.05, durationSec);
  if (partialBank) {
    let stage: AudioNode[] = [];
    for (const partial of partialBank) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      const partialFreq = safeFreq(freq * partial.ratio, freq);
      osc.frequency.setValueAtTime(partialFreq, time);
      if (preset.pitchSweepCents) {
        const sweepEnd = safeFreq(freq * Math.pow(2, preset.pitchSweepCents / 1200) * partial.ratio, partialFreq);
        osc.frequency.exponentialRampToValueAtTime(sweepEnd, gateEnd);
      }
      const gain = ctx.createGain();
      const peak = Math.max(0.0001, partial.gain);
      const attackFloor = 0.0001;
      const partialAttackSec = Math.max(0.002, adsr.attack * attackScale);
      const decaySec = Math.max(0.02, adsr.decay * decayScale * partial.decayScale);
      const decayEnd = time + partialAttackSec + decaySec;
      const plannedStop = gateEnd + Math.max(0.01, adsr.release) + 0.01;
      const releaseSec = Math.max(0.004, Math.min(0.05, adsr.release));
      const releaseAt = Math.max(decayEnd, plannedStop - releaseSec);
      gain.gain.setValueAtTime(attackFloor, time);
      gain.gain.linearRampToValueAtTime(peak, time + partialAttackSec);
      gain.gain.exponentialRampToValueAtTime(Math.max(attackFloor, peak * 0.0005), decayEnd);
      gain.gain.exponentialRampToValueAtTime(attackFloor, releaseAt);
      osc.connect(gain);
      osc.start(time);
      osc.stop(releaseAt + 0.01);
      sources.push(osc);
      gains.push(gain);
      stage.push(gain);
    }
    while (stage.length > 1) {
      const next: AudioNode[] = [];
      for (let i = 0; i < stage.length; i += 2) {
        if (i + 1 >= stage.length) {
          next.push(stage[i]);
          continue;
        }
        const sum = ctx.createGain();
        sum.gain.setValueAtTime(1, time);
        stage[i].connect(sum);
        stage[i + 1].connect(sum);
        gains.push(sum);
        next.push(sum);
      }
      stage = next;
    }
    mixerOut = stage[0];
  } else {
  const osc1Node = ctx.createOscillator();
  const osc2Node = ctx.createOscillator();
  osc1 = osc1Node;
  osc2 = osc2Node;
  osc1Node.type = osc1Type;
  const wave = periodicWaveCoefficients(preset.harmonics);
  if (wave) osc1Node.setPeriodicWave(ctx.createPeriodicWave(wave.real, wave.imag));
  osc1Node.frequency.setValueAtTime(freq, time);
  osc2Node.type = osc2Type;
  osc2Node.frequency.setValueAtTime(freq, time);
  osc2Node.detune.setValueAtTime(osc2DetuneCents + (variation ? variation.detuneCents : 0), time);
  if (preset.pitchSweepCents) {
    const sweepEnd = safeFreq(freq * Math.pow(2, preset.pitchSweepCents / 1200), freq);
    osc1Node.frequency.exponentialRampToValueAtTime(sweepEnd, gateEnd);
    osc2Node.frequency.exponentialRampToValueAtTime(sweepEnd, gateEnd);
  }
  const osc1Gain = ctx.createGain();
  const osc2Gain = ctx.createGain();
  osc1Gain.gain.setValueAtTime(1 - osc2Mix * 0.5, time);
  osc2Gain.gain.setValueAtTime(osc2Mix, time);
  osc1Node.connect(osc1Gain);
  osc2Node.connect(osc2Gain);
  mixerOut = osc1Gain;
  const spread = Math.max(0, Math.min(MAX_STEREO_SPREAD, preset.stereoSpread ?? 0));
  if (!partialBank && spread > 0) {
    const osc3 = ctx.createOscillator();
    const osc4 = ctx.createOscillator();
    const outerGain = ctx.createGain();
    const splitter = ctx.createChannelSplitter(2);
    const merge = ctx.createChannelMerger(2);
    const leftBus = ctx.createGain();
    const rightBus = ctx.createGain();
    const outerCents = unisonOuterDetuneCents(osc2DetuneCents);
    for (const [osc, cents] of [[osc3, outerCents], [osc4, -outerCents]] as const) {
      osc.type = osc1Type;
      osc.frequency.setValueAtTime(freq, time);
      osc.detune.setValueAtTime(cents + (variation ? variation.detuneCents : 0), time);
      if (preset.pitchSweepCents) {
        const sweepEnd = safeFreq(freq * Math.pow(2, preset.pitchSweepCents / 1200), freq);
        osc.frequency.exponentialRampToValueAtTime(sweepEnd, gateEnd);
      }
      osc.start(time);
      osc.stop(gateEnd + Math.max(0.01, adsr.release) + 0.01);
      sources.push(osc);
    }
    outerGain.gain.setValueAtTime(osc2Mix * 0.5, time);
    osc3.connect(outerGain);
    osc4.connect(outerGain);
    const { left, right } = stereoSpreadGains(spread);
    outerGain.connect(splitter);
    splitter.connect(leftBus, 0);
    splitter.connect(rightBus, 1);
    leftBus.gain.setValueAtTime(left, time);
    rightBus.gain.setValueAtTime(right, time);
    osc1Gain.connect(merge, 0, 0);
    osc1Gain.connect(merge, 0, 1);
    osc2Gain.connect(merge, 0, 0);
    osc2Gain.connect(merge, 0, 1);
    leftBus.connect(merge, 0, 0);
    rightBus.connect(merge, 0, 1);
    gains.push(outerGain, leftBus, rightBus);
    mixerOut = merge;
  }
  }
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  let filter2: BiquadFilterNode | null = null;
  if (preset.filterSlope24) {
    filter2 = ctx.createBiquadFilter();
    filter2.type = "lowpass";
    filter2.Q.setValueAtTime(1, time);
  }
  const cutoffStages: AudioParam[] = filter2 ? [filter.frequency, filter2.frequency] : [filter.frequency];
  cutoffStages.forEach((param) => param.setValueAtTime(filterCutoff, time));
  filter.Q.setValueAtTime(filterQ, time);
  if (velocityCutoff !== filterCutoff) {
    const settleSec = Math.min(VELOCITY_FILTER_SETTLE_SEC, adsr.attack * 0.5);
    if (settleSec > 0) {
      cutoffStages.forEach((param) => param.exponentialRampToValueAtTime(velocityCutoff, time + settleSec));
    }
  }
  const velocityToFilterEnv = preset.velocityToFilterEnv ?? 0;
  const envOctaves = preset.filterEnvOctaves ?? FILTER_ENV_OCTAVES;
  const peakFilter =
    velocityToFilterEnv === 0 || velCurve >= 1
      ? safeFreq(Math.min(velocityCutoff * Math.pow(2, envOctaves), 18000))
      : safeFreq(Math.min(velocityCutoff * Math.pow(2, Math.max(0, envOctaves + velocityToFilterEnv * (velCurve - 1))), 18000));
  if (envOctaves > 0) {
    const sweepAttackEnd = time + adsr.attack * attackScale * (preset.filterEnvAttackScale ?? 1);
    const sweepDecayEnd = sweepAttackEnd + adsr.decay * decayScale * (preset.filterEnvDecayScale ?? 1);
    cutoffStages.forEach((param) => {
      param.exponentialRampToValueAtTime(peakFilter, sweepAttackEnd);
      param.exponentialRampToValueAtTime(velocityCutoff, sweepDecayEnd);
    });
  }
  const compDb = resonanceCompensationGainDb(filterQ, preset.resonanceCompDbPerQ ?? RESONANCE_COMP_DB_PER_Q);
  if (compDb !== 0) {
    const resonanceComp = ctx.createGain();
    resonanceComp.gain.setValueAtTime(Math.pow(10, compDb / 20), time);
    mixerOut.connect(resonanceComp);
    resonanceComp.connect(filter);
  } else {
    mixerOut.connect(filter);
  }
  let lastFilter: BiquadFilterNode = filter;
  if (filter2) {
    filter.Q.setValueAtTime(Math.max(0.7, filterQ * 0.5), time);
    filter.connect(filter2);
    lastFilter = filter2;
  }
  const noiseMix = Math.max(0, Math.min(1, preset.noiseMix ?? 0));
  if (noiseMix > 0) {
    const noise = ctx.createBufferSource();
    noise.buffer = sharedNoiseBuffer(ctx);
    noise.loop = true;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(noiseMix, time);
    noise.connect(noiseGain);
    noiseGain.connect(lastFilter === filter ? filter : lastFilter);
    noise.start(time);
    noise.stop(time + Math.max(0.05, durationSec) + Math.max(0.01, adsr.release) + 0.01);
    sources.push(noise);
    gains.push(noiseGain);
  }
  const ampGain = ctx.createGain();
  const maxVolume = safeGain(velCurve * 0.8, 0.001);
  const attackStart = 0.0001;
  const attackPeak = Math.max(0.001, maxVolume);
  const attackEnd = time + Math.max(0.002, adsr.attack * attackScale);
  const decayEnd = attackEnd + Math.max(0.01, adsr.decay * decayScale);
  const sustainLevel = Math.max(0.0001, maxVolume * adsr.sustain);
  const noteReleaseStart = time + Math.max(0.05, durationSec);
  const noteEndTime = noteReleaseStart + Math.max(0.01, adsr.release);
  const releaseStartValue = safeGain(
    noteReleaseStart <= attackEnd
      ? attackStart *
        Math.pow(attackPeak / attackStart, (noteReleaseStart - time) / (attackEnd - time))
      : noteReleaseStart < decayEnd
        ? attackPeak *
          Math.pow(sustainLevel / attackPeak, (noteReleaseStart - attackEnd) / (decayEnd - attackEnd))
        : sustainLevel
  );
  ampGain.gain.setValueAtTime(attackStart, time);
  if (noteReleaseStart <= attackEnd) {
    ampGain.gain.exponentialRampToValueAtTime(releaseStartValue, noteReleaseStart);
  } else {
    ampGain.gain.exponentialRampToValueAtTime(attackPeak, attackEnd);
    if (noteReleaseStart < decayEnd) {
      ampGain.gain.exponentialRampToValueAtTime(releaseStartValue, noteReleaseStart);
    } else {
      ampGain.gain.exponentialRampToValueAtTime(sustainLevel, decayEnd);
      if (noteReleaseStart > decayEnd) {
        ampGain.gain.setValueAtTime(sustainLevel, noteReleaseStart);
      }
    }
  }
  ampGain.gain.exponentialRampToValueAtTime(attackStart, noteEndTime);
  lastFilter.connect(ampGain);
  ampGain.connect(dest);
  if (osc1 && osc2) {
    osc1.start(time);
    osc2.start(time);
    osc1.stop(noteEndTime + 0.01);
    osc2.stop(noteEndTime + 0.01);
    sources.push(osc1, osc2);
  }
  gains.push(ampGain);
  return { sources, gains, stopTime: noteEndTime + 0.01 };
}
