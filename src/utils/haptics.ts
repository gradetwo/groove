const HAPTIC_SETTINGS_KEY = "groove_haptic_settings_v1";
export interface HapticSettings { enabled: boolean; intensity: number; }
let settings: HapticSettings = loadSettings();
function loadSettings(): HapticSettings {
  const defaults: HapticSettings = { enabled: true, intensity: 0.7 };
  if (typeof localStorage === "undefined") return defaults;
  try {
    const raw = localStorage.getItem(HAPTIC_SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : defaults.enabled,
      intensity:
        typeof parsed.intensity === "number"
          ? Math.max(0, Math.min(1, parsed.intensity))
          : defaults.intensity,
    };
  } catch {
    return defaults;
  }
}
function saveSettings(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(HAPTIC_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota / policy errors
  }
}
export function getHapticSettings(): HapticSettings {
  return { ...settings };
}
export function setHapticEnabled(enabled: boolean): void {
  settings.enabled = enabled;
  saveSettings();
}
export function setHapticIntensity(intensity: number): void {
  settings.intensity = Math.max(0, Math.min(1, intensity));
  saveSettings();
}
export function triggerHaptic(pattern: number | number[] = 10): void {
  if (!settings.enabled) return;
  try {
    if (
      typeof window !== "undefined" &&
      typeof navigator !== "undefined" &&
      typeof navigator.vibrate === "function"
    ) {
      const scaled =
        typeof pattern === "number"
          ? Math.round(pattern * settings.intensity)
          : pattern.map((v, i) =>
              i % 2 === 0 ? Math.round(v * settings.intensity) : v,
            );
      const first = typeof scaled === "number" ? scaled : scaled[0];
      if (first === 0) return;
      navigator.vibrate(scaled);
    }
  } catch {
    // Graceful silent fallback on unsupported devices or iframe permission blocks
  }
}
export const HapticPatterns = {
  lightTap: 8,
  tap: 10,
  accent: 18,
  heavyThud: 25,
  doubleTap: [12, 35, 12] as number[],
  undoRedo: 14,
  slider: 6,
  sliderSnap: [4, 20, 4] as number[],
  modeSwitch: 15,
  playPause: 16,
  correctAnswer: [10, 30, 10] as number[],
  wrongAnswer: [40] as number[],
  exportComplete: [8, 40, 8, 40, 8] as number[],
  metronomeClick: 5,
  metronomeBeat1: 12,
} as const;
