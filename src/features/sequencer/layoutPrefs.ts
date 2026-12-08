export const LAYOUT_PREFS_KEY = "groove_layout_prefs_v1";
export const LAYOUT_PREFS_VERSION = 1;
export const DENSITY_TIERS = ["compact", "standard", "comfortable"] as const;
export type DensityTier = (typeof DENSITY_TIERS)[number];
export interface LayoutPrefs {
  version: number;
  isSidebarCollapsed: boolean;
  isEditorMaximized: boolean;
  isVelocityLaneOpen: boolean;
  isAnalyzerOpen: boolean;
  showAdvancedControls: boolean;
  density: DensityTier;
  autoFollowPlayhead: boolean;
}
export const LAYOUT_BOOLEAN_KEYS = ["isSidebarCollapsed", "isEditorMaximized", "isVelocityLaneOpen", "isAnalyzerOpen", "showAdvancedControls", "autoFollowPlayhead"] as const satisfies readonly (keyof LayoutPrefs)[];
type LayoutBooleanKey = (typeof LAYOUT_BOOLEAN_KEYS)[number];
export const SESSION_ONLY_FLAGS = ["isDrumsOnly", "isKeyboardMode", "isRecordArmed"] as const;
export const DEFAULT_LAYOUT_PREFS: Readonly<LayoutPrefs> = Object.freeze({
  version: LAYOUT_PREFS_VERSION,
  isSidebarCollapsed: false,
  isEditorMaximized: false,
  isVelocityLaneOpen: false,
  isAnalyzerOpen: false,
  showAdvancedControls: false,
  density: "standard",
  autoFollowPlayhead: true,
});
export function defaultLayoutPrefs(): LayoutPrefs {
  return { ...DEFAULT_LAYOUT_PREFS };
}
export function resolveLayoutStorage(): Storage | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isDensityTier(value: unknown): value is DensityTier {
  return typeof value === "string" && (DENSITY_TIERS as readonly string[]).includes(value);
}
export function coerceLayoutPrefs(raw: unknown): LayoutPrefs {
  const prefs = defaultLayoutPrefs();
  if (!isPlainObject(raw)) return prefs;
  if (raw.version !== LAYOUT_PREFS_VERSION) return prefs;
  for (const key of LAYOUT_BOOLEAN_KEYS) {
    const value = raw[key];
    if (typeof value === "boolean") prefs[key] = value;
  }
  if (isDensityTier(raw.density)) prefs.density = raw.density;
  return prefs;
}
export function loadLayoutPrefs(storage: Storage | null = resolveLayoutStorage()): LayoutPrefs {
  if (!storage) return defaultLayoutPrefs();
  let raw: string | null = null;
  try {
    raw = storage.getItem(LAYOUT_PREFS_KEY);
  } catch {
    return defaultLayoutPrefs();
  }
  if (!raw) return defaultLayoutPrefs();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return defaultLayoutPrefs();
  }
  return coerceLayoutPrefs(parsed);
}
export function saveLayoutPrefs(
  patch: Partial<Omit<LayoutPrefs, "version">>,
  storage: Storage | null = resolveLayoutStorage()
): LayoutPrefs {
  const current = loadLayoutPrefs(storage);
  const next = coerceLayoutPrefs({ ...current, ...patch, version: LAYOUT_PREFS_VERSION });
  if (!storage) return next;
  try {
    storage.setItem(LAYOUT_PREFS_KEY, JSON.stringify(next));
  } catch {
    /* Quota exceeded or storage disabled: the in-memory state is still correct. */
  }
  if (typeof window !== "undefined") {
    try {
      window.dispatchEvent(new CustomEvent("groove_layout_prefs_changed", { detail: next }));
    } catch {
      /* ignore */
    }
  }
  return next;
}
export function clearLayoutPrefs(storage: Storage | null = resolveLayoutStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(LAYOUT_PREFS_KEY);
  } catch {
    /* nothing to do */
  }
}
export function toPersistedShape(prefs: LayoutPrefs): Record<string, unknown> {
  const out: Record<string, unknown> = { version: LAYOUT_PREFS_VERSION };
  for (const key of LAYOUT_BOOLEAN_KEYS) out[key] = prefs[key];
  out.density = prefs.density;
  return out;
}
