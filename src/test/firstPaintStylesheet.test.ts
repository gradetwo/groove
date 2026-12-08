import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
const ROOT = path.resolve(__dirname, "..", "..");
export interface HeadLink { rel: string; href: string; media: string; onload: string; raw: string; }
function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const body = tag.replace(/^<link\b/i, "").replace(/\/?>$/, "");
  const attribute = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of body.matchAll(attribute)) {
    const [, name, doubleQuoted, singleQuoted, bare] = match;
    attrs[name.toLowerCase()] = doubleQuoted ?? singleQuoted ?? bare ?? "";
  }
  return attrs;
}
export function parseHeadLinks(html: string): HeadLink[] {
  const head = html.slice(0, html.indexOf("</head>"));
  return Array.from(head.matchAll(/<link\b[^>]*>/gi), (match) => {
    const attrs = parseAttributes(match[0]);
    return { rel: (attrs.rel || "").trim(), href: (attrs.href || "").trim(), media: (attrs.media || "").trim(), onload: (attrs.onload || "").trim(), raw: match[0] };
  });
}
export function isCrossOrigin(href: string): boolean {
  return /^(https?:)?\/\//i.test(href);
}
export function isRenderBlocking(link: HeadLink): boolean {
  if (!/(^|\s)stylesheet(\s|$)/i.test(link.rel)) return false;
  const nonMatching = ["print", "speech", "not all"].includes(link.media.toLowerCase());
  const flippedOn = /(?:media|rel)\s*=\s*["']?(?:all|screen|stylesheet)/i.test(link.onload);
  return !(nonMatching && flippedOn);
}
export function requestedFamilies(css2Url: string): string[] {
  const query = css2Url.slice(css2Url.indexOf("?") + 1);
  return new URLSearchParams(query) .getAll("family")
    .map((family) => family.split(":")[0].trim())
    .filter(Boolean);
}
export function unusedFamilies(css2Url: string, css: string): string[] {
  return requestedFamilies(css2Url).filter(
    (family) => !css.includes(`"${family}"`) && !css.includes(`'${family}'`)
  );
}
function readAppStylesheets(): string {
  const files = readdirSync(path.join(ROOT, "src"), { recursive: true }) .map(String)
    .filter((entry) => entry.endsWith(".css"));
  return files.map((entry) => readFileSync(path.join(ROOT, "src", entry), "utf8")).join("\n");
}
describe("the stylesheets the first paint may wait for", () => {
  const html = readFileSync(path.join(ROOT, "index.html"), "utf8");
  const links = parseHeadLinks(html);
  const css = readAppStylesheets();
  it("⛔ puts no cross-origin stylesheet on the parser's critical path", () => {
    const blocking = links.filter((link) => isCrossOrigin(link.href) && isRenderBlocking(link));
    expect(blocking.map((link) => link.href)).toEqual([]);
  });
  it("⭐ still requests every family the stylesheets name, with swap, off the critical path", () => {
    const font = links.find((link) => link.href.includes("fonts.googleapis.com/css2"));
    if (!font) {
      throw new Error(
        "index.html no longer requests the Google Fonts stylesheet — every desktop skin and the phone " +
          "shell type themselves in families it provides, so the fix here is to load it later, not to drop it"
      );
    }
    expect(font.href).toContain("display=swap");
    expect(isRenderBlocking(font), "the font stylesheet is not parser-blocking").toBe(false);
    expect(requestedFamilies(font.href).length).toBeGreaterThan(0);
    expect(unusedFamilies(font.href, css), "a requested family no stylesheet names").toEqual([]);
  });
  it("⛔ flags the spelling that was measured blocking, so the criterion can go red", () => {
    const measured =
      '<link href="https://fonts.googleapis.com/css2?family=Inter&display=swap" rel="stylesheet" />';
    const blocking = parseHeadLinks(`<head>${measured}</head>`);
    expect(blocking).toHaveLength(1);
    expect(isRenderBlocking(blocking[0])).toBe(true);
    const async =
      '<link href="https://fonts.googleapis.com/css2?family=Inter&display=swap" rel="stylesheet" media="print" onload="this.media=\'all\'" />';
    expect(isRenderBlocking(parseHeadLinks(`<head>${async}</head>`)[0])).toBe(false);
    expect(unusedFamilies("https://fonts.googleapis.com/css2?family=Invented+Face", css)).toEqual(["Invented Face"]);
    expect(links.some((link) => link.href.includes("fonts.googleapis.com/css2"))).toBe(true);
    expect(links.some((link) => link.rel === "stylesheet")).toBe(true);
  });
});
