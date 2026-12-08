import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { CHANGELOG_CATEGORIES, mergeChangelog, normalizeChangelogCategory, type ChangelogEntry } from "../utils/changelog";
const entry = (over: Partial<ChangelogEntry> & { version: string }): ChangelogEntry =>
  ({ date: "2026-01-01", category: "feature", title: { zh: "标题", en: "Title" }, highlights: [], ...over }) as ChangelogEntry;
describe("normalizeChangelogCategory", () => {
  it("keeps every category the UI knows about", () => {
    for (const category of CHANGELOG_CATEGORIES) {
      expect(normalizeChangelogCategory(category)).toBe(category);
    }
  });
  it("maps an unknown category to one the UI can render, instead of returning undefined", () => {
    for (const unknown of ["refactor", "docs", "security", "", "FEATURE", null, undefined, 42, {}]) {
      const result = normalizeChangelogCategory(unknown);
      expect(CHANGELOG_CATEGORIES as readonly string[]).toContain(result);
    }
  });
  it("is case-sensitive on purpose, and normalises rather than guessing", () => {
    expect(normalizeChangelogCategory("Feature")).toBe("fix");
  });
});
describe("mergeChangelog normalises what it accepts", () => {
  it("normalises an unknown category on both the archive and `latest`", () => {
    const merged = mergeChangelog([entry({ version: "1.0.0", category: "refactor" as ChangelogEntry["category"] })], entry({ version: "1.1.0", category: "nonsense" as ChangelogEntry["category"] }));
    for (const e of merged) {
      expect(CHANGELOG_CATEGORIES as readonly string[]).toContain(e.category);
    }
  });
  it("still drops malformed entries rather than passing them through", () => {
    const merged = mergeChangelog([entry({ version: "1.0.0" }), { category: "feature" } as unknown as ChangelogEntry], null);
    expect(merged.map((e) => e.version)).toEqual(["1.0.0"]);
  });
});
describe("the committed archive only uses categories the UI can render", () => {
  const archive = JSON.parse(readFileSync(path.join(process.cwd(), "public", "changelog.json"), "utf8")) as { changelog: ChangelogEntry[] };
  it("uses only known categories across every entry", () => {
    const unknown = archive.changelog
      .map((e) => e.category)
      .filter((c) => !(CHANGELOG_CATEGORIES as readonly string[]).includes(c));
    expect([...new Set(unknown)], "add the category to CHANGELOG_CATEGORIES and to the badge record, or fix the note").toEqual([]);
  });
  it("gives every entry a version, a date, a bilingual title and at least one highlight", () => {
    for (const e of archive.changelog) {
      expect(typeof e.version, `version for ${JSON.stringify(e).slice(0, 60)}`).toBe("string");
      expect(typeof e.date).toBe("string");
      expect(typeof e.title?.zh).toBe("string");
      expect(typeof e.title?.en).toBe("string");
      expect(Array.isArray(e.highlights)).toBe(true);
      expect(e.highlights.length).toBeGreaterThan(0);
    }
  });
});
