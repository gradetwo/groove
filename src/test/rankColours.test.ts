import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { RANK_TIERS, type TierColourRole } from "../utils/challengeAlgorithm";
import { COLOUR_TOKENS, outcomeColour, tierColour } from "../utils/rankColours";
const ROOT = resolve(__dirname, "..", "..");
const DESKTOP_TOKENS =
  readFileSync(join(ROOT, "src", "styles", "desktopTokens.css"), "utf8") +
  readFileSync(join(ROOT, "src", "styles", "desktopSkins.css"), "utf8");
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
  return null;
}
function desktopToken(skin: string, token: string): [number, number, number] | null {
  const block =
    skin === "default"
      ? /:root\s*\{([^}]*)\}/.exec(DESKTOP_TOKENS)
      : new RegExp(`:root\\[data-skin="${skin}"\\]\\s*\\{([^}]*)\\}`).exec(DESKTOP_TOKENS);
  if (!block) return null;
  const value = new RegExp(`${token}\\s*:\\s*([^;]+);`).exec(block[1]);
  if (!value) return null;
  const channels = /^\s*(\d+)\s+(\d+)\s+(\d+)\s*$/.exec(value[1]);
  return channels ? [Number(channels[1]), Number(channels[2]), Number(channels[3])] : toRgb(value[1]);
}
function phoneToken(skin: string, token: string): [number, number, number] | null {
  const file = join(ROOT, "src", "styles", "skinPalettes", `${skin}.css`);
  const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const block = new RegExp(`:root\\[data-skin="${skin}"\\]\\s*\\{([^}]*)\\}`).exec(css);
  if (!block) return null;
  const value = new RegExp(`${token}\\s*:\\s*([^;]+);`).exec(block[1]);
  return value ? toRgb(value[1]) : null;
}
const DESKTOP_SKINS = ["default", "minimal", "comic", "soviet", "sovietYears", "pixel"];
const PHONE_SKINS = ["minimal", "comic", "soviet", "sovietYears", "pixel"];
describe("challenge colours are roles, not hexes", () => {
  it("gives every tier a role from the closed set, and no tier a literal colour", () => {
    const roles = new Set<TierColourRole>(["warning", "neutral", "accent", "teal", "violet", "danger"]);
    expect(RANK_TIERS.length).toBeGreaterThanOrEqual(6);
    for (const tier of RANK_TIERS) {
      expect(roles.has(tier.colourRole), `${tier.id} has role ${tier.colourRole}`).toBe(true);
      expect(tier).not.toHaveProperty("color");
      expect(tier).not.toHaveProperty("borderColor");
    }
    expect(new Set(RANK_TIERS.map((t) => t.colourRole)).size).toBe(6);
  });
  it("answers every role with a variable on both surfaces", () => {
    for (const tier of RANK_TIERS) {
      expect(tierColour(tier.colourRole, "phone")).toMatch(/^var\(--m-[a-z0-9-]+\)$/);
      expect(tierColour(tier.colourRole, "desktop")).toMatch(/^var\(--d-[a-z0-9-]+\)$/);
    }
    expect(outcomeColour("right", "phone")).toBe("var(--m-green)");
    expect(outcomeColour("wrong", "phone")).toBe("var(--m-red)");
    expect(outcomeColour("right", "desktop")).toBe("var(--d-success)");
    expect(outcomeColour("wrong", "desktop")).toBe("var(--d-danger)");
  });
  it("names tokens that both stylesheets actually define", () => {
    for (const surface of ["phone", "desktop"] as const) {
      const unknown = COLOUR_TOKENS[surface].filter((token) => {
        if (surface === "desktop") return !DESKTOP_TOKENS.includes(`${token}:`);
        return !PHONE_SKINS.every((skin) => phoneToken(skin, token) !== null);
      });
      expect(unknown, `${surface} roles name tokens no stylesheet defines`).toEqual([]);
    }
  });
  it("keeps every role readable on every skin of both surfaces", () => {
    const failures: string[] = [];
    for (const skin of DESKTOP_SKINS) {
      const panel = desktopToken(skin, "--d-panel");
      if (!panel) {
        failures.push(`${skin}: no --d-panel`);
        continue;
      }
      for (const role of new Set(RANK_TIERS.map((t) => t.colourRole))) {
        const token = tierColour(role, "desktop").slice(4, -1);
        const colour = desktopToken(skin, token);
        if (!colour) {
          failures.push(`${skin}: ${role} → ${token} missing`);
          continue;
        }
        const ratio = contrast(colour, panel);
        if (ratio < 4.5) failures.push(`${skin}: ${role} (${token}) on panel = ${ratio.toFixed(2)}:1`);
      }
    }
    for (const skin of PHONE_SKINS) {
      const panel = phoneToken(skin, "--m-card");
      if (!panel) {
        failures.push(`${skin} (phone): no --m-card`);
        continue;
      }
      for (const role of new Set(RANK_TIERS.map((t) => t.colourRole))) {
        const token = tierColour(role, "phone").slice(4, -1);
        const colour = phoneToken(skin, token);
        if (!colour) {
          failures.push(`${skin} (phone): ${role} → ${token} missing`);
          continue;
        }
        const ratio = contrast(colour, panel);
        if (ratio < 4.5) failures.push(`${skin} (phone): ${role} (${token}) on card = ${ratio.toFixed(2)}:1`);
      }
    }
    expect(failures).toEqual([]);
  });
});
