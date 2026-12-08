import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MANAGED_CSS_VALUES, findLayoutCssDrift, syncLayoutCss } from "../platform/layoutCss";
import { PHONE_MAX_HEIGHT_PX, PHONE_MAX_WIDTH_PX } from "../platform/layoutTokens";
const SRC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const realCss = readFileSync(path.join(SRC_DIR, "index.css"), "utf8");
const stylesheet = (phoneW = PHONE_MAX_WIDTH_PX, shortH = PHONE_MAX_HEIGHT_PX) => `
:root {
  --trk-head-w: 142px;
}
@media (max-width: ${phoneW}px) {
  .trk-head-desktop-only { display: none !important; }
}
@media (max-height: ${shortH}px) and (orientation: landscape) {
  .landscape-compact-bar { display: flex; }
}
`;
describe("layout tokens · the values themselves", () => {
  it("keeps the phone boundaries consistent with each other", () => {
    expect(PHONE_MAX_WIDTH_PX).toBeGreaterThan(320);
    expect(PHONE_MAX_WIDTH_PX).toBeLessThan(768);
    expect(PHONE_MAX_HEIGHT_PX).toBeLessThan(PHONE_MAX_WIDTH_PX);
  });
});
describe("layout css · drift is reported, not tolerated", () => {
  it("finds nothing in a stylesheet that agrees", () => {
    expect(findLayoutCssDrift(stylesheet())).toEqual([]);
  });
  it("names every place a hand-edited number disagrees", () => {
    const drift = findLayoutCssDrift(stylesheet(640, 480));
    expect(drift.map((d) => d.label)).toEqual(["the phone portrait media query", "the short-landscape media query"]);
    expect(drift.map((d) => d.found)).toEqual([640, 480]);
    expect(drift.every((d) => d.expected === PHONE_MAX_WIDTH_PX || d.expected === PHONE_MAX_HEIGHT_PX)).toBe(true);
  });
  it("reports a deleted rule instead of passing because there is nothing left to compare", () => {
    const withoutMedia = stylesheet().replace(/^@media \(max-height.*$/m, "/* gone */");
    const drift = findLayoutCssDrift(withoutMedia);
    expect(drift).toHaveLength(1);
    expect(drift[0].label).toBe("the short-landscape media query");
    expect(drift[0].found).toBeNull();
  });
  it("does not touch a number that only talks about a boundary", () => {
    const css = `/* the 639 px boundary hides the desktop controls */\n${stylesheet()}`;
    const { css: next, changed } = syncLayoutCss(css);
    expect(changed).toEqual([]);
    expect(next).toBe(css);
  });
});
describe("layout css · the rewrite is surgical", () => {
  it("writes the token value into every drifted rule and nothing else", () => {
    const before = stylesheet(640, 480);
    const { css: after, changed } = syncLayoutCss(before);
    expect(changed).toHaveLength(2);
    expect(after).toContain(`@media (max-width: ${PHONE_MAX_WIDTH_PX}px) {`);
    expect(after).toContain(`@media (max-height: ${PHONE_MAX_HEIGHT_PX}px) and (orientation: landscape) {`);
    expect(after).toContain("--trk-head-w: 142px;");
    expect(after).toContain(".trk-head-desktop-only { display: none !important; }");
    expect(syncLayoutCss(after).changed).toEqual([]);
  });
});
describe("layout css · the shipped stylesheet", () => {
  it("has every managed rule, so the gate is not comparing an empty set", () => {
    expect(MANAGED_CSS_VALUES).toHaveLength(2);
    for (const value of MANAGED_CSS_VALUES) {
      expect(value.pattern.test(realCss), `${value.label} is missing from index.css`).toBe(true);
    }
  });
  it("agrees with the tokens (`npm run check:layout` asserts the same thing)", () => {
    expect(findLayoutCssDrift(realCss)).toEqual([]);
  });
});
