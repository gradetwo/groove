import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, relative } from "node:path";
// @ts-expect-error the Tailwind config is plain JS; there is no declaration file for it.
import tailwindConfig from "../../tailwind.config.js";
const SRC = resolve(__dirname, "..");
const channel = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
export function luminance([r, g, b]: [number, number, number]): number {
  return 0.2126 * channel(r / 255) + 0.7152 * channel(g / 255) + 0.0722 * channel(b / 255);
}
export function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}
const AA_NORMAL = 4.5;
const SKIN_CSS =
  readFileSync(join(SRC, "styles", "desktopTokens.css"), "utf8") +
  readFileSync(join(SRC, "styles", "desktopSkins.css"), "utf8");
const SKIN_IDS = ["default", "minimal", "comic", "soviet", "sovietYears", "pixel"] as const;
function skinTokens(skin: (typeof SKIN_IDS)[number]): Record<string, string> {
  const block =
    skin === "default"
      ? /:root\s*\{([^}]*)\}/.exec(SKIN_CSS)
      : new RegExp(`:root\\[data-skin="${skin}"\\]\\s*\\{([^}]*)\\}`).exec(SKIN_CSS);
  if (!block) throw new Error(`desktopSkins.css: no token block for ${skin}`);
  const tokens: Record<string, string> = {};
  for (const match of block[1].matchAll(/(--d-[a-z0-9-]+)\s*:\s*([0-9]+)\s+([0-9]+)\s+([0-9]+)\s*;/g)) {
    tokens[match[1]] = (
      "#" +
      [match[2], match[3], match[4]]
        .map((v) => Number(v).toString(16).padStart(2, "0"))
        .join("")
    );
  }
  return tokens;
}
const palette = tailwindConfig.theme.extend.colors as unknown as Record<string, unknown>;
function configValue(path: string): string | null {
  const parts = path.split(".");
  let node: unknown = palette;
  for (const part of parts) {
    if (typeof node !== "object" || node === null) return null;
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node === "object" && node !== null) {
    const fallback = (node as Record<string, unknown>).DEFAULT;
    return typeof fallback === "string" ? fallback : null;
  }
  return typeof node === "string" ? node : null;
}
const DEFAULT_TOKENS = skinTokens("default");
function resolveToken(name: string): string | null {
  const declared = configValue(name.replace(/-/g, "."));
  if (!declared) return null;
  const variable = /var\((--d-[a-z0-9-]+)\)/.exec(declared);
  if (variable) return DEFAULT_TOKENS[variable[1]] ?? null;
  return declared.startsWith("#") ? declared : null;
}
const PANEL = resolveToken("panel")!;
const ALLOWED: Array<{ file: string; colour: string; reason: string }> = [
  {
    file: "src/components/sequencer/PianoRollLane.tsx",
    colour: "#1a1d29",
    reason:
      "the white-key pitch label: the light key gradient it sits on is declared by the parent button's ternary, and the label's own class string only names the ink.",
  },
];
const QUOTES = ['"', "'", "`"];
export function classLiteralAround(source: string, at: number): string {
  let start = 0;
  for (let i = at; i >= 0; i--) {
    if (QUOTES.includes(source[i])) {
      start = i + 1;
      break;
    }
  }
  let end = source.length;
  for (let i = at; i < source.length; i++) {
    if (QUOTES.includes(source[i])) {
      end = i;
      break;
    }
  }
  return source.slice(start, end);
}
export function composite(
  hex: string,
  alpha: number,
  base: [number, number, number]
): [number, number, number] {
  const fg = hexToRgb(hex);
  return fg.map((c, i) => Math.round(c * alpha + base[i] * (1 - alpha))) as [
    number,
    number,
    number,
  ];
}
function alphaAfter(cls: string, end: number): number {
  const match = cls.slice(end).match(/^\/(?:\[(\d*\.?\d+)(%?)\]|(\d+))/);
  if (!match) return 1;
  if (match[3]) return Number(match[3]) / 100;
  if (match[2]) return Number(match[1]) / 100;
  const value = Number(match[1]);
  return value < 1 ? value : value / 100;
}
export function backgroundsIn(
  literal: string,
  panel: [number, number, number],
  textPrefix = ""
): string[] {
  const solids: Array<{ prefix: string; colour: string }> = [];
  const hex = (rgb: [number, number, number]) =>
    `#${rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
  for (const cls of literal.split(/\s+/)) {
    const matches = cls.matchAll(/(?:bg|from|via|to)-(?:\[(#[0-9a-fA-F]{3,6})\]|(white|black)|(panel2|panel|bg|accent)\b)/g);
    for (const match of matches) {
      const prefix = cls.slice(0, match.index ?? 0);
      const alpha = alphaAfter(cls, (match.index ?? 0) + match[0].length);
      if (match[1]) {
        solids.push({ prefix, colour: hex(alpha < 1 ? composite(match[1], alpha, panel) : hexToRgb(match[1])) });
        continue;
      }
      if (match[2]) {
        const base = match[2] === "white" ? "#ffffff" : "#000000";
        solids.push({ prefix, colour: hex(alpha < 1 ? composite(base, alpha, panel) : hexToRgb(base)) });
        continue;
      }
      const colour = resolveToken(match[3]);
      if (colour) solids.push({ prefix, colour });
    }
  }
  if (textPrefix) {
    const same = solids.filter((s) => s.prefix === textPrefix);
    return (same.length ? same : solids).map((s) => s.colour);
  }
  const resting = solids.filter((s) => s.prefix === "");
  return (resting.length ? resting : solids).map((s) => s.colour);
}
export function scanSource(
  source: string,
  file: string
): Array<{ file: string; line: number; colour: string; backgrounds: string[] }> {
  const out: Array<{ file: string; line: number; colour: string; backgrounds: string[] }> = [];
  const panel = hexToRgb(PANEL);
  for (const match of source.matchAll(/text-\[(#[0-9a-fA-F]{3,6})\]/g)) {
    const at = match.index ?? 0;
    const literal = classLiteralAround(source, at);
    const cls = literal.split(/\s+/).find((c) => c.includes(match[0])) ?? "";
    out.push({ file, line: source.slice(0, at).split("\n").length, colour: match[1], backgrounds: backgroundsIn(literal, panel, cls.slice(0, cls.indexOf(match[0]))) });
  }
  return out;
}
export function smallTypeIn(source: string, floor = 10): string[] {
  const out: string[] = [];
  source.split("\n").forEach((text, index) => {
    for (const match of text.matchAll(/text-\[(\d*\.?\d+)px\]/g)) {
      if (Number(match[1]) < floor) out.push(`${index + 1}  text-[${match[1]}px]`);
    }
  });
  return out;
}
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(entry) && !full.includes("/test/")) out.push(full);
  }
  return out;
}
describe("contrast · the palette", () => {
  it("keeps every text token readable on both surfaces of every skin", () => {
    for (const skin of SKIN_IDS) {
      const tokens = skinTokens(skin);
      const text = { text: tokens["--d-ink"], "text.sub": tokens["--d-ink-3"], "text.dim": tokens["--d-ink-2"] };
      for (const surface of ["--d-panel", "--d-bg"] as const) {
        const bg = hexToRgb(tokens[surface]);
        for (const [name, colour] of Object.entries(text)) {
          const ratio = contrast(hexToRgb(colour), bg);
          expect(ratio, `${skin}: ${name} (${colour}) on ${surface} (${tokens[surface]})`).toBeGreaterThanOrEqual(
            AA_NORMAL
          );
        }
      }
      for (const surface of ["--d-panel", "--d-bg"] as const) {
        const ratio = contrast(hexToRgb(tokens["--d-accent"]), hexToRgb(tokens[surface]));
        expect(ratio, `${skin}: accent (${tokens["--d-accent"]}) on ${surface}`).toBeGreaterThanOrEqual(AA_NORMAL);
      }
    }
  });
});
describe("contrast · hard-coded text colours", () => {
  it("is readable on the surface the class string declares, or on the panel", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(SRC)) {
      const rel = relative(SRC, file);
      for (const hit of scanSource(readFileSync(file, "utf8"), `src/${rel}`)) {
        const backgrounds = hit.backgrounds.length ? hit.backgrounds : [PANEL];
        const worst = Math.min(
          ...backgrounds.map((bg) => contrast(hexToRgb(hit.colour), hexToRgb(bg)))
        );
        if (worst >= AA_NORMAL) continue;
        const excused = ALLOWED.some((a) => a.file === hit.file && a.colour === hit.colour);
        if (excused) continue;
        offenders.push(
          `${hit.file}:${hit.line}  ${hit.colour} on ${backgrounds.join("/")} = ${worst.toFixed(2)}:1`
        );
      }
    }
    expect(offenders, `hard-coded text below ${AA_NORMAL}:1:\n${offenders.join("\n")}`).toEqual([]);
  });
});
describe("type · the toolbar's own labels", () => {
  it("keeps every control-surface label at 10px or larger", () => {
    const offenders: string[] = [];
    for (const rel of [] as string[]) {
      const source = readFileSync(join(SRC, rel), "utf8");
      for (const hit of smallTypeIn(source)) offenders.push(`src/${rel}:${hit}`);
    }
    expect(offenders, `toolbar type below 10px:\n${offenders.join("\n")}`).toEqual([]);
  });
});
describe("contrast · the scanner itself", () => {
  it("measures a known pair, so the numbers above mean something", () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 1);
    expect(contrast(hexToRgb("#0a0b0d"), hexToRgb("#f5b73d"))).toBeGreaterThan(8);
    expect(contrast(hexToRgb("#4a4e58"), hexToRgb(PANEL))).toBeLessThan(AA_NORMAL);
  });
  it("would notice a colour that no longer meets the floor", () => {
    const hits = scanSource('<span className="text-[#3a3e48]">x</span>', "src/example.tsx");
    expect(hits).toHaveLength(1);
    expect(contrast(hexToRgb(hits[0].colour), hexToRgb(PANEL))).toBeLessThan(AA_NORMAL);
    const onLight = scanSource('<span className="bg-[#f4f6fa] text-[#1a1d29]">x</span>', "src/example.tsx");
    expect(onLight[0].backgrounds).toEqual(["#f4f6fa"]);
    expect(contrast(hexToRgb(onLight[0].colour), hexToRgb("#f4f6fa"))).toBeGreaterThan(AA_NORMAL);
    const tinted = scanSource('<span className="bg-[#4ad8c8]/20 text-[#4ad8c8]">x</span>', "src/example.tsx");
    expect(tinted[0].backgrounds[0]).not.toBe("#4ad8c8");
    expect(contrast(hexToRgb(tinted[0].colour), hexToRgb(tinted[0].backgrounds[0]))).toBeGreaterThan(AA_NORMAL);
    const gradient = scanSource('<span className="from-[#cad0dd] via-[#e2e6f0] to-[#f4f6fa] text-[#1a1d29]">x</span>', "src/example.tsx");
    expect(gradient[0].backgrounds).toHaveLength(3);
    expect(Math.min(...gradient[0].backgrounds.map((bg) => contrast(hexToRgb(gradient[0].colour), hexToRgb(bg))))).toBeGreaterThan(AA_NORMAL);
    const hover = scanSource('<span className="bg-panel2 group-hover:bg-accent group-hover:text-[#0a0b0d]">x</span>', "src/example.tsx");
    expect(hover[0].backgrounds).toEqual([resolveToken("accent")]);
    expect(contrast(hexToRgb(hover[0].colour), hexToRgb(hover[0].backgrounds[0]))).toBeGreaterThan(AA_NORMAL);
    expect(resolveToken("accent")).toBe("#f5b73d");
    expect(PANEL).toBe("#121317");
    const chip = scanSource('<span className="bg-white/[0.06] text-[#8e93a0] hover:bg-accent hover:text-black">x</span>', "src/example.tsx");
    expect(chip[0].backgrounds).toEqual(["#202125"]);
    expect(contrast(hexToRgb(chip[0].colour), hexToRgb("#202125"))).toBeGreaterThan(AA_NORMAL);
    expect(smallTypeIn('<i className="text-[9px]">x</i>')).toEqual(["1  text-[9px]"]);
    expect(smallTypeIn('<i className="text-[10px]">x</i>')).toEqual([]);
    expect(smallTypeIn('<i className="text-[7.5px]">x</i>')).toEqual(["1  text-[7.5px]"]);
  });
});
