import { makeDistortionCurve, synthesizeAnatomyKickVoice } from "./AnatomyKickEngine";
export type DrumKitType = "808" | "909" | "acoustic" | "cyber" | string;
import { safeFreq, safeVelocity } from "./dspGuards";
import { hitVariation, noiseOffsetForHit, noiseOffsetForLayer } from "./noise";
function noiseStartOffset(
  ctx: BaseAudioContext,
  buffer: AudioBuffer | null,
  position: number,
  layerIndex = 0,
  layerCount = 1
): number {
  if (!buffer || ctx.sampleRate <= 0) return 0;
  const headroom = Math.ceil(ctx.sampleRate * 0.5);
  const samples =
    layerCount > 1
      ? noiseOffsetForLayer(position, layerIndex, buffer.length, headroom, layerCount)
      : noiseOffsetForHit(position, buffer.length, headroom);
  return samples / ctx.sampleRate;
}
export function getBaseDrumKit(kit: DrumKitType): "808" | "909" | "acoustic" | "cyber" {
  if (kit === "808" || kit === "909" || kit === "acoustic" || kit === "cyber") return kit;
  const lower = kit.toLowerCase();
  if (lower.includes("808") || lower.includes("orphic")) return "808";
  if (lower.includes("acoustic") || lower.includes("skin")) return "acoustic";
  if (lower.includes("neural") || lower.includes("cyber")) return "cyber";
  return "909";
}
export function drumKitForVoice(kit: DrumKitType): "808" | "909" | "acoustic" | "cyber" {
  if (typeof kit === "string" && kit.startsWith("kick:")) return "909";
  return getBaseDrumKit(kit);
}
export interface VelocityTimbre { brightness: number; decayScale: number; transientScale: number; }
export const VELOCITY_BRIGHTNESS_TILT = 0.35;
export const VELOCITY_DECAY_TILT = 0.3;
export const VELOCITY_TRANSIENT_EXP = 0.35;
export const VELOCITY_TRANSIENT_FLOOR = 0.02;
export function velocityTimbre(vel: number): VelocityTimbre {
  const v = !Number.isFinite(vel) ? 0 : Math.min(1, Math.max(0, vel));
  const soft = 1 - v;
  return {
    brightness: 1 - VELOCITY_BRIGHTNESS_TILT * soft,
    decayScale: 1 + VELOCITY_DECAY_TILT * soft,
    transientScale: Math.max(VELOCITY_TRANSIENT_FLOOR, Math.pow(v, VELOCITY_TRANSIENT_EXP)),
  };
}
export type PercussionFamily = "membrane" | "metal" | "wood" | "shaker" | "composite" | "clap" | "cowbell";
export type PercussionModel =
  | "cowbell"
  | "clap"
  | "rim_shaker"
  | "conga"
  | "bongo"
  | "timbale"
  | "tom"
  | "agogo"
  | "triangle"
  | "clave"
  | "rimshot"
  | "woodblock"
  | "shaker"
  | "cabasa"
  | "guiro"
  | "tambourine";
