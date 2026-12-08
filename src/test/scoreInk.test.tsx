import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it, beforeAll, beforeEach, vi } from "vitest";
import { act, render, waitFor } from "@testing-library/react";
import React from "react";
import { SCORE_INK_FALLBACK, SCORE_INK_TOKEN, SCORE_PLATE_TOKEN, ScoreV2 } from "../components/arrangement/ScoreV2";
import { LanguageProvider } from "../i18n/LanguageContext";
import { saveSkin } from "../features/settings/skinPrefs";
const SRC = resolve(__dirname, "..");
const ROOT = resolve(SRC, "..");
const SCORE_SOURCE = readFileSync(join(SRC, "components", "arrangement", "ScoreV2.tsx"), "utf8");
const SKIN_CSS =
  readFileSync(join(SRC, "styles", "desktopTokens.css"), "utf8") +
  "\n" +
  readFileSync(join(SRC, "styles", "desktopSkins.css"), "utf8");
const SKINS = ["default", "minimal", "comic", "soviet", "sovietYears", "pixel"] as const;
const channel = (v: number) => {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
const luminance = ([r, g, b]: [number, number, number]) =>
  0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
const contrast = (a: [number, number, number], b: [number, number, number]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
function toRgb(value: string): [number, number, number] | null {
  const text = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
  if (hex) {
    const full = hex[1].length === 3 ? hex[1].split("").map((c) => c + c).join("") : hex[1];
    return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
  }
  const rgb = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(text);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  const triple = /^\s*(\d+)\s+(\d+)\s+(\d+)\s*$/.exec(text);
  return triple ? [Number(triple[1]), Number(triple[2]), Number(triple[3])] : null;
}
function skinToken(skin: string, token: string): [number, number, number] | null {
  const block =
    skin === "default"
      ? /:root\s*\{([^}]*)\}/.exec(SKIN_CSS)
      : new RegExp(`:root\\[data-skin="${skin}"\\]\\s*\\{([^}]*)\\}`).exec(SKIN_CSS);
  if (!block) return null;
  const value = new RegExp(`${token}\\s*:\\s*([^;]+);`).exec(block[1]);
  return value ? toRgb(value[1]) : null;
}
function expectedInk(skin: string): string {
  const rgb = skinToken(skin, SCORE_INK_TOKEN);
  if (!rgb) throw new Error(`${skin} does not define ${SCORE_INK_TOKEN}`);
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 1)`;
}
const SVG_NS = "http://www.w3.org/2000/svg";
vi.mock("vexflow/core", () => {
  class Renderer {
    static Backends = { SVG: 1 };
    constructor(element: HTMLElement) {
      const svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("fill", "black");
      svg.setAttribute("stroke", "black");
      element.appendChild(svg);
    }
    resize() {}
    getContext() {
      return {};
    }
  }
  class Stave {
    addClef() {
      return this;
    }
    addTimeSignature() {
      return this;
    }
    setEndBarType() {
      return this;
    }
    setContext() {
      return this;
    }
    draw() {
      return this;
    }
  }
  class StaveNote {
    constructor() {}
    getDuration() {
      return "q";
    }
    isRest() {
      return false;
    }
  }
  class Voice {
    addTickables() {
      return this;
    }
    setStrict() {
      return this;
    }
    draw() {
      return this;
    }
  }
  class Formatter {
    joinVoices() {
      return this;
    }
    format() {
      return this;
    }
  }
  return {
    Renderer,
    Stave,
    StaveNote,
    Voice,
    Formatter,
    Beam: { generateBeams: () => [] },
    Dot: { buildAndAttach: () => [] },
    Barline: { type: { END: 1 } },
    Font: { HOST_URL: "", load: () => Promise.resolve() },
  };
});
const paintedInk = (): { fill: string | null; stroke: string | null } => {
  const svg = document.querySelector("[data-testid='score-canvas'] svg");
  return { fill: svg?.getAttribute("fill") ?? null, stroke: svg?.getAttribute("stroke") ?? null };
};
const note = { pitch: 60, startBeats: 0, lengthBeats: 1, velocity: 100 };
const renderScore = () =>
  render(
    <LanguageProvider>
      <ScoreV2 notes={[note]} bars={1} width={400} />
    </LanguageProvider>
  );
beforeAll(() => {
  const style = document.createElement("style");
  style.textContent = SKIN_CSS;
  document.head.appendChild(style);
});
beforeEach(() => {
  cleanupSkin();
});
function cleanupSkin() {
  try {
    window.localStorage.setItem("groove_skin_v1", "default");
  } catch {
    /* storage may be unavailable; the default skin needs no stored value anyway */
  }
  document.documentElement.setAttribute("data-skin", "default");
}
describe("the score's ink comes from the skin", () => {
  it("names roles every skin defines, and a plate the stylesheet wraps in rgb()", () => {
    for (const skin of SKINS) {
      expect(skinToken(skin, SCORE_INK_TOKEN), `${skin} defines ${SCORE_INK_TOKEN}`).not.toBeNull();
      expect(skinToken(skin, SCORE_PLATE_TOKEN), `${skin} defines ${SCORE_PLATE_TOKEN}`).not.toBeNull();
    }
    expect(SCORE_SOURCE).toContain(`bg-[rgb(var(${SCORE_PLATE_TOKEN}))]`);
    expect(SCORE_SOURCE).toContain("export function ScoreV2");
  });
  it("clears the WCAG floor on every skin, and its fallback is a colour the default skin uses", () => {
    const failures: string[] = [];
    for (const skin of SKINS) {
      const ink = skinToken(skin, SCORE_INK_TOKEN);
      const plate = skinToken(skin, SCORE_PLATE_TOKEN);
      if (!ink || !plate) {
        failures.push(`${skin}: ${!ink ? SCORE_INK_TOKEN : SCORE_PLATE_TOKEN} missing`);
        continue;
      }
      const ratio = contrast(ink, plate);
      if (ratio < 4.5) failures.push(`${skin}: ${SCORE_INK_TOKEN} on ${SCORE_PLATE_TOKEN} = ${ratio.toFixed(2)}:1`);
    }
    expect(failures, "the stave's ink does not clear 4.5:1 (WCAG 1.4.3) on: " + failures.join(", ")).toEqual([]);
    expect(toRgb(SCORE_INK_FALLBACK), "the fallback parses as a colour").toEqual(skinToken("default", SCORE_INK_TOKEN));
  });
  it(
    "hands the renderer the skin's ink, and the next skin's after a switch",
    async () => {
      renderScore();
      await waitFor(() => expect(paintedInk().fill).toBe(expectedInk("default")), { timeout: 15000 });
      expect(paintedInk().stroke).toBe(expectedInk("default"));
      await act(async () => {
        saveSkin("minimal");
      });
      await waitFor(() => expect(paintedInk().fill).toBe(expectedInk("minimal")), { timeout: 15000 });
      expect(paintedInk().stroke).toBe(expectedInk("minimal"));
      expect(paintedInk().fill).not.toBe(expectedInk("default"));
      expect(document.documentElement.getAttribute("data-skin")).toBe("minimal");
    },
    30000
  );
});
