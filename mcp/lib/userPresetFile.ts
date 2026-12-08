import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { UserPreset } from "../../src/data/userPresets";
export function userDataDir(): string {
  const configured = process.env.GROOVE_USER_DATA_DIR;
  return configured !== undefined && configured.trim() !== "" ? configured : path.join(homedir(), ".groove");
}
export function userPresetFilePath(): string {
  return path.join(userDataDir(), "user-presets.json");
}
export function readUserPresets(): { presets: UserPreset[]; problem?: string } {
  const file = userPresetFilePath();
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { presets: [] };
    return { presets: [], problem: `could not read ${file}: ${(error as Error).message}` };
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return { presets: [], problem: `${file} does not hold a list of presets` };
    const presets = parsed.filter(
      (row): row is UserPreset =>
        row !== null && typeof row === "object" && typeof (row as UserPreset).id === "string" && typeof (row as UserPreset).name === "string"
    );
    return { presets };
  } catch (error) {
    return { presets: [], problem: `${file} is not valid JSON (${(error as Error).message})` };
  }
}
export function writeUserPresets(presets: readonly UserPreset[]): { problem?: string } {
  const file = userPresetFilePath();
  const temp = `${file}.tmp`;
  try {
    mkdirSync(userDataDir(), { recursive: true });
    writeFileSync(temp, JSON.stringify(presets, null, 2) + "\n", "utf8");
    renameSync(temp, file);
    return {};
  } catch (error) {
    return { problem: `could not write ${file}: ${(error as Error).message}` };
  }
}
