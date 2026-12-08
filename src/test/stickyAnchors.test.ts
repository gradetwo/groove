import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
const html = read("index.html");
const css = read("src/index.css");
const header = read("src/components/Header.tsx");
describe("sticky anchors · the page must not be a scroll container", () => {
  it("keeps `overflow-x-hidden` off the body tag", () => {
    const bodyTag = /<body[^>]*>/.exec(html)?.[0] ?? "";
    expect(bodyTag, "the <body> tag is gone").not.toBe("");
    expect(bodyTag, "`overflow-x-hidden` on <body> disables every `sticky` in the app").not.toContain(
      "overflow-x-hidden"
    );
  });
  it("clips horizontally with `clip`, keeping the `hidden` fallback for old browsers", () => {
    expect(css).toMatch(/overflow-x:\s*hidden;\s*\n\s*overflow-x:\s*clip;/);
  });
  it("declares the header height both sticky elements anchor to", () => {
    expect(css).toMatch(/--app-header-h:\s*\d+px;/);
  });
  it("has the header measure itself instead of trusting a constant", () => {
    expect(header).toContain("ResizeObserver");
    expect(header).toContain('setProperty(\n        "--app-header-h"');
    expect(header).toContain("headerRef");
  });
  it("wraps the header instead of letting controls run off the edge", () => {
    expect(header).toContain("flex flex-wrap items-center justify-between gap-x-4 gap-y-2");
  });
});
