import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const read = (path: string): string => readFileSync(resolve(process.cwd(), path), "utf8");
const COPY_FILES = ["src/i18n/locales/help.ts", "src/data/tutorialCourses.ts", "src/components/help/HelpCenterModal.tsx"];
describe("the GS-1 export claim in the help copy", () => {
  it("⭐ promises no GS-1 patch export, in either wording it used", () => {
    for (const file of COPY_FILES) {
      const source = read(file);
      expect(source, `${file} must not claim a GS-1 patch export`).not.toMatch(/as a GS1 patch/i);
      expect(source, `${file} must not claim GS-1 patch bundles`).not.toMatch(/GS1 patch bundles/i);
      expect(source, `${file} must not claim a GS-1 patch export in Chinese`).not.toMatch(/导出为 GS1/);
    }
  });
  it("⭐ keeps the half that was true, so the fix was not a deletion", () => {
    expect(read("src/i18n/locales/help.ts")).toMatch(/Ableton/);
    expect(read("src/audio/AbletonExporter.ts").length).toBeGreaterThan(0);
  });
  it("and the thing it used to promise still has no implementation, which is why the copy had to change", () => {
    const candidates = ["src/audio/Gs1BundleExport.ts", "src/data/gs1Bundle.ts", "mcp/gs1Bundle.ts"];
    const existing = candidates.filter((path) => {
      try {
        read(path);
        return true;
      } catch {
        return false;
      }
    });
    expect(existing, "no GS-1 bundle writer exists, so the copy must not claim one").toEqual([]);
  });
});
