import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const css = readFileSync(path.resolve(TEST_DIR, "../index.css"), "utf8");
const cssCode = css.replace(/\/\*[\s\S]*?\*\//g, "");
describe("range inputs do not block vertical page scrolling", () => {
  it("uses pan-y rather than none", () => {
    const rule = cssCode.match(/input\[type=range\]\s*\{([^}]*)\}/)?.[1];
    expect(rule, "the range-input rule is gone").toBeTruthy();
    expect(rule!).toMatch(/touch-action:\s*pan-y/);
    expect(rule!).not.toMatch(/touch-action:\s*none/);
  });
  it("keeps the 44px target the rule exists for", () => {
    const rule = cssCode.match(/input\[type=range\]\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toMatch(/height:\s*44px/);
  });
});
describe("no element-wide rule claims the whole viewport's gestures", () => {
  it("applies touch-action: none only to surfaces that genuinely own the gesture", () => {
    const noneUsers = [...cssCode.matchAll(/\.([a-z][a-z0-9_-]*)\s*\{[^}]*touch-action:\s*none/g)].map(
      (m) => m[1]
    );
    expect(noneUsers.sort()).toEqual(["touch-action-none"]);
    expect(cssCode).not.toMatch(/input\[type=range\][^{]*\{[^}]*touch-action:\s*none/);
  });
  it("does not put touch-action: none on the root or the body", () => {
    for (const rootSel of [":root", "html", "body"]) {
      const rule = cssCode.match(new RegExp(`${rootSel}\\s*\\{([^}]*)\\}`))?.[1];
      if (rule) expect(rule, `${rootSel} must not disable panning`).not.toMatch(/touch-action:\s*none/);
    }
  });
});
