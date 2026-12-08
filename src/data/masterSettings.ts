export interface MasterBusCompSettings { enabled: boolean; thresholdDb: number; kneeDb: number; ratio: number; releaseSec: number; makeupDb: number; }
export interface MasterLimiterSettings { ceilingDb: number; lookaheadMs: number; releaseFastMs: number; releaseSlowMs: number; }
export interface MasterWidthSettings { amount: number; }
export interface MasterSettings { busComp: MasterBusCompSettings; limiter: MasterLimiterSettings; width: MasterWidthSettings; }
export const MASTER_LIMITS = { busCompThresholdDb: { min: -60, max: 0 }, busCompKneeDb: { min: 0, max: 40 }, busCompRatio: { min: 1, max: 20 }, busCompReleaseSec: { min: 0.01, max: 2 }, busCompMakeupDb: { min: -12, max: 12 }, limiterCeilingDb: { min: -12, max: 0 }, limiterLookaheadMs: { min: 0, max: 20 }, limiterReleaseFastMs: { min: 0, max: 500 }, limiterReleaseSlowMs: { min: 0, max: 2000 }, widthAmount: { min: 0, max: 2 } } as const;
export const MASTER_DEFAULTS: MasterSettings = { busComp: { enabled: true, thresholdDb: -16, kneeDb: 8, ratio: 2, releaseSec: 0.22, makeupDb: 5 }, limiter: { ceilingDb: -1, lookaheadMs: 5, releaseFastMs: 60, releaseSlowMs: 400 }, width: { amount: 1 } };
const clamp = (value: number, min: number, max: number): number =>
  !Number.isFinite(value) ? min : Math.min(max, Math.max(min, value));
