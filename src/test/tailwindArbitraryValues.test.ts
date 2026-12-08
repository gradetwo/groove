import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { globSync } from "node:fs";
import { resolve } from "node:path";
const files = globSync("src/**/*.tsx", { cwd: resolve(__dirname, "..") });
describe("Tailwind arbitrary values", () => {
  it("⭐ never puts a comma inside a var() fallback, because that class is never compiled", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(resolve(__dirname, "..", file), "utf8");
      for (const match of source.matchAll(/\[var\(--[a-z0-9-]+,[^\]]*\)\]/g)) offenders.push(`${file}: ${match[0]}`);
    }
    expect(offenders).toEqual([]);
  });
});
