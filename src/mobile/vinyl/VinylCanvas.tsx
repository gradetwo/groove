import React, { useEffect, useRef } from "react";
import {
  beatSeconds,
  createEnergy,
  dampBpm,
  decayEnergy,
  discRotation,
  fireStep,
  glowTarget,
  labelArtIndex,
  LAYER_KEYS,
  LAYER_RADII,
  loopProgress,
  LAYER_COLORS,
  mixGlow,
  NEEDLE_ANGLE,
  rgbaString,
  stepScrubReturn,
  stepTonearm,
  TONEARM_NEEDLE_RADIUS,
  TONEARM_PLAY_POSITION,
  TONEARM_REST_POSITION,
  TONEARM_TRAVEL,
  tonearmDrawAngle,
  tonearmHeadHop,
  tonearmWorkingAngle,
  tonearmLift,
  tonearmTheta,
  vinylGeometry,
  vinylIsIdle,
  type TonearmState,
  type VinylEnergy,
  type VinylGeometry,
} from "./vinylMath";
import { bakeDisc, bakeGlow, bakeLabel, bakeSheen, bakeVinyl, LABEL_ART, labelCacheKey, tintKey, type BakedSprite, type GlowStop, type LabelSpec, type Rgb } from "./vinylTexture";
export interface VinylClock { step: number; fraction: number; }
export interface VinylCanvasProps {
  playing: boolean;
  readClock: () => VinylClock | null;
  lanes: readonly (readonly boolean[])[];
  accent: string;
  title: string;
  subtitle: string;
  artSeed: string;
  bpm: number;
  footer: string;
  bpmOutRef?: React.RefObject<HTMLElement | null>;
  progressRef?: React.RefObject<HTMLElement | null>;
  totalSteps?: number;
  onScrub?: (bpmDelta: number) => void;
  onScrubEnd?: (flickBpmDelta: number) => void;
  onScrubSound?: (velocity: number) => void;
  onScrubSoundEnd?: () => void;
  onBpmTick?: (bpm: number) => void;
  lite?: boolean;
  labelArt?: { image: CanvasImageSource; key: string } | null;
}
const DPR_CAP = 1.5;
const TAP_SLOP_PX = 6;
const BREATH_STEP = 0.05;
const KICK_STEP = 0.01;
const SLAVE_MIN_INTERVAL_MS = 80;
const FRAME_MIN_MS = 33;
const FRAME_SLOW_GAP_MS = 24;
const FRAME_FAST_MS = 6;
const FRAME_FAST_RUNS = 24;
const DOT_RADIUS = 3.1;
const PIP_RADIUS = 1.2;
const PIP_ALPHA = 0.07;
const NEEDLE_DOT_RADIUS = 2.1;
const HALO_RADIUS = DOT_RADIUS + 10;
const NEEDLE_GLOW_RADIUS = 11;
const BLOOM_STOPS: readonly GlowStop[] = [{ at: 0, alpha: 1.5 }, { at: 0.645, alpha: 1 }, { at: 1, alpha: 0 }];
const BLOOM_STOPS_CLAMPED: readonly GlowStop[] = [{ at: 0, alpha: 0.2 / 0.16 }, { at: 0.645, alpha: 1 }, { at: 1, alpha: 0 }];
const BLOOM_CLAMP_ALPHA = 0.2 / 1.5;
const NEEDLE_STOPS: readonly GlowStop[] = [{ at: 0, alpha: 1 }, { at: 0.18, alpha: 0.72 }, { at: 0.5, alpha: 0.22 }, { at: 1, alpha: 0 }];
interface TintedSprite { key: string; sprite: BakedSprite | null; }
function withAlpha(hex: string, alpha: number): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return `rgba(94,234,212,${alpha})`;
  const value = parseInt(match[1], 16);
  return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}