export function normaliseMasterSettings(input: unknown): MasterSettings {
  const raw = (input ?? {}) as Partial<Record<keyof MasterSettings, unknown>>;
  const busComp = (raw.busComp ?? {}) as Partial<MasterBusCompSettings>;
  const limiter = (raw.limiter ?? {}) as Partial<MasterLimiterSettings>;
  const width = (raw.width ?? {}) as Partial<MasterWidthSettings>;
  return {
    busComp: { enabled: busComp.enabled ?? MASTER_DEFAULTS.busComp.enabled, thresholdDb: clamp( busComp.thresholdDb ?? MASTER_DEFAULTS.busComp.thresholdDb, MASTER_LIMITS.busCompThresholdDb.min, MASTER_LIMITS.busCompThresholdDb.max ), kneeDb: clamp(busComp.kneeDb ?? MASTER_DEFAULTS.busComp.kneeDb, MASTER_LIMITS.busCompKneeDb.min, MASTER_LIMITS.busCompKneeDb.max), ratio: clamp(busComp.ratio ?? MASTER_DEFAULTS.busComp.ratio, MASTER_LIMITS.busCompRatio.min, MASTER_LIMITS.busCompRatio.max), releaseSec: clamp( busComp.releaseSec ?? MASTER_DEFAULTS.busComp.releaseSec, MASTER_LIMITS.busCompReleaseSec.min, MASTER_LIMITS.busCompReleaseSec.max ), makeupDb: clamp( busComp.makeupDb ?? MASTER_DEFAULTS.busComp.makeupDb, MASTER_LIMITS.busCompMakeupDb.min, MASTER_LIMITS.busCompMakeupDb.max ) },
    limiter: { ceilingDb: clamp( limiter.ceilingDb ?? MASTER_DEFAULTS.limiter.ceilingDb, MASTER_LIMITS.limiterCeilingDb.min, MASTER_LIMITS.limiterCeilingDb.max ), lookaheadMs: clamp( limiter.lookaheadMs ?? MASTER_DEFAULTS.limiter.lookaheadMs, MASTER_LIMITS.limiterLookaheadMs.min, MASTER_LIMITS.limiterLookaheadMs.max ), releaseFastMs: clamp( limiter.releaseFastMs ?? MASTER_DEFAULTS.limiter.releaseFastMs, MASTER_LIMITS.limiterReleaseFastMs.min, MASTER_LIMITS.limiterReleaseFastMs.max ), releaseSlowMs: clamp( limiter.releaseSlowMs ?? MASTER_DEFAULTS.limiter.releaseSlowMs, MASTER_LIMITS.limiterReleaseSlowMs.min, MASTER_LIMITS.limiterReleaseSlowMs.max ) },
    width: { amount: clamp(width.amount ?? MASTER_DEFAULTS.width.amount, MASTER_LIMITS.widthAmount.min, MASTER_LIMITS.widthAmount.max) },
  };
}
export function isDefaultMasterSettings(settings: MasterSettings): boolean {
  return JSON.stringify(normaliseMasterSettings(settings)) === JSON.stringify(MASTER_DEFAULTS);
}
export function masterGraphOptions(settings: MasterSettings): {
  masterBusCompEnabled: boolean;
  masterBusCompThresholdDb: number;
  masterBusCompKneeDb: number;
  masterBusCompRatio: number;
  masterBusCompReleaseSec: number;
  busCompMakeupDb: number;
  limiterCeilingDb: number;
  limiterReleaseFastMs: number;
  limiterReleaseSlowMs: number;
} {
  return { masterBusCompEnabled: settings.busComp.enabled, masterBusCompThresholdDb: settings.busComp.thresholdDb, masterBusCompKneeDb: settings.busComp.kneeDb, masterBusCompRatio: settings.busComp.ratio, masterBusCompReleaseSec: settings.busComp.releaseSec, busCompMakeupDb: settings.busComp.makeupDb, limiterCeilingDb: settings.limiter.ceilingDb, limiterReleaseFastMs: settings.limiter.releaseFastMs, limiterReleaseSlowMs: settings.limiter.releaseSlowMs };
}
export type MasterSettingsPatch = Omit<MasterSettings, "loudnessTrimDb">;
export function statedMasterSettings(input: unknown): Partial<MasterSettingsPatch> {
  if (input === null || typeof input !== "object") return {};
  const raw = input as { busComp?: Partial<MasterBusCompSettings>; limiter?: Partial<MasterLimiterSettings>; width?: Partial<MasterWidthSettings>; };
  const section = <T extends object>(
    source: unknown,
    bounds: Record<string, { min: number; max: number }>
  ): Partial<T> => {
    const out: Record<string, unknown> = {};
    if (source === null || typeof source !== "object") return out as Partial<T>;
    for (const [key, value] of Object.entries(source as Record<string, unknown>)) {
      if (value === undefined) continue;
      const bound = bounds[key];
      out[key] = typeof value === "number" && bound ? clamp(value, bound.min, bound.max) : value;
    }
    return out as Partial<T>;
  };
  const busComp = section<MasterBusCompSettings>(raw.busComp, { thresholdDb: MASTER_LIMITS.busCompThresholdDb, kneeDb: MASTER_LIMITS.busCompKneeDb, ratio: MASTER_LIMITS.busCompRatio, releaseSec: MASTER_LIMITS.busCompReleaseSec, makeupDb: MASTER_LIMITS.busCompMakeupDb });
  const limiter = section<MasterLimiterSettings>(raw.limiter, { ceilingDb: MASTER_LIMITS.limiterCeilingDb, lookaheadMs: MASTER_LIMITS.limiterLookaheadMs, releaseFastMs: MASTER_LIMITS.limiterReleaseFastMs, releaseSlowMs: MASTER_LIMITS.limiterReleaseSlowMs });
  const width = section<MasterWidthSettings>(raw.width, { amount: MASTER_LIMITS.widthAmount });
  return { ...(Object.keys(busComp).length ? { busComp } : {}), ...(Object.keys(limiter).length ? { limiter } : {}), ...(Object.keys(width).length ? { width } : {}) } as Partial<MasterSettingsPatch>;
}
export function masterSettingsFromProject(project: { masterSettings?: unknown } | null | undefined): MasterSettings {
  return normaliseMasterSettings(project?.masterSettings);
}
