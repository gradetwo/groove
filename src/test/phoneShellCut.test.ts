import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SHELL = [
  "src/mobile/MobileApp.tsx",
  "src/mobile/mobile.css",
  "src/mobile/MobileClipPlayer.tsx",
  "src/i18n/locales/mobile.ts",
  "src/components/MobileTabBar.tsx",
  "src/components/MobileMoreSheet.tsx",
];
const ENTRY = "src/App.tsx";
function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(entry.name) ? [full] : [];
  });
}
describe("the phone shell's boundary", () => {
  it("⭐ is back, at the paths the port restored", () => {
    for (const relative of SHELL) {
      expect(fs.existsSync(path.join(ROOT, relative)), `${relative} is back`).toBe(true);
    }
  });
  it("⭐ and is imported only by its own entry, never by a desktop surface", () => {
    const SHELL_IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*["'][^"']*\/mobile\//;
    const leaks: string[] = [];
    for (const file of sourceFiles(path.join(ROOT, "src"))) {
      const relative = path.relative(ROOT, file);
      if (relative.startsWith("src/mobile/") || relative.startsWith("src/test/") || relative === ENTRY) continue;
      const source = fs .readFileSync(file, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/^[ \t]*\/\/.*$/gm, "");
      if (SHELL_IMPORT.test(source)) leaks.push(relative);
    }
    expect(leaks, `these files import the phone shell, and only ${ENTRY} may:\n${leaks.join("\n")}`).toEqual([]);
  });
  it("keeps the platform the shell ran on", () => {
    for (const [relative, why] of KEPT) {
      expect(fs.existsSync(path.join(ROOT, relative)), `${relative} — ${why}`).toBe(true);
    }
  });
});
const KEPT: ReadonlyArray<readonly [string, string]> = [
  [
    "src/test/iosAudioUnlock.test.ts",
    "the iOS Safari silent-switch unlock: a phone *browser* fix, so cutting it makes real users silently unable to hear anything",
  ],
  ["src/hooks/useDeviceCapabilities.ts", "touch / phone / short-landscape classification, which the desktop layout and the gesture guards read"],
  ["src/utils/haptics.ts", "the Vibration API wrapper the touch affordances use"],
];
