import type { DelayBus, DelayParams } from "../audio/DelayBus";
import type { EffectsRack, EffectsRackState } from "../audio/EffectsRack";
import type { ReverbBus, ReverbParams } from "../audio/ReverbBus";
export type ReverbOverride = Partial<Pick<ReverbParams, "enabled" | "decaySec" | "damping" | "preDelayMs" | "width">>;
export type DelayOverride = Partial<Pick<DelayParams, "enabled" | "timeSeconds" | "feedback" | "dampHz" | "pingPong">>;
export type RackOverride = Partial<EffectsRackState>;
export interface EffectsOverrides { reverb?: ReverbOverride; delay?: DelayOverride; rack?: RackOverride; }
export const EFFECTS_LIMITS = { decaySec: { min: 0.05, max: 12 }, damping: { min: 0, max: 1 }, preDelayMs: { min: 0, max: 200 }, reverbWidth: { min: 0, max: 1 }, timeSeconds: { min: 0.01, max: 4 }, feedback: { min: 0, max: 0.95 }, dampHz: { min: 200, max: 18000 }, filterCutoff: { min: 20, max: 20000 }, filterQ: { min: 0.5, max: 15 }, saturationDrive: { min: 1, max: 6 }, chorusMix: { min: 0, max: 1 }, chorusRate: { min: 0.2, max: 5 }, bitDepth: { min: 4, max: 16 } } as const;
const clamp = (value: number, min: number, max: number): number =>
  !Number.isFinite(value) ? min : Math.min(max, Math.max(min, value));
export function normaliseEffectsOverrides(input: unknown): EffectsOverrides {
  if (input === null || typeof input !== "object") return {};
  const raw = input as { reverb?: Record<string, unknown>; delay?: Record<string, unknown>; rack?: Record<string, unknown> };
  const out: EffectsOverrides = {};
  const reverb: ReverbOverride = {};
  if (raw.reverb !== null && typeof raw.reverb === "object") {
    const source = raw.reverb;
    if (typeof source.enabled === "boolean") reverb.enabled = source.enabled;
    for (const [key, limit] of [["decaySec", EFFECTS_LIMITS.decaySec], ["damping", EFFECTS_LIMITS.damping], ["preDelayMs", EFFECTS_LIMITS.preDelayMs], ["width", EFFECTS_LIMITS.reverbWidth]] as const) {
      const value = source[key];
      if (typeof value === "number") reverb[key] = clamp(value, limit.min, limit.max);
    }
  }
  if (Object.keys(reverb).length > 0) out.reverb = reverb;
  const delay: DelayOverride = {};
  if (raw.delay !== null && typeof raw.delay === "object") {
    const source = raw.delay;
    if (typeof source.enabled === "boolean") delay.enabled = source.enabled;
    if (typeof source.pingPong === "boolean") delay.pingPong = source.pingPong;
    for (const [key, limit] of [["timeSeconds", EFFECTS_LIMITS.timeSeconds], ["feedback", EFFECTS_LIMITS.feedback], ["dampHz", EFFECTS_LIMITS.dampHz]] as const) {
      const value = source[key];
      if (typeof value === "number") delay[key] = clamp(value, limit.min, limit.max);
    }
  }
  if (Object.keys(delay).length > 0) out.delay = delay;
  const rack: RackOverride = {};
  if (raw.rack !== null && typeof raw.rack === "object") {
    const source = raw.rack as Record<string, unknown>;
    for (const key of ["filterEnabled", "saturationEnabled", "chorusEnabled", "bitcrusherEnabled"] as const) {
      if (typeof source[key] === "boolean") rack[key] = source[key];
    }
    if (typeof source.filterType === "string") rack.filterType = source.filterType as EffectsRackState["filterType"];
    for (const [key, limit] of [["filterCutoff", EFFECTS_LIMITS.filterCutoff], ["filterQ", EFFECTS_LIMITS.filterQ], ["saturationDrive", EFFECTS_LIMITS.saturationDrive], ["chorusMix", EFFECTS_LIMITS.chorusMix], ["chorusRate", EFFECTS_LIMITS.chorusRate], ["bitDepth", EFFECTS_LIMITS.bitDepth]] as const) {
      const value = source[key];
      if (typeof value === "number") rack[key] = clamp(value, limit.min, limit.max);
    }
  }
  if (Object.keys(rack).length > 0) out.rack = rack;
  return out;
}
export function isEmptyEffectsOverrides(overrides: EffectsOverrides): boolean {
  const normalised = normaliseEffectsOverrides(overrides);
  return normalised.reverb === undefined && normalised.delay === undefined && normalised.rack === undefined;
}
export function applyEffectsOverrides(
  graph: { reverb: ReverbBus; delay: DelayBus; fxRack: EffectsRack },
  overrides: EffectsOverrides
): void {
  const normalised = normaliseEffectsOverrides(overrides);
  if (normalised.reverb !== undefined) graph.reverb.setParams(normalised.reverb);
  if (normalised.delay !== undefined) graph.delay.setParams(normalised.delay);
  if (normalised.rack !== undefined) {
    const patch = normalised.rack;
    const current = graph.fxRack.getState();
    graph.fxRack.setFilter(
      patch.filterEnabled ?? current.filterEnabled,
      patch.filterCutoff ?? current.filterCutoff,
      patch.filterQ ?? current.filterQ,
      patch.filterType ?? current.filterType
    );
    graph.fxRack.setSaturation(patch.saturationEnabled ?? current.saturationEnabled, patch.saturationDrive ?? current.saturationDrive);
    graph.fxRack.setChorus(patch.chorusEnabled ?? current.chorusEnabled, patch.chorusMix ?? current.chorusMix, patch.chorusRate ?? current.chorusRate);
    graph.fxRack.setBitcrusher(patch.bitcrusherEnabled ?? current.bitcrusherEnabled, patch.bitDepth ?? current.bitDepth);
  }
}
export function mergeEffectsOverrides(current: EffectsOverrides, patch: unknown): EffectsOverrides {
  const next = normaliseEffectsOverrides(patch);
  return normaliseEffectsOverrides({ reverb: { ...current.reverb, ...next.reverb }, delay: { ...current.delay, ...next.delay }, rack: { ...current.rack, ...next.rack } });
}