export interface PercussionModelSpec {
  family: PercussionFamily;
  baseHz: number;
  centreHz: number;
  decay: number;
  attack: number;
  partials: number;
  ratio: number;
  q: number;
  metalLayer?: boolean;
}
export const PERCUSSION_MODELS: Record<PercussionModel, PercussionModelSpec> = {
  cowbell: { family: "cowbell", baseHz: 540, centreHz: 850, decay: 0.22, attack: 0, partials: 2, ratio: 1.4815, q: 5 },
  clap: { family: "clap", baseHz: 0, centreHz: 1100, decay: 0.32, attack: 0, partials: 0, ratio: 0, q: 2 },
  rim_shaker: { family: "composite", baseHz: 900, centreHz: 4200, decay: 0.09, attack: 0.002, partials: 0, ratio: 0, q: 1.2 },
  conga: { family: "membrane", baseHz: 210, centreHz: 1400, decay: 0.42, attack: 0, partials: 2, ratio: 1.58, q: 6 },
  bongo: { family: "membrane", baseHz: 340, centreHz: 2400, decay: 0.22, attack: 0, partials: 2, ratio: 1.62, q: 8 },
  timbale: { family: "membrane", baseHz: 260, centreHz: 3200, decay: 0.3, attack: 0, partials: 3, ratio: 2.9, q: 7 },
  tom: { family: "membrane", baseHz: 130, centreHz: 900, decay: 0.55, attack: 0, partials: 2, ratio: 1.5, q: 4 },
  agogo: { family: "metal", baseHz: 560, centreHz: 1900, decay: 0.35, attack: 0, partials: 2, ratio: 1.47, q: 6 },
  triangle: { family: "metal", baseHz: 5200, centreHz: 6200, decay: 0.9, attack: 0.004, partials: 3, ratio: 2.76, q: 8 },
  clave: { family: "wood", baseHz: 1200, centreHz: 2500, decay: 0.03, attack: 0, partials: 1, ratio: 1, q: 18 },
  rimshot: { family: "wood", baseHz: 400, centreHz: 1700, decay: 0.04, attack: 0, partials: 1, ratio: 1, q: 10 },
  woodblock: { family: "wood", baseHz: 1200, centreHz: 3000, decay: 0.06, attack: 0, partials: 2, ratio: 2.4, q: 14 },
  shaker: { family: "shaker", baseHz: 0, centreHz: 6500, decay: 0.09, attack: 0.004, partials: 0, ratio: 0, q: 0.9 },
  cabasa: { family: "shaker", baseHz: 0, centreHz: 8500, decay: 0.07, attack: 0.002, partials: 0, ratio: 0, q: 1.4 },
  guiro: { family: "shaker", baseHz: 0, centreHz: 3800, decay: 0.12, attack: 0.001, partials: 0, ratio: 0, q: 2.5 },
  tambourine: { family: "shaker", baseHz: 0, centreHz: 5500, decay: 0.18, attack: 0.003, partials: 0, ratio: 0, q: 1.1, metalLayer: true },
};
export const PERCUSSION_MODEL_IDS = Object.keys(PERCUSSION_MODELS) as PercussionModel[];
export const KICK_BODY_DRIVE: Record<"808" | "909" | "acoustic" | "cyber", number> = { 808: 0.42, 909: 0.55, acoustic: 0.22, cyber: 0.7 };
function applyKickSaturation(
  ctx: BaseAudioContext,
  gain: GainNode,
  dest: AudioNode,
  drive: number
): AudioNode {
  if (!(drive > 0) || typeof (ctx as BaseAudioContext).createWaveShaper !== "function") return dest;
  try {
    const shaper = ctx.createWaveShaper();
    shaper.curve = makeDistortionCurve(drive) as Float32Array<ArrayBuffer>;
    shaper.oversample = "2x";
    gain.connect(shaper);
    shaper.connect(dest);
    return shaper;
  } catch {
    gain.connect(dest);
    return dest;
  }
}
const PERCUSSION_NAME_PATTERNS: ReadonlyArray<readonly [RegExp, PercussionModel]> = [
  [/rim[_\-\s]?shak|shak.*rim/, "rim_shaker"],
  [/cowbell|campana/, "cowbell"],
  [/clap|snap/, "clap"],
  [/conga|tumbadora|quinto/, "conga"],
  [/bongo/, "bongo"],
  [/timbal|repinique|caixa|atabaque/, "timbale"],
  [/surdo|djembe|darbuka|tabla|cuica|low.?tom|floor.?tom|\btom\b/, "tom"],
  [/agogo|agogô|bell|铜铃/, "agogo"],
  [/triangle|triang/, "triangle"],
  [/clave/, "clave"],
  [/rimshot|reggae.?rim|\brim\b/, "rimshot"],
  [/wood.?block/, "woodblock"],
  [/tambourine|pandeiro/, "tambourine"],
  [/guiro|güiro/, "guiro"],
  [/cabasa/, "cabasa"],
  [/shaker|maraca|guache|chocalho/, "shaker"],
];
export function instrumentWantsPercussionVoice(instrument?: string | null): boolean {
  if (!instrument || typeof instrument !== "string") return false;
  const token = instrument.toLowerCase();
  return /clap|snap|rimshot|reggae.?rim/.test(token);
}
export function resolvePercussionModel(
  kit: DrumKitType,
  instrument?: string | null
): PercussionModel {
  if (instrument && typeof instrument === "string") {
    const token = instrument.toLowerCase();
    for (const [pattern, model] of PERCUSSION_NAME_PATTERNS) {
      if (pattern.test(token)) return model;
    }
  }
  return drumKitForVoice(kit) === "808" ? "cowbell" : "clap";
}
export interface DrumVoiceCleanup { sources: AudioScheduledSourceNode[]; gains: GainNode[]; stopTime: number; envelope?: DrumVoiceEnvelope; }
export interface DrumVoiceEnvelope { startTime: number; peak: number; decayEndTime: number; floor: number; }
export function drumEnvelopeLevelAt(env: DrumVoiceEnvelope, t: number): number {
  const { startTime, peak, decayEndTime, floor } = env;
  if (!Number.isFinite(t)) return floor;
  if (t <= startTime) return peak;
  if (t >= decayEndTime) return floor;
  const span = decayEndTime - startTime;
  if (!(span > 0)) return floor;
  return peak * Math.pow(floor / peak, (t - startTime) / span);
}
export function synthesizeKick(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  vel: number,
  pitchOffset: number,
  kit: DrumKitType,
  noiseBuffer: AudioBuffer | null,
  noisePosition = 0
): DrumVoiceCleanup {
  vel = safeVelocity(vel);
  if (kit.startsWith("kick:")) {
    const presetId = kit.slice(5);
    return synthesizeAnatomyKickVoice(ctx, dest, time, vel, presetId, noiseBuffer, noisePosition);
  }
  const sources: AudioScheduledSourceNode[] = [];
  const gains: GainNode[] = [];
  const basePitch = pitchOffset > 24 ? pitchOffset - 36 : pitchOffset;
  const hit = hitVariation(noisePosition);
  const pitchMultiplier = Math.pow(2, basePitch / 12) * hit.pitchRatio;
  const timbre = velocityTimbre(vel);
  const decayOf = (base: number) => base * timbre.decayScale * hit.decayScale;
  const levelOf = (base: number) => base * hit.levelScale;
  if (kit === "808") {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const startFreq = 160 * pitchMultiplier;
    const endFreq = 42 * pitchMultiplier;
    osc.type = "sine";
    osc.frequency.setValueAtTime(startFreq, time);
    osc.frequency.exponentialRampToValueAtTime(endFreq + 15, time + 0.045);
    osc.frequency.exponentialRampToValueAtTime(endFreq, time + 0.28);
    const bodyDecay = decayOf(0.65);
    const kickVol = levelOf(vel * 1.35);
    gain.gain.setValueAtTime(kickVol, time);
    gain.gain.exponentialRampToValueAtTime(kickVol * 0.7, time + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + bodyDecay);
    osc.connect(gain);
    applyKickSaturation(ctx, gain, dest, KICK_BODY_DRIVE["808"]);
    osc.start(time);
    osc.stop(time + bodyDecay + 0.05);
    sources.push(osc);
    gains.push(gain);
    if (noiseBuffer) {
      const click = ctx.createBufferSource();
      click.buffer = noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = safeFreq(2400 * timbre.brightness);
      filter.Q.value = 4;
      const clickGain = ctx.createGain();
      const clickDecay = decayOf(0.015);
      clickGain.gain.setValueAtTime(levelOf(vel * 0.6 * timbre.transientScale), time);
      clickGain.gain.exponentialRampToValueAtTime(0.0001, time + clickDecay);
      click.connect(filter);
      filter.connect(clickGain);
      clickGain.connect(dest);
      click.start(time, noiseStartOffset(ctx, noiseBuffer, noisePosition));
      click.stop(time + Math.max(0.02, clickDecay + 0.005));
      sources.push(click);
      gains.push(clickGain);
    }
    return { sources, gains, stopTime: time + bodyDecay + 0.05 };
  } else if (kit === "909") {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const startFreq = 260 * pitchMultiplier;
    const endFreq = 48 * pitchMultiplier;
    osc.type = "sine";
    osc.frequency.setValueAtTime(startFreq, time);
    osc.frequency.exponentialRampToValueAtTime(endFreq, time + 0.05);
    const bodyDecay = decayOf(0.38);
    const kickVol = levelOf(vel * 1.25);
    gain.gain.setValueAtTime(kickVol, time);
    gain.gain.exponentialRampToValueAtTime(kickVol * 0.5, time + 0.06);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + bodyDecay);
    osc.connect(gain);
    applyKickSaturation(ctx, gain, dest, KICK_BODY_DRIVE["909"]);
    osc.start(time);
    osc.stop(time + bodyDecay + 0.02);
    sources.push(osc);
    gains.push(gain);
    if (noiseBuffer) {
      const click = ctx.createBufferSource();
      click.buffer = noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = safeFreq(1100 * timbre.brightness);
      filter.Q.value = 2.5;
      const clickGain = ctx.createGain();
      const clickDecay = decayOf(0.025);
      clickGain.gain.setValueAtTime(levelOf(vel * 0.8 * timbre.transientScale), time);
      clickGain.gain.exponentialRampToValueAtTime(0.0001, time + clickDecay);
      click.connect(filter);
      filter.connect(clickGain);
      clickGain.connect(dest);
      click.start(time, noiseStartOffset(ctx, noiseBuffer, noisePosition));
      click.stop(time + clickDecay + 0.005);
      sources.push(click);
      gains.push(clickGain);
    }
    return { sources, gains, stopTime: time + bodyDecay + 0.02 };
  } else if (kit === "acoustic") {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const startFreq = 120 * pitchMultiplier;
    const endFreq = 54 * pitchMultiplier;
    osc.type = "triangle";
    osc.frequency.setValueAtTime(startFreq, time);
    osc.frequency.exponentialRampToValueAtTime(endFreq, time + 0.07);
    const bodyDecay = decayOf(0.35);
    const kickVol = levelOf(vel * 1.1);
    gain.gain.setValueAtTime(kickVol, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + bodyDecay);
    osc.connect(gain);
    applyKickSaturation(ctx, gain, dest, KICK_BODY_DRIVE["acoustic"]);
    osc.start(time);
    osc.stop(time + bodyDecay + 0.03);
    sources.push(osc);
    gains.push(gain);
    if (noiseBuffer) {
      const click = ctx.createBufferSource();
      click.buffer = noiseBuffer;
      const clickFilter = ctx.createBiquadFilter();
      clickFilter.type = "bandpass";
      clickFilter.frequency.value = safeFreq(3000 * timbre.brightness);
      clickFilter.Q.value = 2.2;
      const clickGain = ctx.createGain();
      const clickDecay = decayOf(0.012);
      clickGain.gain.setValueAtTime(levelOf(vel * 0.28 * timbre.transientScale), time);
      clickGain.gain.exponentialRampToValueAtTime(0.0001, time + clickDecay);
      click.connect(clickFilter);
      clickFilter.connect(clickGain);
      clickGain.connect(dest);
      click.start(time, noiseStartOffset(ctx, noiseBuffer, noisePosition));
      click.stop(time + clickDecay + 0.01);
      sources.push(click);
      gains.push(clickGain);
    }
    return { sources, gains, stopTime: time + bodyDecay + 0.03 };
  } else {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    const startFreq = 220 * pitchMultiplier;
    const endFreq = 40 * pitchMultiplier;
    osc1.type = "sine";
    osc2.type = "triangle";
    osc1.frequency.setValueAtTime(startFreq, time);
    osc2.frequency.setValueAtTime(startFreq * 0.5, time);
    osc1.frequency.exponentialRampToValueAtTime(endFreq, time + 0.06);
    osc2.frequency.exponentialRampToValueAtTime(endFreq, time + 0.06);
    const bodyDecay = decayOf(0.45);
    gain.gain.setValueAtTime(levelOf(vel * 1.3), time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + bodyDecay);
    osc1.connect(gain);
    osc2.connect(gain);
    applyKickSaturation(ctx, gain, dest, KICK_BODY_DRIVE.cyber);
    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + bodyDecay + 0.03);
    osc2.stop(time + bodyDecay + 0.03);
    sources.push(osc1, osc2);
    gains.push(gain);
    return { sources, gains, stopTime: time + bodyDecay + 0.03 };
  }
}
export function synthesizeSnare(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  vel: number,
  pitchOffset: number,
  kit: DrumKitType,
  noiseBuffer: AudioBuffer | null,
  noisePosition = 0
): DrumVoiceCleanup {
  vel = safeVelocity(vel);
  const sources: AudioScheduledSourceNode[] = [];
  const gains: GainNode[] = [];
  const basePitch = pitchOffset > 24 ? pitchOffset - 60 : pitchOffset;
  const hit = hitVariation(noisePosition);
  const pitchMultiplier = Math.pow(2, basePitch / 12) * hit.pitchRatio;
  const decayOf = (base: number) => base * timbre.decayScale * hit.decayScale;
  const levelOf = (base: number) => base * hit.levelScale;
  const effectiveKit = drumKitForVoice(kit);
  const timbre = velocityTimbre(vel);
  if (effectiveKit === "808") {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc1.type = "sine";
    osc2.type = "sine";
    osc1.frequency.setValueAtTime(180 * pitchMultiplier, time);
    osc2.frequency.setValueAtTime(332 * pitchMultiplier, time);
    osc1.frequency.exponentialRampToValueAtTime(140 * pitchMultiplier, time + 0.08);
    osc2.frequency.exponentialRampToValueAtTime(260 * pitchMultiplier, time + 0.08);
    const bodyDecay = decayOf(0.12);
    oscGain.gain.setValueAtTime(levelOf(vel * 0.65), time);
    oscGain.gain.exponentialRampToValueAtTime(0.001, time + bodyDecay);
    osc1.connect(oscGain);
    osc2.connect(oscGain);
    oscGain.connect(dest);
    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + bodyDecay + 0.03);
    osc2.stop(time + bodyDecay + 0.03);
    sources.push(osc1, osc2);
    gains.push(oscGain);
    if (noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = safeFreq(1800 * timbre.brightness);
      filter.Q.value = 1.0;
      const noiseGain = ctx.createGain();
      const noiseDecay = decayOf(0.22);
      noiseGain.gain.setValueAtTime(levelOf(vel * 0.85 * timbre.transientScale), time);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, time + noiseDecay);
      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(dest);
      noise.start(time, noiseStartOffset(ctx, noiseBuffer, noisePosition));
      noise.stop(time + noiseDecay + 0.02);
      sources.push(noise);
      gains.push(noiseGain);
      return { sources, gains, stopTime: time + Math.max(0.24, bodyDecay + 0.03, noiseDecay + 0.02) };
    }
    return { sources, gains, stopTime: time + Math.max(0.24, bodyDecay + 0.03) };
  } else if (effectiveKit === "909") {
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(220 * pitchMultiplier, time);
    osc.frequency.exponentialRampToValueAtTime(95 * pitchMultiplier, time + 0.07);
    const bodyDecay = decayOf(0.14);
    oscGain.gain.setValueAtTime(levelOf(vel * 0.8), time);
    oscGain.gain.exponentialRampToValueAtTime(0.001, time + bodyDecay);
    osc.connect(oscGain);
    oscGain.connect(dest);
    osc.start(time);
    osc.stop(time + bodyDecay + 0.02);
    sources.push(osc);
    gains.push(oscGain);
    if (noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "highpass";
      filter.frequency.value = safeFreq(1200 * timbre.brightness);
      const noiseGain = ctx.createGain();
      const snapTime = decayOf(0.08);
      const noiseDecay = decayOf(0.28);
      noiseGain.gain.setValueAtTime(levelOf(vel * 0.95 * timbre.transientScale), time);
      noiseGain.gain.exponentialRampToValueAtTime(levelOf(vel * 0.3 * timbre.transientScale), time + snapTime);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, time + noiseDecay);
      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(dest);
      noise.start(time, noiseStartOffset(ctx, noiseBuffer, noisePosition));
      noise.stop(time + noiseDecay + 0.02);
      sources.push(noise);
      gains.push(noiseGain);
      return { sources, gains, stopTime: time + Math.max(0.3, bodyDecay + 0.02, noiseDecay + 0.02) };
    }
    return { sources, gains, stopTime: time + Math.max(0.3, bodyDecay + 0.02) };
  } else if (kit === "acoustic") {
    const osc = ctx.createOscillator();
    const toneGain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(195 * pitchMultiplier, time);
    osc.frequency.exponentialRampToValueAtTime(135, time + 0.055);
    const bodyDecay = decayOf(0.14);
    toneGain.gain.setValueAtTime(levelOf(vel * 0.78), time);
    toneGain.gain.exponentialRampToValueAtTime(0.001, time + bodyDecay);
    osc.connect(toneGain);
    toneGain.connect(dest);
    osc.start(time);
    osc.stop(time + bodyDecay + 0.03);
    sources.push(osc);
    gains.push(toneGain);
    if (noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = safeFreq(2200 * timbre.brightness);
      filter.Q.value = 1.5;
      const noiseGain = ctx.createGain();
      const noiseDecay = decayOf(0.22);
      noiseGain.gain.setValueAtTime(levelOf(vel * 0.88 * timbre.transientScale), time);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, time + noiseDecay);
      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(dest);
      noise.start(time, noiseStartOffset(ctx, noiseBuffer, noisePosition));
      noise.stop(time + noiseDecay + 0.02);
      sources.push(noise);
      gains.push(noiseGain);
      return { sources, gains, stopTime: time + Math.max(0.24, bodyDecay + 0.03, noiseDecay + 0.02) };
    }
    return { sources, gains, stopTime: time + Math.max(0.22, bodyDecay + 0.03) };
  } else {
    const osc = ctx.createOscillator();
    const toneGain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(190 * pitchMultiplier, time);
    osc.frequency.exponentialRampToValueAtTime(110, time + 0.06);
    const bodyDecay = decayOf(0.12);
    toneGain.gain.setValueAtTime(levelOf(vel * 0.75), time);
    toneGain.gain.exponentialRampToValueAtTime(0.001, time + bodyDecay);
    osc.connect(toneGain);
    toneGain.connect(dest);
    osc.start(time);
    osc.stop(time + bodyDecay + 0.03);
    sources.push(osc);
    gains.push(toneGain);
    if (noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = safeFreq(2200 * timbre.brightness);
      filter.Q.value = 1.4;
      const noiseGain = ctx.createGain();
      const noiseDecay = decayOf(0.2);
      noiseGain.gain.setValueAtTime(levelOf(vel * 0.9 * timbre.transientScale), time);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, time + noiseDecay);
      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(dest);
      noise.start(time, noiseStartOffset(ctx, noiseBuffer, noisePosition));
      noise.stop(time + noiseDecay + 0.02);
      sources.push(noise);
      gains.push(noiseGain);
      return { sources, gains, stopTime: time + Math.max(0.22, bodyDecay + 0.03, noiseDecay + 0.02) };
    }
    return { sources, gains, stopTime: time + Math.max(0.22, bodyDecay + 0.03) };
  }
}
export const OPEN_HAT_MAX_DECAY_SEC = 0.6;
export const METAL_CLUSTER_FREQS = [310, 387, 466, 522, 681, 1070] as const;
export const METAL_CLUSTER_MIX = 0.42;
export const HAT_CLUSTER_BUFFER_SEC = OPEN_HAT_MAX_DECAY_SEC + 0.05;
export interface ClusterPartial { hz: number; gain: number; square?: boolean; }
const clusterBufferCache = new Map<string, AudioBuffer>();
export function inharmonicClusterBuffer(
  ctx: BaseAudioContext,
  partials: readonly ClusterPartial[],
  seconds: number
): AudioBuffer {
  const key = `${ctx.sampleRate}|${seconds}|${partials
    .map((p) => `${p.hz}x${p.gain}${p.square ? "s" : ""}`)
    .join(",")}`;
  const cached = clusterBufferCache.get(key);
  if (cached) return cached;
  const length = Math.max(1, Math.ceil(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const nyquist = ctx.sampleRate * 0.5;
  const twoPiOverSr = (2 * Math.PI) / ctx.sampleRate;
  // Accumulate each harmonic across the buffer using 2nd-order Chebyshev recurrence (zero Math.sin in inner loop)
  for (let pi = 0; pi < partials.length; pi++) {
    const partial = partials[pi]!;
    const maxN = partial.square ? 9 : 1;
    for (let n = 1; n <= maxN; n += 2) {
      const freq = partial.hz * n;
      if (partial.square && freq >= nyquist) break;
      const amp = partial.gain / n;
      const w = twoPiOverSr * freq;
      const k = 2 * Math.cos(w);
      let s0 = 0;
      let s1 = Math.sin(w) * amp;
      if (length > 1) data[1] += s1;
      for (let i = 2; i < length; i++) {
        const s2 = k * s1 - s0;
        data[i] += s2;
        s0 = s1;
        s1 = s2;
      }
    }
  }
  clusterBufferCache.set(key, buffer);
  return buffer;
}
function scheduleCluster(
  ctx: BaseAudioContext,
  dest: AudioNode,
  partials: readonly ClusterPartial[],
  seconds: number,
  time: number,
  stopAfter: number,
  playbackRate = 1
): AudioBufferSourceNode {
  const source = ctx.createBufferSource();
  source.buffer = inharmonicClusterBuffer(ctx, partials, seconds);
  if (playbackRate !== 1) source.playbackRate.value = playbackRate;
  source.connect(dest);
  source.start(time);
  source.stop(time + stopAfter);
  return source;
}
export function synthesizeHiHat(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  vel: number,
  pitchOffset: number,
  kit: DrumKitType,
  stepVal = 1,
  stepDur = 0.125,
  gateVal = 0.8,
  noiseBuffer: AudioBuffer | null,
  noisePosition = 0
): DrumVoiceCleanup {
  vel = safeVelocity(vel);
  const sources: AudioScheduledSourceNode[] = [];
  const gains: GainNode[] = [];
  const isOpen = stepVal === 2;
  const isRatchet = stepVal === 3;
  const hit = hitVariation(noisePosition);
  const baseDecay = isOpen
    ? OPEN_HAT_MAX_DECAY_SEC
    : isRatchet
      ? Math.min(stepDur * 0.45, 0.06)
      : 0.065;
  const timbre = velocityTimbre(vel);
  const decayTime =
    Math.max(isOpen ? 0.25 : 0.02, baseDecay * gateVal) * timbre.decayScale * hit.decayScale;
  const effectiveKit = drumKitForVoice(kit);
  if (effectiveKit === "808") {
    const inharmonicFreqs = [245, 306, 368, 412, 538, 845];
    const pitchMult = Math.pow(2, (pitchOffset > 24 ? pitchOffset - 48 : pitchOffset) / 12);
    const clusterGain = ctx.createGain();
    const highpass = ctx.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = safeFreq(7500 * timbre.brightness);
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = "bandpass";
    bandpass.frequency.value = safeFreq(9800 * timbre.brightness);
    bandpass.Q.value = 1.6;
    const envGain = ctx.createGain();
    const hatVol = vel * (isOpen ? 0.75 : 0.6) * hit.levelScale;
    envGain.gain.setValueAtTime(hatVol, time);
    envGain.gain.exponentialRampToValueAtTime(0.0001, time + decayTime);
    sources.push(
      scheduleCluster(
        ctx,
        clusterGain,
        inharmonicFreqs.map((hz) => ({ hz, gain: 1, square: true })),
        HAT_CLUSTER_BUFFER_SEC,
        time,
        decayTime + 0.02,
        pitchMult
      )
    );
    clusterGain.gain.value = 1 / inharmonicFreqs.length;
    clusterGain.connect(highpass);
    highpass.connect(bandpass);
    bandpass.connect(envGain);
    envGain.connect(dest);
    gains.push(envGain);
    return { sources, gains, stopTime: time + decayTime + 0.02, envelope: { startTime: time, peak: hatVol, decayEndTime: time + decayTime, floor: 0.0001 } };
  } else {
    if (!noiseBuffer) return { sources, gains, stopTime: time + 0.05 };
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const hpFilter = ctx.createBiquadFilter();
    hpFilter.type = "highpass";
    hpFilter.frequency.value = safeFreq((effectiveKit === "909" ? 8200 : 7000) * timbre.brightness);
    const peakFilter = ctx.createBiquadFilter();
    peakFilter.type = "peaking";
    peakFilter.frequency.value = safeFreq(11500 * timbre.brightness);
    peakFilter.Q.value = 2.0;
    peakFilter.gain.value = 5.0;
    const gain = ctx.createGain();
    const hatVol = vel * (isOpen ? 0.8 : 0.65) * hit.levelScale;
    gain.gain.setValueAtTime(hatVol, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + decayTime);
    noise.connect(hpFilter);
    hpFilter.connect(peakFilter);
    peakFilter.connect(gain);
    gain.connect(dest);
    noise.start(time, noiseStartOffset(ctx, noiseBuffer, noisePosition));
    noise.stop(time + decayTime + 0.02);
    sources.push(noise);
    gains.push(gain);
    const metalLevel = METAL_CLUSTER_MIX * (isOpen ? 1 : 0.85) * timbre.brightness;
    if (metalLevel > 0.001) {
      const clusterGain = ctx.createGain();
      clusterGain.gain.value = (1 / METAL_CLUSTER_FREQS.length) * metalLevel;
      const clusterHp = ctx.createBiquadFilter();
      clusterHp.type = "highpass";
      clusterHp.frequency.value = safeFreq((effectiveKit === "909" ? 8600 : 7400) * timbre.brightness);
      const clusterEnv = ctx.createGain();
      clusterEnv.gain.setValueAtTime(1, time);
      clusterEnv.gain.exponentialRampToValueAtTime(0.0001, time + decayTime * 0.8);
      const clusterPitch = Math.pow(2, (pitchOffset > 24 ? pitchOffset - 48 : pitchOffset) / 12);
      sources.push(
        scheduleCluster(
          ctx,
          clusterGain,
          METAL_CLUSTER_FREQS.map((hz) => ({ hz, gain: 1, square: true })),
          HAT_CLUSTER_BUFFER_SEC,
          time,
          decayTime + 0.02,
          clusterPitch
        )
      );
      clusterGain.connect(clusterHp);
      clusterHp.connect(clusterEnv);
      clusterEnv.connect(dest);
      gains.push(clusterEnv);
    }
    return { sources, gains, stopTime: time + decayTime + 0.02, envelope: { startTime: time, peak: hatVol, decayEndTime: time + decayTime, floor: 0.0001 } };
  }
}
function percussionPitchMultiplier(pitchOffset: number): number {
  const basePitch = pitchOffset > 24 ? pitchOffset - 48 : pitchOffset;
  return Math.pow(2, basePitch / 12);
}
function synthesizeCowbellModel(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  vel: number,
  mult: number,
  timbre: VelocityTimbre
): DrumVoiceCleanup {
  const sources: AudioScheduledSourceNode[] = [];
  const gains: GainNode[] = [];
  const osc1 = ctx.createOscillator();
  const osc2 = ctx.createOscillator();
  const gain = ctx.createGain();
  osc1.type = "square";
  osc2.type = "square";
  osc1.frequency.setValueAtTime(540 * mult, time);
  osc2.frequency.setValueAtTime(800 * mult, time);
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = safeFreq(850 * mult * timbre.brightness);
  filter.Q.value = 5.0;
  const decay = 0.22 * timbre.decayScale;
  gain.gain.setValueAtTime(vel * 0.8, time);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + decay);
  osc1.connect(filter);
  osc2.connect(filter);
  filter.connect(gain);
  gain.connect(dest);
  osc1.start(time);
  osc2.start(time);
  osc1.stop(time + decay + 0.03);
  osc2.stop(time + decay + 0.03);
  sources.push(osc1, osc2);
  gains.push(gain);
  return { sources, gains, stopTime: time + decay + 0.03 };
}
function synthesizeClapModel(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  vel: number,
  timbre: VelocityTimbre,
  noiseBuffer: AudioBuffer | null,
  noisePosition: number
): DrumVoiceCleanup {
  const sources: AudioScheduledSourceNode[] = [];
  const gains: GainNode[] = [];
  if (!noiseBuffer) return { sources, gains, stopTime: time + 0.05 };
  const burstDecay = 0.012 * timbre.decayScale;
  const burstDelays = [0, 0.011, 0.022];
  burstDelays.forEach((delay, burstIndex) => {
    const click = ctx.createBufferSource();
    click.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = safeFreq(1100 * timbre.brightness);
    bp.Q.value = 2.0;
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(vel * 0.7 * timbre.transientScale, time + delay);
    clickGain.gain.exponentialRampToValueAtTime(0.0001, time + delay + burstDecay);
    click.connect(bp);
    bp.connect(clickGain);
    clickGain.connect(dest);
    click.start(time + delay, noiseStartOffset(ctx, noiseBuffer, noisePosition, burstIndex, 4));
    click.stop(time + delay + Math.max(0.015, burstDecay + 0.003));
    sources.push(click);
    gains.push(clickGain);
  });
  const mainNoise = ctx.createBufferSource();
  mainNoise.buffer = noiseBuffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = safeFreq(1200 * timbre.brightness);
  filter.Q.value = 1.5;
  const mainGain = ctx.createGain();
  const bodyEnd = time + 0.035 + 0.285 * timbre.decayScale;
  mainGain.gain.setValueAtTime(0.001, time + 0.03);
  mainGain.gain.linearRampToValueAtTime(vel * 0.9, time + 0.035);
  mainGain.gain.exponentialRampToValueAtTime(0.0001, bodyEnd);
  mainNoise.connect(filter);
  filter.connect(mainGain);
  mainGain.connect(dest);
  mainNoise.start(time + 0.03, noiseStartOffset(ctx, noiseBuffer, noisePosition, 3, 4));
  mainNoise.stop(bodyEnd + 0.03);
  sources.push(mainNoise);
  gains.push(mainGain);
  return { sources, gains, stopTime: bodyEnd + 0.03 };
}
function synthesizeMembraneModel(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  vel: number,
  mult: number,
  timbre: VelocityTimbre,
  spec: PercussionModelSpec,
  noiseBuffer: AudioBuffer | null,
  noisePosition: number
): DrumVoiceCleanup {
  const sources: AudioScheduledSourceNode[] = [];
  const gains: GainNode[] = [];
  const f0 = spec.baseHz * mult;
  const decay = spec.decay * timbre.decayScale;
  const bus = ctx.createGain();
  bus.connect(dest);
  const ratios = spec.partials >= 3 ? [1, spec.ratio, 2.13] : [1, spec.ratio];
  const pair = ratios.length >= 3 ? ctx.createGain() : null;
  if (pair) {
    pair.gain.value = 1;
    pair.connect(bus);
  }
  ratios.forEach((ratio, i) => {
    const partialDecay = decay * (i === 0 ? 1 : 0.65);
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(safeFreq(f0 * ratio), time);
    osc.frequency.exponentialRampToValueAtTime(safeFreq(f0 * ratio * 0.93), time + 0.03);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel * (i === 0 ? 0.9 : 0.4), time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + partialDecay);
    osc.connect(g);
    g.connect(pair && i < 2 ? pair : bus);
    osc.start(time);
    osc.stop(time + partialDecay + 0.02);
    sources.push(osc);
    gains.push(g);
  });
  if (noiseBuffer) {
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = safeFreq(spec.centreHz * mult * timbre.brightness);
    bp.Q.value = spec.q;
    const ng = ctx.createGain();
    const contact = Math.max(0.008, Math.min(0.035, decay * 0.25));
    ng.gain.setValueAtTime(vel * 0.55 * timbre.transientScale, time);
    ng.gain.exponentialRampToValueAtTime(0.0001, time + contact);
    noise.connect(bp);
    bp.connect(ng);
    ng.connect(dest);
    noise.start(time, noiseStartOffset(ctx, noiseBuffer, noisePosition));
    noise.stop(time + contact + 0.005);
    sources.push(noise);
    gains.push(ng);
  }
  return { sources, gains, stopTime: time + decay + 0.02 };
}
function synthesizeMetalModel(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  vel: number,
  mult: number,
  timbre: VelocityTimbre,
  spec: PercussionModelSpec
): DrumVoiceCleanup {
  const sources: AudioScheduledSourceNode[] = [];
  const gains: GainNode[] = [];
  const decay = spec.decay * timbre.decayScale;
  const bus = ctx.createGain();
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = safeFreq(spec.centreHz * mult * timbre.brightness);
  bp.Q.value = spec.q;
  const env = ctx.createGain();
  if (spec.attack > 0) {
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(vel * 0.8, time + spec.attack);
  } else {
    env.gain.setValueAtTime(vel * 0.8, time);
  }
  env.gain.exponentialRampToValueAtTime(0.0001, time + decay);
  const ratios = spec.partials >= 3 ? [1, spec.ratio, spec.ratio * 2.02] : [1, spec.ratio];
  const clusterGain = ctx.createGain();
  sources.push(
    scheduleCluster(
      ctx,
      clusterGain,
      ratios.map((ratio, i) => ({ hz: spec.baseHz * ratio, gain: i === 0 ? 1 : 0.45, square: i === 0 })),
      Math.min(1.2, Math.max(0.25, decay + 0.05)),
      time,
      decay + 0.02,
      mult
    )
  );
  bus.gain.value = 1 / ratios.length;
  bus.connect(bp);
  bp.connect(env);
  env.connect(dest);
  clusterGain.connect(bus);
  gains.push(env);
  return { sources, gains, stopTime: time + decay + 0.02 };
}
function synthesizeWoodModel(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  vel: number,
  mult: number,
  timbre: VelocityTimbre,
  spec: PercussionModelSpec,
  noiseBuffer: AudioBuffer | null,
  noisePosition: number
): DrumVoiceCleanup {
  const sources: AudioScheduledSourceNode[] = [];
  const gains: GainNode[] = [];
  const decay = spec.decay * timbre.decayScale;
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = safeFreq(spec.centreHz * mult * timbre.brightness);
  band.Q.value = spec.q;
  const env = ctx.createGain();
  env.gain.setValueAtTime(vel * 0.9, time);
  env.gain.exponentialRampToValueAtTime(0.0001, time + decay);
  band.connect(env);
  env.connect(dest);
  if (noiseBuffer) {
    const exciterDecay = 0.006 * timbre.decayScale;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(1, time);
    ng.gain.exponentialRampToValueAtTime(0.0001, time + exciterDecay);
    noise.connect(ng);
    ng.connect(band);
    noise.start(time, noiseStartOffset(ctx, noiseBuffer, noisePosition));
    noise.stop(time + exciterDecay + 0.004);
    sources.push(noise);
    gains.push(ng);
  }
  const ratios = spec.partials >= 2 ? [1, spec.ratio] : [1];
  ratios.forEach((ratio, i) => {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(safeFreq(spec.baseHz * mult * ratio), time);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel * (i === 0 ? 0.5 : 0.3) * timbre.transientScale, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + decay * 0.8);
    osc.connect(g);
    g.connect(dest);
    osc.start(time);
    osc.stop(time + decay * 0.8 + 0.01);
    sources.push(osc);
    gains.push(g);
  });
  return { sources, gains, stopTime: time + decay + 0.02 };
}
function synthesizeShakerModel(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  vel: number,
  mult: number,
  timbre: VelocityTimbre,
  spec: PercussionModelSpec,
  noiseBuffer: AudioBuffer | null,
  noisePosition: number
): DrumVoiceCleanup {
  const sources: AudioScheduledSourceNode[] = [];
  const gains: GainNode[] = [];
  if (!noiseBuffer) return { sources, gains, stopTime: time + 0.05 };
  const decay = spec.decay * timbre.decayScale;
  const attack = spec.attack;
  const peak = vel * (spec.metalLayer ? 0.7 : 0.95);
  const tail = attack + decay;
  const noise = ctx.createBufferSource();
  noise.buffer = noiseBuffer;
  const tilt = ctx.createBiquadFilter();
  tilt.type = "highpass";
  tilt.frequency.value = safeFreq(spec.centreHz * 0.55 * mult);
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = safeFreq(spec.centreHz * mult * timbre.brightness);
  band.Q.value = spec.q;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, time);
  env.gain.linearRampToValueAtTime(peak, time + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, time + tail);
  noise.connect(tilt);
  tilt.connect(band);
  band.connect(env);
  env.connect(dest);
  noise.start(time, noiseStartOffset(ctx, noiseBuffer, noisePosition));
  noise.stop(time + tail + 0.01);
  sources.push(noise);
  gains.push(env);
  if (spec.metalLayer) {
    const jingle = ctx.createGain();
    const jingleEnd = time + attack + decay * 1.2;
    jingle.gain.setValueAtTime(0.0001, time);
    jingle.gain.linearRampToValueAtTime(vel * 0.25 * timbre.transientScale, time + attack);
    jingle.gain.exponentialRampToValueAtTime(0.0001, jingleEnd);
    sources.push(
      scheduleCluster(
        ctx,
        jingle,
        [1, 1.71, 2.43].map((ratio, i) => ({ hz: spec.centreHz * 0.9 * ratio, gain: 0.4, square: i === 0 })),
        Math.min(1.2, Math.max(0.25, jingleEnd - time + 0.02)),
        time,
        jingleEnd + 0.01 - time,
        mult
      )
    );
    jingle.connect(dest);
    return { sources, gains, stopTime: jingleEnd + 0.01 };
  }
  return { sources, gains, stopTime: time + tail + 0.01 };
}
function synthesizeRimShakerModel(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  vel: number,
  mult: number,
  timbre: VelocityTimbre,
  spec: PercussionModelSpec,
  noiseBuffer: AudioBuffer | null,
  noisePosition: number
): DrumVoiceCleanup {
  const sources: AudioScheduledSourceNode[] = [];
  const gains: GainNode[] = [];
  const shakerDecay = spec.decay * timbre.decayScale;
  const rimDecay = 0.025 * timbre.decayScale;
  const rimBand = ctx.createBiquadFilter();
  rimBand.type = "bandpass";
  rimBand.frequency.value = safeFreq(spec.baseHz * mult * timbre.brightness);
  rimBand.Q.value = 9;
  const rimGain = ctx.createGain();
  rimGain.gain.setValueAtTime(vel * 0.6 * timbre.transientScale, time);
  rimGain.gain.exponentialRampToValueAtTime(0.0001, time + rimDecay);
  rimBand.connect(rimGain);
  rimGain.connect(dest);
  if (noiseBuffer) {
    const rimNoise = ctx.createBufferSource();
    rimNoise.buffer = noiseBuffer;
    const rimExciter = ctx.createGain();
    rimExciter.gain.setValueAtTime(1, time);
    rimExciter.gain.exponentialRampToValueAtTime(0.0001, time + rimDecay);
    rimNoise.connect(rimExciter);
    rimExciter.connect(rimBand);
    rimNoise.start(time, noiseStartOffset(ctx, noiseBuffer, noisePosition));
    rimNoise.stop(time + rimDecay + 0.004);
    sources.push(rimNoise);
    gains.push(rimExciter);
    const shakerNoise = ctx.createBufferSource();
    shakerNoise.buffer = noiseBuffer;
    const tilt = ctx.createBiquadFilter();
    tilt.type = "highpass";
    tilt.frequency.value = safeFreq(spec.centreHz * 0.55 * mult);
    const band = ctx.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = safeFreq(spec.centreHz * mult * timbre.brightness);
    band.Q.value = spec.q;
    const shakerEnv = ctx.createGain();
    shakerEnv.gain.setValueAtTime(0.0001, time);
    shakerEnv.gain.linearRampToValueAtTime(vel * 0.55, time + spec.attack);
    shakerEnv.gain.exponentialRampToValueAtTime(0.0001, time + spec.attack + shakerDecay);
    shakerNoise.connect(tilt);
    tilt.connect(band);
    band.connect(shakerEnv);
    shakerEnv.connect(dest);
    shakerNoise.start(time, noiseStartOffset(ctx, noiseBuffer, noisePosition));
    shakerNoise.stop(time + spec.attack + shakerDecay + 0.01);
    sources.push(shakerNoise);
    gains.push(shakerEnv);
  }
  return { sources, gains, stopTime: time + Math.max(rimDecay, spec.attack + shakerDecay) + 0.01 };
}
export function synthesizePercussion(
  ctx: BaseAudioContext,
  dest: AudioNode,
  time: number,
  vel: number,
  pitchOffset: number,
  kit: DrumKitType,
  noiseBuffer: AudioBuffer | null,
  noisePosition = 0,
  instrument?: string | null
): DrumVoiceCleanup {
  vel = safeVelocity(vel);
  const spec = PERCUSSION_MODELS[resolvePercussionModel(kit, instrument)];
  const rawTimbre = velocityTimbre(vel);
  const hit = hitVariation(noisePosition);
  const timbre = { ...rawTimbre, decayScale: rawTimbre.decayScale * hit.decayScale, transientScale: rawTimbre.transientScale * hit.levelScale };
  const mult = percussionPitchMultiplier(pitchOffset) * hit.pitchRatio;
  switch (spec.family) {
    case "cowbell":
      return synthesizeCowbellModel(ctx, dest, time, vel, mult, timbre);
    case "clap":
      return synthesizeClapModel(ctx, dest, time, vel, timbre, noiseBuffer, noisePosition);
    case "composite":
      return synthesizeRimShakerModel(ctx, dest, time, vel, mult, timbre, spec, noiseBuffer, noisePosition);
    case "membrane":
      return synthesizeMembraneModel(ctx, dest, time, vel, mult, timbre, spec, noiseBuffer, noisePosition);
    case "metal":
      return synthesizeMetalModel(ctx, dest, time, vel, mult, timbre, spec);
    case "wood":
      return synthesizeWoodModel(ctx, dest, time, vel, mult, timbre, spec, noiseBuffer, noisePosition);
    case "shaker":
    default:
      return synthesizeShakerModel(ctx, dest, time, vel, mult, timbre, spec, noiseBuffer, noisePosition);
  }
}
