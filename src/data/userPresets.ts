import type { TrackV2 } from "../types/arrangementV2";
export interface UserPreset { id: string; name: string; cat: string; shareCode: string; overrides?: TrackV2["gs1PatchOverrides"]; savedAt: string; }
export const USER_PRESET_CATEGORY = "USER";
function idFor(name: string, at: string): string {
  const slug = name .trim() .toLowerCase() .replace(/[^a-z0-9]+/g, "-") .replace(/^-+|-+$/g, "") .slice(0, 40);
  return `user-${slug === "" ? "preset" : slug}-${at.replace(/[^0-9]/g, "").slice(0, 14)}`;
}
export function saveUserPreset(
  presets: readonly UserPreset[],
  input: { name: string; cat?: string; shareCode: string; overrides?: TrackV2["gs1PatchOverrides"]; savedAt?: string }
): { presets: UserPreset[]; saved: UserPreset } | { problem: string } {
  const name = input.name.trim();
  if (name === "") return { problem: "a preset needs a name — it is how a person finds it again" };
  if (input.shareCode !== "" && !input.shareCode.startsWith("gs1.1.")) {
    return { problem: `a share code starts with "gs1.1." — got "${input.shareCode.slice(0, 12)}"` };
  }
  const savedAt = input.savedAt ?? new Date().toISOString();
  let id = idFor(name, savedAt);
  let n = 2;
  while (presets.some((preset) => preset.id === id)) id = `${idFor(name, savedAt)}-${n++}`;
  const saved: UserPreset = { id, name, cat: input.cat?.trim() || USER_PRESET_CATEGORY, shareCode: input.shareCode, savedAt };
  if (input.overrides !== undefined) saved.overrides = input.overrides;
  return { presets: [...presets, saved], saved };
}
export function renameUserPreset(presets: readonly UserPreset[], id: string, name: string): readonly UserPreset[] {
  const wanted = name.trim();
  if (wanted === "") return presets;
  return presets.map((preset) => (preset.id === id ? { ...preset, name: wanted } : preset));
}
export function deleteUserPreset(presets: readonly UserPreset[], id: string): readonly UserPreset[] {
  return presets.filter((preset) => preset.id !== id);
}
export function findUserPreset(presets: readonly UserPreset[], idOrName: string): UserPreset | undefined {
  const key = idOrName.trim();
  return presets.find((preset) => preset.id === key) ?? presets.find((preset) => preset.name === key);
}
export function exportUserPreset(preset: UserPreset): { shareCode: string; overridesOmitted: number } {
  const overridesOmitted =
    (preset.overrides?.parameters?.length ?? 0) + (preset.overrides?.routes?.length ?? 0);
  return { shareCode: preset.shareCode, overridesOmitted };
}
export function importUserPreset(
  presets: readonly UserPreset[],
  input: { shareCode: string; name: string; cat?: string; savedAt?: string }
): { presets: UserPreset[]; saved: UserPreset } | { problem: string } {
  return saveUserPreset(presets, { name: input.name, shareCode: input.shareCode.trim(), ...(input.cat === undefined ? {} : { cat: input.cat }), ...(input.savedAt === undefined ? {} : { savedAt: input.savedAt }) });
}
