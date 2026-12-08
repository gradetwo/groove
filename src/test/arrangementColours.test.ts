import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
const DIR = path.join(__dirname, "..", "components", "arrangement");
const BARE_TRIPLE = /(?<!rgb\()var\(--d-[a-z0-9-]+\)/g;
const arrangementSources = (): Array<{ file: string; text: string }> =>
  readdirSync(DIR)
    .filter((name) => name.endsWith(".tsx") || name.endsWith(".ts"))
    .map((name) => ({ file: name, text: readFileSync(path.join(DIR, name), "utf8") }));
describe("colours in the arrangement surface", () => {
  it("never passes a palette triple where a colour is required", () => {
    const offenders: string[] = [];
    for (const { file, text } of arrangementSources()) {
      for (const match of text.matchAll(BARE_TRIPLE)) {
        offenders.push(`${file}: ${match[0]}`);
      }
    }
    expect(offenders, `wrap these in rgb(): ${offenders.join(", ")}`).toEqual([]);
  });
  it("leaves nothing double-wrapped, so the rule above cannot be satisfied by accident", () => {
    const doubled: string[] = [];
    for (const { file, text } of arrangementSources()) {
      for (const match of text.matchAll(/rgb\(\s*rgb\(/g)) doubled.push(`${file}: ${match[0]}`);
    }
    expect(doubled).toEqual([]);
  });
  it("has something to check, so a passing run means the files were read", () => {
    const sources = arrangementSources();
    expect(sources.length).toBeGreaterThan(5);
    const withColour = sources.filter(({ text }) => text.includes("rgb(var(--d-"));
    expect(withColour.length).toBeGreaterThan(5);
  });
});
