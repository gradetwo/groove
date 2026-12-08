import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
describe("the boot splash", () => {
  const html = fs.readFileSync(path.resolve(__dirname, "../../index.html"), "utf8");
  it("is inside the React root, so the first commit replaces it", () => {
    const root = html.slice(html.indexOf('<div id="root">'));
    expect(root).toContain("<div id=bs>");
    expect(root.indexOf("<div id=bs>")).toBeLessThan(root.indexOf("</div>\n    <style>"));
  });
  it("still loads the application", () => {
    expect(html).toContain('<script type="module" src="/src/main.tsx"></script>');
    expect(html.indexOf('<div id="root"')).toBeLessThan(html.indexOf('src="/src/main.tsx"'));
  });
  it("styles itself inline, with no stylesheet, font or script to wait for", () => {
    const style = html.slice(html.indexOf("<style>"), html.indexOf("</style>"));
    expect(style).toContain("#bs{");
    expect(style).toContain("background:#0a0b0d");
    expect(style).toContain("prefers-reduced-motion");
  });
});
