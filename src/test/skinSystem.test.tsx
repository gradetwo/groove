import { describe, it, expect, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { render } from "@testing-library/react";
import { LanguageProvider } from "../i18n/LanguageContext";
import { DICTIONARY } from "../i18n/locales";
import { SKINS, DEFAULT_SKIN } from "../data/skins";
import { SKIN_STORAGE_KEY, SKIN_CHANGED_EVENT, loadSkin, saveSkin, normaliseSkin } from "../features/settings/skinPrefs";
import { applyStoredSkin, useSkin, SKIN_ATTRIBUTE } from "../hooks/useSkin";
const STYLED_SKINS = ["minimal", "comic", "soviet", "sovietYears", "pixel"] as const;
const SKIN_CSS_DIR = path.join(process.cwd(), "src", "styles", "skinPalettes");
const REQUIRED_TOKENS = ["--m-bg", "--m-card", "--m-card-2", "--m-line", "--m-line-2", "--m-ink", "--m-ink-2", "--m-ink-3", "--m-on-gold", "--m-gold", "--m-gold-hi", "--m-gold-rgb"];
describe("skin catalogue", () => {
  it("ships the skins the user asked for, default first", () => {
    expect(SKINS.map((skin) => skin.id)).toEqual(["default", "minimal", "comic", "soviet", "sovietYears", "pixel"]);
    expect(DEFAULT_SKIN).toBe("default");
  });
  it("gives every skin its own preview, so the picker can tell them apart before applying one", () => {
    const previews = SKINS.map((skin) => `${skin.preview.ground}|${skin.preview.ink}|${skin.preview.accent}`);
    expect(new Set(previews).size).toBe(SKINS.length);
    for (const skin of SKINS) {
      expect(skin.preview.accent).not.toBe(skin.preview.ground);
    }
  });
  it("names and describes every skin in both languages", () => {
    for (const skin of SKINS) {
      for (const key of [skin.nameKey, skin.blurbKey]) {
        const entry = (DICTIONARY as Record<string, { en?: string; zh?: string }>)[key];
        expect(entry, `missing dictionary entry ${key}`).toBeTruthy();
        expect(entry.en ?? "", `${key}.en`).not.toBe("");
        expect(entry.zh ?? "", `${key}.zh`).not.toBe("");
      }
    }
  });
});
describe("skin preference", () => {
  beforeEach(() => {
    localStorage.clear();
  });
  it("defaults to the default skin and repairs anything unrecognised", () => {
    expect(loadSkin()).toBe("default");
    expect(normaliseSkin("comic")).toBe("comic");
    expect(normaliseSkin("windows-95")).toBe("default");
    expect(normaliseSkin(null)).toBe("default");
    localStorage.setItem(SKIN_STORAGE_KEY, "soviet");
    expect(loadSkin()).toBe("soviet");
  });
  it("persists the choice and announces it, so every subscriber can re-read it", () => {
    const heard = vi.fn();
    window.addEventListener(SKIN_CHANGED_EVENT, heard);
    saveSkin("pixel");
    expect(localStorage.getItem(SKIN_STORAGE_KEY)).toBe("pixel");
    expect(heard).toHaveBeenCalledTimes(1);
    window.removeEventListener(SKIN_CHANGED_EVENT, heard);
    saveSkin("nope" as never);
    expect(localStorage.getItem(SKIN_STORAGE_KEY)).toBe("default");
  });
  it("survives storage being unavailable", () => {
    const spy = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("private mode");
    });
    expect(loadSkin()).toBe("default");
    spy.mockRestore();
  });
  it("applies the stored skin before the first render", () => {
    localStorage.setItem(SKIN_STORAGE_KEY, "comic");
    const root = document.createElement("div");
    expect(applyStoredSkin(root)).toBe("comic");
    expect(root.getAttribute(SKIN_ATTRIBUTE)).toBe("comic");
  });
});
describe("skin preference · the hook", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute(SKIN_ATTRIBUTE);
  });
  it("exposes the control through the hook without a second source of truth", () => {
    const seen: string[] = [];
    const Probe = () => {
      const { skin } = useSkin();
      seen.push(skin);
      return null;
    };
    render(
      <LanguageProvider>
        <Probe />
      </LanguageProvider>
    );
    expect(seen.at(-1)).toBe("default");
  });
});
describe("skin stylesheets", () => {
  const read = (id: string) => fs.readFileSync(path.join(SKIN_CSS_DIR, `${id}.css`), "utf8");
  const code = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
  const splitSelectors = (prelude: string): string[] => {
    const out: string[] = [];
    let depth = 0;
    let quote: string | null = null;
    let buffer = "";
    for (const char of prelude) {
      if (quote) {
        buffer += char;
        if (char === quote) quote = null;
        continue;
      }
      if (char === '"' || char === "'") {
        quote = char;
        buffer += char;
        continue;
      }
      if (char === "[" || char === "(") depth += 1;
      if (char === "]" || char === ")") depth = Math.max(0, depth - 1);
      if (char === "," && depth === 0) {
        out.push(buffer.trim());
        buffer = "";
        continue;
      }
      buffer += char;
    }
    if (buffer.trim()) out.push(buffer.trim());
    return out.filter(Boolean);
  };
  it("ships one palette source per styled skin, and the generator derives the desktop from it", () => {
    const generated = fs.readFileSync(path.join(process.cwd(), "src", "styles", "desktopSkins.css"), "utf8");
    for (const id of STYLED_SKINS) {
      expect(fs.existsSync(path.join(SKIN_CSS_DIR, `${id}.css`)), `${id}.css`).toBe(true);
      expect(generated, `${id} was not derived from its palette source`).toContain(
        `derived from \`src/styles/skinPalettes/${id}.css\``
      );
    }
  });
  it("scopes every rule to its own data-skin, so no skin can leak into another", () => {
    for (const id of STYLED_SKINS) {
      const css = read(id);
      expect(css, `${id} is not scoped`).toContain(`:root[data-skin="${id}"]`);
      const withoutComments = code(css);
      const preludes: string[] = [];
      let buffer = "";
      for (const char of withoutComments) {
        if (char === "{") {
          preludes.push(buffer.trim());
          buffer = "";
        } else if (char === "}") {
          buffer = "";
        } else {
          buffer += char;
        }
      }
      expect(preludes.length, `${id} has no rules`).toBeGreaterThan(0);
      for (const prelude of preludes) {
        if (!prelude || prelude.startsWith("@")) continue;
        for (const selector of splitSelectors(prelude)) {
          expect(selector, `${id}: unscoped selector "${selector}"`).toContain(`:root[data-skin="${id}"]`);
        }
      }
    }
  });
  it("defines the whole token set a skin needs", () => {
    for (const id of STYLED_SKINS) {
      const css = read(id);
      const missing = REQUIRED_TOKENS.filter((token) => !new RegExp(`${token}\\s*:`).test(css));
      expect(missing, `${id} does not define ${missing.join(", ")}`).toEqual([]);
      const rgb = css.match(/--m-gold-rgb:\s*([^;]+);/)?.[1]?.trim() ?? "";
      expect(rgb.split(/\s+/).length, `${id}: --m-gold-rgb must be "R G B"`).toBe(3);
      for (const channel of rgb.split(/\s+/)) {
        expect(Number.isFinite(Number(channel)), `${id}: --m-gold-rgb channel "${channel}"`).toBe(true);
      }
    }
  });
  it("plays by the shell's rules: no !important, no external assets, no font faces", () => {
    for (const id of STYLED_SKINS) {
      const withoutComments = code(read(id));
      expect(withoutComments, `${id}: !important`).not.toContain("!important");
      const externalUrls = [...withoutComments.matchAll(/url\(\s*["']?([^"')]+)/g)]
        .map((match) => match[1].trim())
        .filter((target) => !target.startsWith("data:") && !target.startsWith("#"));
      expect(externalUrls, `${id} loads an external asset`).toEqual([]);
      expect(withoutComments, `${id}: @font-face`).not.toContain("@font-face");
      expect(withoutComments, `${id}: @import`).not.toContain("@import");
      const GEOMETRY = /(?:^|[\s;{])(width|height|padding|margin|gap|display|order|visibility)(-[a-z-]+)?\s*:/;
      const geometry = withoutComments.match(GEOMETRY);
      expect(geometry?.[0] ?? "", `${id} changes geometry`).toBe("");
      const blocks = [...withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
      expect(blocks.length, `${id} has no readable rules`).toBeGreaterThan(0);
      for (const [, selector, body] of blocks) {
        if (!/position\s*:\s*(absolute|fixed)/.test(body)) continue;
        expect(body, `${id}: ${selector.trim()} is positioned but not click-through`).toMatch(
          /pointer-events\s*:\s*none/
        );
      }
    }
  });
  it("uses the display faces the app loads, and falls back for CJK", () => {
    const expected: Record<string, string> = { comic: '"Bangers"', soviet: '"Russo One"', pixel: '"Press Start 2P"' };
    const html = fs.readFileSync(path.join(process.cwd(), "index.html"), "utf8");
    for (const [id, family] of Object.entries(expected)) {
      expect(read(id), `${id} does not use ${family}`).toContain(family);
      expect(html, `${family} is not in the font link`).toContain(family.replace(/"/g, "").replace(/ /g, "+"));
    }
  });
});
