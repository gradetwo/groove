import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DICTIONARY } from "../i18n/locales";
const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(TEST_DIR, "..");
export const RETIRED = ["律动工作台", "编曲工作台", "编曲台", "编曲室", "星系云团", "星系图谱", "曲风星谱", "宇宙星图", "门限时值"];
const GATE_WORD = /门限(?!混响|军鼓|卡顿)/;
function interfaceSources(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (full.endsWith(`${path.sep}genres`)) continue;
        walk(full);
        continue;
      }
      if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
    }
  };
  for (const dir of ["i18n", "components", "views", "data", "features"]) {
    walk(path.join(SRC, dir));
  }
  return files;
}
export function retiredTermsIn(source: string, file: string): string[] {
  const found: string[] = [];
  source.split("\n").forEach((line, index) => {
    for (const term of RETIRED) {
      if (line.includes(term)) found.push(`${file}:${index + 1}  ${term}`);
    }
    if (GATE_WORD.test(line) && !/门限混响/.test(line)) {
      found.push(`${file}:${index + 1}  门限 (should be 音长)`);
    }
  });
  return found;
}
describe("U9 · the interface uses one name per concept", () => {
  it("keeps the names the user chose, by key", () => {
    const dict = DICTIONARY as Record<string, { en: string; zh: string }>;
    expect(dict.nav_studio.zh).toBe("工作台");
    expect(dict.nav_galaxy.zh).toBe("律动星系");
    expect(dict.roll_length.zh).toBe("音长");
    expect(dict.roll_resize_hud.zh).toContain("音长");
    expect(dict.roll_quantize_lengths.zh).toContain("音长");
    expect(dict.chords_arp_gate.zh).toContain("音长");
  });
  it("has no retired name left in the interface copy", () => {
    const offenders: string[] = [];
    for (const file of interfaceSources()) {
      const relative = `src/${path.relative(SRC, file).split(path.sep).join("/")}`;
      offenders.push(...retiredTermsIn(fs.readFileSync(file, "utf8"), relative));
    }
    expect(offenders, `retired terminology:\n${offenders.join("\n")}`).toEqual([]);
  });
  it("still allows the words that mean something else", () => {
    expect(retiredTermsIn('zh: "短促门限混响军鼓"', "src/example.ts")).toEqual([]);
    expect(retiredTermsIn('zh: "将当前音轨循环长度展开至工程全长"', "src/example.ts")).toEqual([]);
    expect(retiredTermsIn('zh: "与门限混响无关的物理长度"', "src/example.ts")).toEqual([]);
    expect(retiredTermsIn('zh: "返回编曲台"', "src/example.ts")).toEqual(["src/example.ts:1  编曲台"]);
    expect(retiredTermsIn('zh: "门限: {gate} 步"', "src/example.ts")).toEqual(["src/example.ts:1  门限 (should be 音长)"]);
  });
});