function peak(values: readonly number[]): number {
  let max = 0;
  for (const value of values) if (value > max) max = value;
  return max;
}
export function VinylCanvas({
    playing,
    readClock,
    lanes,
    accent,
    title,
    subtitle,
    artSeed,
    bpm,
    footer,
    bpmOutRef,
    progressRef,
    totalSteps = 16,
  onScrub,
  onScrubEnd,
  onScrubSound,
  onScrubSoundEnd,
  onBpmTick,
  lite = false,
  labelArt = null,
}: VinylCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const liveRef = useRef({ playing, readClock, lanes, accent, title, subtitle, artSeed, bpm, footer, totalSteps, onBpmTick, labelArt });
  liveRef.current = { playing, readClock, lanes, accent, title, subtitle, artSeed, bpm, footer, totalSteps, onBpmTick, labelArt };
  const dragRef = useRef<{ lastX: number; lastT: number; velocity: number; travel: number; tapped: boolean } | null>(null);
  const scrubRef = useRef({ offset: 0, velocity: 0 });
  const energyRef = useRef<VinylEnergy>(createEnergy());
  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    let frame = 0;
    let minFrameMs = 0;
    let fastRuns = 0;
    let lastPaintedAt = 0;
    let arm: TonearmState = { position: TONEARM_REST_POSITION, velocity: 0 };
    let lastFrame = performance.now();
    let lastDrawnStep = -1;
    let baseRotation = NEEDLE_ANGLE + Math.PI / 2;
    let armWasOn = false;
    let needleFlash = 0;
    let ripple = 0;
    let glow = { r: 232, g: 186, b: 120 };
    let displayedBpm = liveRef.current.bpm;
    let displayedFor = liveRef.current.artSeed;
    let dpr = 1;
    let host: HTMLElement | null = null;
    let disc: BakedSprite | null = null;
    let label: { key: string; sprite: BakedSprite | null } | null = null;
    let dots: { key: string; on: Record<string, BakedSprite | null>; off: BakedSprite | null } | null = null;
    let halo: { key: string; sprites: Record<string, BakedSprite | null> } | null = null;
    let core: BakedSprite | null = null;
    let sheen: BakedSprite | null = null;
    let bloom: TintedSprite | null = null;
    let wash: TintedSprite | null = null;
    let needle: TintedSprite | null = null;
    let accentHex = accent;
    let displayFont = '"Space Grotesk", "PingFang SC", sans-serif';
    let monoFont = '"JetBrains Mono", monospace';
    let clockStep = -1;
    let paintedIdle = false;
    let dirty = true;
    let lastPropKey = "";
    const slaves = { kick: "", breath: "", bpmBeat: "" };
    let lastSlaveAt = -1e9;
    const resize = () => {
      host = canvas.closest(".mobile-root") as HTMLElement | null;
      const styles = host ? window.getComputedStyle(host) : null;
      const resolved = styles?.getPropertyValue("--m-gold").trim() ?? "";
      accentHex = resolved || accent;
      displayFont = styles?.getPropertyValue("--m-font-display").trim() || displayFont;
      monoFont = styles?.getPropertyValue("--m-font-mono").trim() || monoFont;
      dpr = Math.min(DPR_CAP, window.devicePixelRatio || 1);
      const width = wrap.clientWidth || 300;
      const height = Math.round(width * (352 / 300));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      disc = null;
      label = null;
      dots = null;
      halo = null;
      core = null;
      sheen = null;
      bloom = null;
      wash = null;
      needle = null;
      dirty = true;
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(wrap);
    const skinObserver =
      typeof MutationObserver === "undefined"
        ? null
        : new MutationObserver(() => resize());
    skinObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ["data-skin"] });
    const touchFloorMs =
      typeof window !== "undefined" &&
      ((window.matchMedia?.("(pointer: coarse)").matches ?? false) || (navigator.maxTouchPoints ?? 0) > 0)
        ? 25
        : 16;
    const onVisibility = () => {
      if (document.hidden) {
        if (frame) {
          cancelAnimationFrame(frame);
          frame = 0;
        }
      } else {
        dirty = true;
        if (!frame) {
          lastFrame = performance.now();
          frame = requestAnimationFrame(draw);
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    const spriteFor = (geometry: VinylGeometry) => {
      if (!disc || disc.size !== Math.ceil(geometry.maxR * 2 + 4)) disc = bakeVinyl(geometry.maxR);
      return disc;
    };
    const labelFor = (): BakedSprite | null => {
      const spec: LabelSpec = {
        title: liveRef.current.title.toUpperCase(),
        subtitle: liveRef.current.subtitle,
        footer: liveRef.current.footer,
        lanes: liveRef.current.lanes,
        art: LABEL_ART[labelArtIndex(liveRef.current.artSeed, LABEL_ART.length)],
        accent: accentHex,
        displayFont,
        monoFont,
        cover: liveRef.current.labelArt ?? null,
      };
      const key = labelCacheKey(spec);
      if (!label || label.key !== key) label = { key, sprite: bakeLabel(spec) };
      return label.sprite;
    };
    const dotsFor = () => {
      let key = "";
      for (const lane of liveRef.current.lanes) {
        for (const on of lane) key += on ? "1" : "0";
        key += "|";
      }
      if (!dots || dots.key !== key) {
        const on: Record<string, BakedSprite | null> = {};
        for (const laneKey of LAYER_KEYS) on[laneKey] = bakeDisc(DOT_RADIUS, LAYER_COLORS[laneKey]);
        dots = { key, on, off: bakeDisc(PIP_RADIUS, { r: 237, g: 230, b: 214 }, 3) };
      }
      return dots;
    };
    const halosFor = (geometry: VinylGeometry) => {
      const key = String(Math.ceil(geometry.maxR));
      if (!halo || halo.key !== key) {
        const sprites: Record<string, BakedSprite | null> = {};
        for (const laneKey of LAYER_KEYS) {
          sprites[laneKey] = bakeGlow({ radius: HALO_RADIUS, colour: LAYER_COLORS[laneKey], stops: [{ at: 0, alpha: 1 }, { at: 1, alpha: 0 }] });
        }
        halo = { key, sprites };
      }
      return halo;
    };
    const sheenFor = (geometry: VinylGeometry) => {
      if (!sheen) sheen = bakeSheen(geometry.maxR);
      return sheen;
    };
    const coreFor = () => {
      if (!core) core = bakeDisc(1, { r: 255, g: 255, b: 255 }, 8);
      return core;
    };
    const tint = (cache: TintedSprite | null, colour: Rgb, bake: () => BakedSprite | null): TintedSprite => {
      const key = tintKey(colour);
      if (cache && cache.key === key) return cache;
      return { key, sprite: bake() };
    };
    const bloomFor = (geometry: VinylGeometry, colour: Rgb, alpha: number) => {
      bloom = tint(bloom, colour, () =>
        bakeGlow({ radius: geometry.maxR * 1.55, inner: { radius: geometry.maxR * 0.22 }, colour, stops: alpha > BLOOM_CLAMP_ALPHA ? BLOOM_STOPS_CLAMPED : BLOOM_STOPS, downscale: 4 })
      );
      return bloom.sprite;
    };
    const washFor = (geometry: VinylGeometry, colour: Rgb) => {
      wash = tint(wash, colour, () =>
        bakeGlow({
          radius: geometry.labelR,
          inner: { y: -geometry.labelR * 0.2, radius: geometry.labelR * 0.1 },
          colour,
          stops: [{ at: 0, alpha: 1 }, { at: 1, alpha: 0.5 }],
          clipRadius: geometry.labelR,
        })
      );
      return wash.sprite;
    };
    const needleFor = (colour: Rgb) => {
      needle = tint(needle, colour, () =>
        bakeGlow({ radius: NEEDLE_GLOW_RADIUS, colour, stops: NEEDLE_STOPS, superSample: 2 })
      );
      return needle.sprite;
    };
    const drawTonearm = (geometry: VinylGeometry, theta: number, hop: number, energy: VinylEnergy) => {
      if (!ctx) return;
      const travel = Math.min(1, Math.max(0, arm.position));
      const lift = tonearmLift(arm.position);
      const onRecord = travel > 0.96;
      const workingAngle = tonearmWorkingAngle(geometry);
      const tipX = geometry.cx + Math.cos(NEEDLE_ANGLE) * geometry.maxR * TONEARM_NEEDLE_RADIUS;
      const tipY = geometry.cy + Math.sin(NEEDLE_ANGLE) * geometry.maxR * TONEARM_NEEDLE_RADIUS;
      const barLength = Math.hypot(tipX - geometry.pivotX, tipY - geometry.pivotY);
      const resting = workingAngle - TONEARM_TRAVEL;
      const drawnAngle = tonearmDrawAngle(workingAngle, theta);
      ctx.save();
      ctx.translate(geometry.pivotX, geometry.pivotY);
      ctx.rotate(resting);
      ctx.fillStyle = "#17130E";
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(barLength - 19, 4.5, 21, 8, 3.5) : ctx.rect(barLength - 19, 4.5, 21, 8);
      ctx.fill();
      ctx.strokeStyle = "rgba(237,230,214,0.2)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.translate(geometry.pivotX + 3 + lift * 4, geometry.pivotY + 6 + lift * 7);
      ctx.rotate(drawnAngle);
      ctx.strokeStyle = "rgba(0,0,0,0.33)";
      ctx.lineWidth = 5.2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-15, 0);
      ctx.bezierCurveTo(barLength * 0.3, 2, barLength * 0.65, 10, barLength, 0);
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.translate(geometry.pivotX, geometry.pivotY - lift * 6 - hop);
      ctx.rotate(drawnAngle);
      ctx.strokeStyle = "#B7B0A0";
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.lineTo(-2, 0);
      ctx.stroke();
      ctx.fillStyle = "#8F887A";
      ctx.beginPath();
      ctx.arc(-16, 0, 4.4, 0, Math.PI * 2);
      ctx.fill();
      const tube = () => {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(barLength * 0.3, 2, barLength * 0.65, 10, barLength, 0);
      };
      ctx.lineCap = "round";
      for (const [colour, width] of [["#7E786B", 5.2], ["#EFE9DA", 3.2], ["rgba(255,255,255,0.45)", 1]] as const) {
        ctx.strokeStyle = colour;
        ctx.lineWidth = width;
        tube();
        ctx.stroke();
      }
      const headAngle = Math.atan2(-10, barLength * 0.35) * 0.9;
      ctx.save();
      ctx.translate(barLength, 0);
      ctx.rotate(headAngle);
      ctx.fillStyle = "#E7E0CF";
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(-19, -5.5, 15, 11, 3) : ctx.rect(-19, -5.5, 15, 11);
      ctx.fill();
      ctx.fillStyle = "#2B2620";
      ctx.beginPath();
      ctx.roundRect ? ctx.roundRect(-7.5, -4, 5, 8, 2) : ctx.rect(-7.5, -4, 5, 8);
      ctx.fill();
      ctx.strokeStyle = "#CFC8B6";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.lineTo(-1, 0);
      ctx.stroke();
      const intensity = Math.max(energy.kick, needleFlash, energy.headKick * 0.5);
      const glowSprite = onRecord && intensity > 0.03 ? needleFor(glow) : null;
      if (glowSprite) {
        const glowRadius = (NEEDLE_DOT_RADIUS + 9 * intensity) * 1.6;
        ctx.globalAlpha = 0.8;
        ctx.drawImage(glowSprite.canvas, -0.8 - glowRadius, -glowRadius, glowRadius * 2, glowRadius * 2);
        if (needleFlash > 0.03) {
          const flashRadius = (12 * needleFlash + 3) * 1.1;
          ctx.globalAlpha = 0.45 * needleFlash;
          ctx.drawImage(glowSprite.canvas, -0.8 - flashRadius, -flashRadius, flashRadius * 2, flashRadius * 2);
        }
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = onRecord ? withAlpha(accentHex, 0.6 + energy.kick * 0.4) : "rgba(190,184,170,0.45)";
      ctx.beginPath();
      ctx.arc(-0.8, 0, NEEDLE_DOT_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.restore();
      ctx.fillStyle = "#14110C";
      ctx.beginPath();
      ctx.arc(geometry.pivotX, geometry.pivotY, 11, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(237,230,214,0.35)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = "#EAE3D3";
      ctx.beginPath();
      ctx.arc(geometry.pivotX, geometry.pivotY, 3, 0, Math.PI * 2);
      ctx.fill();
    };
    const drawScene = (
      now: number,
      geometry: VinylGeometry,
      energy: VinylEnergy,
      breath: number,
      shine: number,
      dragVelocity: number
    ) => {
      if (!ctx) return;
      const state = liveRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, geometry.width, geometry.height);
      const total = Math.min(1, (energy.layers.kick + energy.layers.snare + energy.layers.hat + energy.layers.bass) / 1.8);
      const slow = 0.5 + 0.5 * Math.sin((now / 1000) * ((Math.PI * 2) / 9.5) + 1.7);
      let bloomAlpha = state.playing ? 0.05 + 0.045 * breath + 0.02 * slow + 0.07 * total : 0.03 + 0.02 * breath;
      bloomAlpha = Math.min(0.16, bloomAlpha);
      const bloomRadius = geometry.maxR * 1.55;
      const bloomSprite = bloomFor(geometry, glow, bloomAlpha);
      if (bloomSprite) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(geometry.cx, geometry.cy, bloomRadius, 0, Math.PI * 2);
        ctx.arc(geometry.cx, geometry.cy, geometry.maxR, 0, Math.PI * 2, true);
        ctx.clip("evenodd");
        ctx.globalAlpha = bloomAlpha;
        ctx.drawImage(bloomSprite.canvas, geometry.cx - bloomRadius, geometry.cy - bloomRadius, bloomRadius * 2, bloomRadius * 2);
        ctx.restore();
      }
      ctx.strokeStyle = rgbaString(glow, bloomAlpha * 0.8);
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.arc(geometry.cx, geometry.cy, geometry.maxR + 1, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = rgbaString(glow, bloomAlpha * 0.3);
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(geometry.cx, geometry.cy, geometry.maxR + 2.6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.save();
      ctx.translate(geometry.cx, geometry.cy);
      const scale = 1 + energy.kick * 0.018 + breath * 0.004;
      ctx.scale(scale, scale);
      const discSprite = spriteFor(geometry);
      if (discSprite) {
        ctx.drawImage(discSprite.canvas, -discSprite.size / 2, -discSprite.size / 2, discSprite.size, discSprite.size);
      }
      ctx.save();
      ctx.rotate(baseRotation + scrubRef.current.offset);
      if (shine > 0.03) {
        ctx.globalCompositeOperation = "lighter";
        for (const key of LAYER_KEYS) {
          ctx.strokeStyle = `rgba(${LAYER_COLORS[key].str},${(shine * 0.08).toFixed(3)})`;
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.arc(0, 0, LAYER_RADII[key] * geometry.maxR, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.globalCompositeOperation = "source-over";
      }
      const activeStep = clockStep;
      const dotSprites = dotsFor();
      const dotAlpha = state.playing ? 0.55 : 0.36;
      const halos = halosFor(geometry);
      const centre = coreFor();
      LAYER_KEYS.forEach((key, laneIndex) => {
        const lane = state.lanes[laneIndex] ?? [];
        const radius = LAYER_RADII[key] * geometry.maxR;
        const on = dotSprites.on[key];
        const off = dotSprites.off;
        if (off) {
          ctx.globalAlpha = PIP_ALPHA;
          for (let step = 0; step < 16; step += 1) {
            if (lane[step]) continue;
            const angle = -Math.PI / 2 - step * (Math.PI * 2) / 16;
            ctx.drawImage(off.canvas, Math.cos(angle) * radius - off.size / 2, Math.sin(angle) * radius - off.size / 2, off.size, off.size);
          }
        }
        if (on) {
          ctx.globalAlpha = dotAlpha;
          for (let step = 0; step < 16; step += 1) {
            if (!lane[step]) continue;
            const angle = -Math.PI / 2 - step * (Math.PI * 2) / 16;
            ctx.drawImage(on.canvas, Math.cos(angle) * radius - on.size / 2, Math.sin(angle) * radius - on.size / 2, on.size, on.size);
          }
        }
        ctx.globalAlpha = 1;
        for (let step = 0; step < 16; step += 1) {
          const impulse = Math.max(energy.steps[key][step] ?? 0, step === activeStep && lane[step] ? 0.45 : 0);
          if (impulse <= 0.02 || (!lane[step] && impulse <= 0.3)) continue;
          const angle = -Math.PI / 2 - step * (Math.PI * 2) / 16;
          const x = Math.cos(angle) * radius;
          const y = Math.sin(angle) * radius;
          const halo = halos.sprites[key];
          if (halo) {
            const haloRadius = DOT_RADIUS + impulse * 10;
            ctx.globalAlpha = 0.8 * impulse;
            ctx.drawImage(halo.canvas, x - haloRadius, y - haloRadius, haloRadius * 2, haloRadius * 2);
          }
          if (centre) {
            const coreRadius = 2.6 + impulse * 1.4;
            ctx.globalAlpha = 0.25 + 0.5 * impulse;
            ctx.drawImage(centre.canvas, x - coreRadius, y - coreRadius, coreRadius * 2, coreRadius * 2);
          }
          ctx.globalAlpha = 1;
        }
      });
      const labelSprite = labelFor();
      const labelR = geometry.labelR;
      if (labelSprite) {
        ctx.drawImage(labelSprite.canvas, -labelR, -labelR, labelR * 2, labelR * 2);
        const washAlpha = state.playing ? 0.05 + 0.06 * breath + energy.kick * 0.12 : 0.02;
        const washSprite = washFor(geometry, glow);
        if (washSprite) {
          ctx.globalAlpha = washAlpha;
          ctx.drawImage(washSprite.canvas, -labelR, -labelR, labelR * 2, labelR * 2);
          ctx.globalAlpha = 1;
        }
        ctx.strokeStyle = "rgba(237,230,214,0.1)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, labelR + 0.5, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      for (const ring of [{ strength: ripple, rgb: LAYER_COLORS.hat.str }, { strength: needleFlash * 0.5, rgb: LAYER_COLORS.kick.str }]) {
        if (ring.strength <= 0.03) continue;
        ctx.strokeStyle = `rgba(${ring.rgb},${(ring.strength * 0.3).toFixed(3)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(0, 0, geometry.maxR + (1 - ring.strength) * 16, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
      const sheenAlpha = 0.05 + breath * 0.02 + shine * 0.03;
      const sheenSprite = sheenFor(geometry);
      if (sheenSprite) {
        ctx.globalAlpha = sheenAlpha;
        ctx.drawImage(sheenSprite.canvas, geometry.cx - geometry.maxR, geometry.cy - geometry.maxR, sheenSprite.size, sheenSprite.size);
        ctx.globalAlpha = 1;
      }
      const theta = tonearmTheta(arm.position, { playing: state.playing, headKick: energy.headKick, kick: energy.kick, hat: energy.layers.hat, scrubVelocity: scrubRef.current.velocity, dragVelocity, timeMs: now });
      drawTonearm(geometry, theta, tonearmHeadHop(energy.headKick, arm.position), energy);
    };
    const draw = (now: number) => {
      if (typeof document !== "undefined" && document.hidden) {
        frame = 0;
        return;
      }
      frame = requestAnimationFrame(draw);
      const state = liveRef.current;
      const dtMs = Math.min(50, Math.max(0, now - lastFrame)) || 16.7;
      lastFrame = now;
      const dt = dtMs / 1000;
      const clock = state.playing ? state.readClock() : null;
      clockStep = clock ? clock.step % 16 : -1;
      if (clock) {
        baseRotation = discRotation(clock.step, clock.fraction);
        if (clock.step !== lastDrawnStep) {
          lastDrawnStep = clock.step;
          energyRef.current = fireStep(energyRef.current, state.lanes, clock.step % Math.max(1, state.totalSteps));
        }
      }
      energyRef.current = decayEnergy(energyRef.current, dtMs);
      const energy = energyRef.current;
      if (state.artSeed !== displayedFor) {
        displayedFor = state.artSeed;
        displayedBpm = state.bpm;
        if (bpmOutRef?.current) bpmOutRef.current.textContent = String(Math.round(state.bpm));
      }
      const damped = dampBpm(displayedBpm, state.bpm, dtMs);
      if (Math.round(damped) !== Math.round(displayedBpm)) {
        state.onBpmTick?.(Math.round(damped));
        if (bpmOutRef?.current) bpmOutRef.current.textContent = String(Math.round(damped));
      }
      const bpmDelta = Math.abs(damped - state.bpm);
      displayedBpm = damped;
      arm = stepTonearm(arm, state.playing ? TONEARM_PLAY_POSITION : TONEARM_REST_POSITION, dtMs);
      const armOn = arm.position > 0.97;
      if (armOn && !armWasOn) needleFlash = 1;
      armWasOn = armOn;
      needleFlash *= Math.exp(-dt * 7);
      ripple *= 0.9;
      if (ripple < 0.02) ripple = 0;
      if (!dragRef.current) {
        const spring = stepScrubReturn(scrubRef.current.offset, scrubRef.current.velocity, dtMs);
        scrubRef.current = spring;
        if (Math.abs(spring.offset) < 0.0015 && Math.abs(spring.velocity) < 0.03) {
          scrubRef.current = { offset: 0, velocity: 0 };
        }
      }
      const drag = dragRef.current;
      const dragVelocity = drag ? drag.velocity : 0;
      const glowBefore = glow;
      glow = mixGlow(glow, glowTarget(energy, { r: 232, g: 186, b: 120 }), dtMs);
      const glowDelta = Math.max(Math.abs(glowBefore.r - glow.r), Math.abs(glowBefore.g - glow.g), Math.abs(glowBefore.b - glow.b));
      const idle = vinylIsIdle({
        playing: state.playing,
        scrubbing:
          drag !== null || Math.abs(scrubRef.current.offset) > 1e-4 || Math.abs(scrubRef.current.velocity) > 0.02,
        armMoving:
          Math.abs(arm.velocity) > 0.004 ||
          Math.abs(arm.position - (state.playing ? TONEARM_PLAY_POSITION : TONEARM_REST_POSITION)) > 0.001,
        energy: Math.max(
          energy.kick,
          energy.headKick,
          energy.layers.kick,
          energy.layers.snare,
          energy.layers.hat,
          energy.layers.bass,
          peak(energy.steps.kick),
          peak(energy.steps.snare),
          peak(energy.steps.hat),
          peak(energy.steps.bass)
        ),
        needleFlash,
        ripple,
        glowDelta,
        bpmDelta,
      });
      const breath = idle ? 0.5 : 0.5 + 0.5 * Math.sin((now / 1000) * ((Math.PI * 2) / 3.4));
      if (host && now - lastSlaveAt >= SLAVE_MIN_INTERVAL_MS) {
        const kick = (Math.round(energy.kick / KICK_STEP) * KICK_STEP).toFixed(2);
        const roundedBreath = (Math.round(breath / BREATH_STEP) * BREATH_STEP).toFixed(2);
        const bpmBeat = `${beatSeconds(displayedBpm).toFixed(3)}s`;
        let published = false;
        if (kick !== slaves.kick) {
          slaves.kick = kick;
          host.style.setProperty("--kick", kick);
          published = true;
        }
        if (roundedBreath !== slaves.breath) {
          slaves.breath = roundedBreath;
          host.style.setProperty("--breath", roundedBreath);
          published = true;
        }
        if (bpmBeat !== slaves.bpmBeat) {
          slaves.bpmBeat = bpmBeat;
          host.style.setProperty("--bpmBeat", bpmBeat);
          published = true;
        }
        if (published) lastSlaveAt = now;
      }
      if (clock && progressRef?.current) {
        progressRef.current.style.width = `${(loopProgress(clock.step, clock.fraction, state.totalSteps) * 100).toFixed(2)}%`;
      }
      if (!ctx) return;
      const geometry = vinylGeometry(canvas.width / dpr, canvas.height / dpr);
      let laneKey = "";
      for (const lane of state.lanes) {
        for (const on of lane) laneKey += on ? "1" : "0";
        laneKey += "|";
      }
      const propKey = `${state.artSeed}~${state.title}~${state.subtitle}~${state.footer}~${state.accent}~${state.totalSteps}~${accentHex}~${displayFont}~${monoFont}~${laneKey}~${state.labelArt?.key ?? ""}`;
      if (propKey !== lastPropKey) {
        lastPropKey = propKey;
        dirty = true;
      }
      if (lite && !dirty) return;
      if (idle && paintedIdle && !dirty) return;
      const gapMs = lastPaintedAt ? now - lastPaintedAt : 16.7;
      const effectiveFloorMs = Math.max(minFrameMs, touchFloorMs);
      if (!dirty && lastPaintedAt && gapMs < effectiveFloorMs) return;
      const paintStart = now;
      const shine = Math.min(1, Math.abs(scrubRef.current.velocity) / 16 + Math.min(1, Math.abs(dragVelocity) * 1.1));
      drawScene(now, geometry, energy, breath, shine, dragVelocity);
      const paintMs = now - paintStart;
      lastPaintedAt = now;
      if (!minFrameMs) {
        if (gapMs > FRAME_SLOW_GAP_MS) {
          minFrameMs = FRAME_MIN_MS;
          fastRuns = 0;
        }
      } else if (paintMs <= FRAME_FAST_MS) {
        fastRuns += 1;
        if (fastRuns >= FRAME_FAST_RUNS) {
          minFrameMs = 0;
          fastRuns = 0;
        }
      } else {
        fastRuns = 0;
      }
      paintedIdle = idle;
      dirty = false;
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      skinObserver?.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [accent, bpmOutRef, progressRef]);
  const finishDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    try {
      (event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
    } catch {
      /* nothing was captured */
    }
    if (!drag) return;
    if (!drag.tapped) {
      onScrubSoundEnd?.();
      onScrubEnd?.(flickDeltaFor(drag.velocity));
    }
  };
  return (
    <div
      ref={wrapRef}
      className="relative w-full touch-pan-y"
      data-testid="mobile-vinyl"
      onPointerDown={(event) => {
        dragRef.current = { lastX: event.clientX, lastT: performance.now(), velocity: 0, travel: 0, tapped: true };
        try {
          (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
        } catch {
          /* jsdom and older engines have no pointer capture; the gesture still works inside the element */
        }
      }}
      onPointerMove={(event) => {
        const drag = dragRef.current;
        if (!drag) return;
        const now = performance.now();
        const dx = event.clientX - drag.lastX;
        const dt = Math.max(1, now - drag.lastT);
        drag.lastX = event.clientX;
        drag.lastT = now;
        drag.travel += Math.abs(dx);
        if (drag.travel > TAP_SLOP_PX) drag.tapped = false;
        drag.velocity = drag.velocity * 0.72 + (dx / dt) * 0.28;
        scrubRef.current = { offset: scrubRef.current.offset + dx * 0.007, velocity: 0 };
        scrubRef.current.offset = Math.min(1.6, Math.max(-1.6, scrubRef.current.offset));
        if (dx !== 0) onScrub?.(dx * 0.2);
        onScrubSound?.(dx / dt);
      }}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
    >
      <canvas ref={canvasRef} data-testid="mobile-vinyl-canvas" aria-hidden="true" className="block h-full w-full touch-pan-y" />
    </div>
  );
}
function flickDeltaFor(velocity: number): number {
  if (Math.abs(velocity) <= 0.25) return 0;
  return Math.min(10, Math.max(-10, velocity * 6));
}
