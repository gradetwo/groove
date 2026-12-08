#!/usr/bin/env node
import sharedLiteralRoles from "../src/data/skinLiteralRoles.json" with { type: "json" };
import fs from "node:fs";
import path from "node:path";
const ROOT = process.cwd();
const OUT_TOKENS = path.join(ROOT, "src", "styles", "desktopTokens.css");
const OUT = path.join(ROOT, "src", "styles", "desktopSkins.css");
const CHECK = process.argv.includes("--check");
const SKINS = ["default", "minimal", "comic", "soviet", "sovietYears", "pixel"];
const hexToRgb = (hex) => {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
};
const parseColourChannels = (value) => {
  const text = String(value).trim();
  const rgbMatch = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
  if (rgbMatch) {
    const channels = [rgbMatch[1], rgbMatch[2], rgbMatch[3]].map((part) => Math.round(Number(part)));
    if (channels.every((channel) => Number.isFinite(channel))) return channels;
  }
  if (/^#[0-9a-f]{3}$|^#[0-9a-f]{6}$/i.test(text)) {
    const channels = hexToRgb(text);
    if (channels.every((channel) => Number.isFinite(channel))) return channels;
  }
  throw new Error(
    `desktop_skins: "${text}" is not a colour this generator can read — a NaN channel would be written into the sheet silently, which is how two skins shipped an invalid --d-line`
  );
};
const rgbToHex = ([r, g, b]) =>
  "#" + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
const luminance = ([r, g, b]) => {
  const ch = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
};
const isLight = (hex) => luminance(hexToRgb(hex)) > 0.5;
const ensureContrast = (hex, ground, floor) => {
  const target = isLight(ground) ? 0 : 255;
  const [startHi, startLo] = [luminance(hexToRgb(hex)), luminance(hexToRgb(ground))].sort((x, y) => y - x);
  if ((startHi + 0.05) / (startLo + 0.05) >= floor) return hex;
  let [r, g, b] = hexToRgb(hex);
  for (let step = 0; step < 40; step += 1) {
    const mix = (v) => v + (target - v) * 0.06;
    [r, g, b] = [mix(r), mix(g), mix(b)];
    const candidate = rgbToHex([r, g, b]);
    const [a, c] = [luminance(hexToRgb(candidate)), luminance(hexToRgb(ground))].sort((x, y) => y - x);
    if ((a + 0.05) / (c + 0.05) >= floor) return candidate;
  }
  return rgbToHex([r, g, b]);
};
const tintGrounds = (base, panel, steps = [0, 0.1, 0.2, 0.3]) =>
  steps.map((amount) => rgbToHex(overHex({ rgb: hexToRgb(base), a: amount }, hexToRgb(panel))));
function overHex(fg, bg) {
  return [0, 1, 2].map((i) => Math.round(fg.rgb[i] * fg.a + bg[i] * (1 - fg.a)));
}
const bestInkFor = (base, grounds, floor, options = {}) => {
  const [br, bg, bb] = hexToRgb(base);
  const luminanceOf = (hex) => luminance(hexToRgb(hex));
  const worst = (hex) => {
    const value = luminanceOf(hex);
    return grounds.reduce((min, ground) => {
      const other = luminanceOf(ground);
      const [hi, lo] = value > other ? [value, other] : [other, value];
      return Math.min(min, (hi + 0.05) / (lo + 0.05));
    }, Infinity);
  };
  if (worst(base) >= floor) return base;
  const step = options.step ?? 0.02;
  let fallback = base;
  let fallbackScore = worst(base);
  for (let t = step; t <= 1.0001; t += step) {
    for (const target of [0, 255]) {
      const candidate = rgbToHex([br, bg, bb].map((v) => v + (target - v) * t));
      const score = worst(candidate);
      if (score >= floor) return candidate;
      if (score > fallbackScore) {
        fallback = candidate;
        fallbackScore = score;
      }
    }
  }
  return fallback;
};
const BREAKPOINTS = { sm: 640, md: 768, lg: 1024, xl: 1280, "2xl": 1536 };
const PSEUDO_ELEMENTS = new Set(["selection", "placeholder", "before", "after", "marker", "file", "first-line"]);
const PSEUDO_VARIANTS = new Set(["hover", "focus", "focus-visible", "focus-within", "active", "disabled", "checked", "first", "last", "odd", "even", "visited", "target", "placeholder-shown"]);
function variantSelector(variant, baseSelector) {
  const media = [];
  let prefix = "";
  for (const part of variant.split(":").filter(Boolean)) {
    if (PSEUDO_ELEMENTS.has(part)) {
      baseSelector += `::${part}`;
      continue;
    }
    if (PSEUDO_VARIANTS.has(part)) {
      baseSelector += `:${part}`;
      continue;
    }
    if (BREAKPOINTS[part]) {
      media.push(`(min-width: ${BREAKPOINTS[part]}px)`);
      continue;
    }
    if (part.startsWith("group-")) {
      const state = part.slice("group-".length);
      if (!PSEUDO_VARIANTS.has(state)) return null;
      prefix += `.group:${state} `;
      continue;
    }
    if (part.startsWith("peer-")) {
      const state = part.slice("peer-".length);
      if (!PSEUDO_VARIANTS.has(state)) return null;
      prefix += `.peer:${state} ~ `;
      continue;
    }
    if (part.startsWith("aria-")) {
      baseSelector += `[aria-${part.slice(5)}="true"]`;
      continue;
    }
    const dataMatch = /^data-\[(.+?)=["']?(.+?)["']?\]$/.exec(part);
    if (dataMatch) {
      baseSelector += `[data-${dataMatch[1]}="${dataMatch[2]}"]`;
      continue;
    }
    if (part.startsWith("data-")) {
      baseSelector += `[${part}]`;
      continue;
    }
    return null;
  }
  return { selector: `${prefix}${baseSelector}`, media };
}
const mediaBuckets = new Map();
function pushRule(rules, selector, body, media = []) {
  if (!media.length) {
    rules.push(`${selector} { ${body} }`);
    return;
  }
  const key = media.join(" and ");
  if (!mediaBuckets.has(key)) mediaBuckets.set(key, []);
  mediaBuckets.get(key).push(`${selector} { ${body} }`);
}
const skippedVariants = new Map();
const CHIP_TINTS = [0, 0.08, 0.15, 0.2];
const ensureTextOn = (fill, text, floor) => {
  const target = isLight(text) ? 0 : 255;
  let [r, g, b] = hexToRgb(fill);
  for (let step = 0; step < 20; step += 1) {
    const candidate = rgbToHex([r, g, b]);
    const [hi, lo] = [luminance(hexToRgb(candidate)), luminance(hexToRgb(text))].sort((x, y) => y - x);
    if ((hi + 0.05) / (lo + 0.05) >= floor) return candidate;
    const mix = (v) => v + (target - v) * 0.12;
    [r, g, b] = [mix(r), mix(g), mix(b)];
  }
  return rgbToHex([r, g, b]);
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const readableStep = (hex, ground, amount) => {
  const groundIsLight = isLight(ground);
  const [r, g, b] = hexToRgb(hex);
  const target = groundIsLight ? 0 : 255;
  const mix = (v) => v + (target - v) * amount;
  return rgbToHex([mix(r), mix(g), mix(b)]);
};
const step = (hex, amount) => {
  const [r, g, b] = hexToRgb(hex);
  const target = isLight(hex) ? 0 : 255;
  const mix = (v) => v + (target - v) * amount;
  return rgbToHex([mix(r), mix(g), mix(b)]);
};
const alpha = (hex, a) => `rgb(${hexToRgb(hex).join(" ")} / ${a})`;
function skinPalette(skin) {
  const file = path.join(ROOT, "src", "styles", "skinPalettes", `${skin}.css`);
  const css = fs.readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const block = new RegExp(`:root\\[data-skin="${skin}"\\]\\s*\\{([^}]*)\\}`).exec(css);
  if (!block) throw new Error(`${skin}.css: no base token block`);
  const read = (token) => {
    const m = new RegExp(`${token}\\s*:\\s*([^;]+);`).exec(block[1]);
    if (!m) throw new Error(`${skin}.css: missing ${token}`);
    return m[1].trim();
  };
  return {
    bg: read("--m-bg"),
    card: read("--m-card"),
    card2: read("--m-card-2"),
    line: read("--m-line"),
    line2: read("--m-line-2"),
    ink: read("--m-ink"),
    ink2: read("--m-ink-2"),
    ink3: read("--m-ink-3"),
    gold: read("--m-gold"),
    warning: (() => {
      try {
        return read("--m-warning");
      } catch {
        return null;
      }
    })(),
    goldHi: read("--m-gold-hi"),
    teal: read("--m-teal"),
    red: read("--m-red"),
    green: read("--m-green"),
    violet: read("--m-violet"),
  };
}
const DEFAULT_SKIN = {
  bg: "#0a0b0d",
  panel: "#121317",
  panel2: "#0d0e12",
  surface: "#1a1c22",
  line: "#23262d",
  lineStrong: "#393d46",
  ink: "#e9e7e0",
  ink2: "#b9b7b0",
  ink3: "#8b8f99",
  accent: "#f5b73d",
  surfacePale: "#f3f1eb",
  surfacePale2: "#e2dfd5",
  inkOnPale: "#3f3f46",
  onAccent: "#0b0b0d",
  accentInk: "#f5b73d",
  danger: "#ff5964",
  success: "#7ee787",
  warning: "#f59e0b",
  track: { kick: "#ff5964", snare: "#ffb65c", hat: "#45e0c9", perc: "#c8e06a", bass: "#ff8a5c", chord: "#f06ec4", lead: "#7ee787", fx: "#9aa5ce" },
  cat: { electronic: "#4ad8c8", rock: "#ff5964", hiphop: "#f5b73d", jazz: "#9aa5ce", pop: "#f06ec4", latin: "#c8e06a" },
};
const HUE_OVERRIDES = {
  track: {
    default: { kick: "#ff5964", snare: "#ffb65c", hat: "#45e0c9", perc: "#c8e06a", bass: "#7c6cf0", chord: "#f06ec4", lead: "#7ee787", fx: "#9aa5ce" },
    minimal: { kick: "#d4293a", snare: "#c25a00", hat: "#0f766e", perc: "#5c7c0f", bass: "#4a3ac9", chord: "#b0248a", lead: "#157f3d", fx: "#5b6472" },
    comic: { kick: "#e23b2e", snare: "#f08a1e", hat: "#1f9aa8", perc: "#86b32a", bass: "#6b46c1", chord: "#d43f8d", lead: "#2e9e4f", fx: "#6b625c" },
    soviet: { kick: "#b8503a", snare: "#c9a227", hat: "#8fb3ac", perc: "#9dbba5", bass: "#8e93b8", chord: "#c07b72", lead: "#a8c48a", fx: "#7e8794" },
    sovietYears: { kick: "#9e0b22", snare: "#a8681a", hat: "#1f5f6b", perc: "#4a6b2a", bass: "#3b3f6b", chord: "#8e2b62", lead: "#2f6b3a", fx: "#56514a" },
    pixel: { kick: "#ff4d6d", snare: "#ffa23f", hat: "#5bc8ff", perc: "#7bff6b", bass: "#b06bff", chord: "#ff6bd6", lead: "#ffd23f", fx: "#8a8fb0" },
  },
  minimal: {
    // (the lane palette moved to `track` above; this stays the home of the non-lane hue overrides)
  },
  comic: {},
  soviet: {},
  sovietYears: {},
  pixel: {},
};
function palette(skin) {
  if (skin === "default") {
    const trackOn = Object.fromEntries(
      Object.entries(DEFAULT_SKIN.track).map(([lane, hex]) => [lane, contrast(hexToRgb(DEFAULT_SKIN.ink), hexToRgb(hex)) >= contrast(hexToRgb("#ffffff"), hexToRgb(hex)) ? DEFAULT_SKIN.ink : "#ffffff"])
    );
    return { ...DEFAULT_SKIN, trackOn, hue: DEFAULT_SKIN };
  }
  const p = skinPalette(skin);
  const light = isLight(p.bg);
  return {
    bg: p.bg,
    panel: p.card,
    panel2: p.card2,
    surface: step(p.card, 0.06),
    line: p.line,
    lineStrong: p.line2,
    ink: p.ink,
    ink2: p.ink2,
    ink3: p.ink3,
    accent: p.gold,
    danger: bestInkFor(p.red, [p.card, p.card2, ...tintGrounds(p.red, p.card, CHIP_TINTS.filter((t) => t > 0))], 4.5),
    success: bestInkFor(p.green, [p.card, p.card2, ...tintGrounds(p.green, p.card, CHIP_TINTS.filter((t) => t > 0))], 4.5),
    warning: bestInkFor(
      p.warning ?? readableStep(p.gold, p.card, light ? 0.35 : 0.2),
      [
        p.card,
        p.card2,
        ...tintGrounds(p.warning ?? p.gold, p.card, CHIP_TINTS.filter((t) => t > 0)),
      ],
      4.5
    ),
    surfacePale: light ? step(p.card, -0.05) : step(p.card, 0.82),
    surfacePale2: light ? step(p.card, -0.11) : step(p.card, 0.66),
    inkOnPale: readableStep("#808080", light ? step(p.card, -0.05) : step(p.card, 0.82), 0.95),
    onAccent:
      contrast(hexToRgb("#0b0b0d"), hexToRgb(p.gold)) >= contrast(hexToRgb("#fafafa"), hexToRgb(p.gold))
        ? "#0b0b0d"
        : "#fafafa",
    accentInk: bestInkFor(
      p.gold,
      [
        p.card,
        p.card2,
        step(p.card, 0.06),
        ...tintGrounds(p.gold, p.card, CHIP_TINTS.filter((t) => t > 0)),
        ...tintGrounds(p.gold, p.card2, CHIP_TINTS.filter((t) => t > 0)),
      ],
      4.5
    ),
    track: { ...(HUE_OVERRIDES.track[skin] ?? HUE_OVERRIDES.track.default) },
    trackOn: Object.fromEntries(
      Object.entries(HUE_OVERRIDES.track[skin] ?? HUE_OVERRIDES.track.default).map(([lane, hex]) => [lane, contrast(hexToRgb(p.ink), hexToRgb(hex)) >= contrast(hexToRgb("#ffffff"), hexToRgb(hex)) ? p.ink : "#ffffff"])
    ),
    cat: { electronic: p.teal, rock: p.red, hiphop: p.gold, jazz: p.violet, pop: readableStep(p.gold, p.card, light ? 0.25 : 0.3), latin: p.green, ...(HUE_OVERRIDES[skin]?.cat ?? {}) },
  };
}
const LITERAL_ROLES = sharedLiteralRoles.literals;
const SURFACE_ROLES = new Set([
  "bg", "panel", "panel2", "surface", "surfacePale", "surfacePale2",
  "onAccent", "accent", "accentSoft", "danger", "success", "warning",
  "trackKick", "trackSnare", "trackHat", "trackPerc", "trackBass", "trackChord", "trackLead", "trackFx",
  "catElectronic", "catRock", "catHiphop", "catJazz", "catPop", "catLatin",
]);
const LINE_ROLES = new Set(["line", "lineStrong"]);
const INK_ROLES = new Set([
  "ink", "ink2", "ink3", "inkOnPale", "accent", "accentSoft", "danger", "success", "warning",
  "trackKickInk", "trackSnareInk", "trackHatInk", "trackPercInk", "trackBassInk", "trackChordInk",
  "trackLeadInk", "trackFxInk",
  "catElectronic", "catRock", "catHiphop", "catJazz", "catPop", "catLatin",
]);
const LINE_PREFIXES = new Set(["border", "ring", "outline", "divide"]);
const rolesFor = (prefix) => {
  if (prefix === "text" || prefix === "decoration" || prefix === "caret") return INK_ROLES;
  if (LINE_PREFIXES.has(prefix)) return new Set([...SURFACE_ROLES, ...LINE_ROLES]);
  return SURFACE_ROLES;
};
function nearestRole(hex, roles, allowed) {
  const [r, g, b] = hexToRgb(hex);
  const channel = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  let best = null;
  let bestDistance = Infinity;
  for (const [role, roleHex] of Object.entries(roles)) {
    if (allowed && !allowed.has(role)) continue;
    const [rr, rg, rb] = hexToRgb(roleHex);
    const distance =
      2 * (r - rr) ** 2 + 4 * (g - rg) ** 2 + 3 * (b - rb) ** 2 + 900 * (channel(r) - channel(rr)) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = role;
    }
  }
  return best;
}
function allLiterals() {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!/node_modules|test|__tests__/.test(entry.name)) walk(rel);
      } else if (/\.tsx?$/.test(entry.name)) files.push(rel);
    }
  };
  for (const dir of ["src/components", "src/views", "src/features", "src/ui"]) walk(dir);
  files.push("src/App.tsx");
  const map = new Map();
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    const re =
      /(?:^|[\s"'])((?:[a-z-]+:)*)(bg|text|border|from|to|via|ring|shadow|fill|stroke|decoration|divide|outline|accent|caret)-\[(#[0-9a-fA-F]{3,8})\](?:\/(\d{1,3}))?/g;
    for (const match of text.matchAll(re)) {
      const [, variant, prefix, hex, opacity] = match;
      const key = hex.toLowerCase();
      if (!map.has(key)) map.set(key, new Set());
      map.get(key).add(`${variant}|${prefix}|${opacity ?? ""}`);
    }
  }
  return map;
}
const NAMED_FAMILIES = {
  indigo: "accent", purple: "accent", violet: "accent", blue: "accent", sky: "accent",
  cyan: "accent", fuchsia: "accent", pink: "accent", teal: "success", emerald: "success",
  green: "success", lime: "success", red: "danger", rose: "danger",
  amber: "warning", yellow: "warning", orange: "warning",
};
function collectSignalFills(literalRoles) {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!/node_modules|test|__tests__/.test(entry.name)) walk(rel);
      } else if (/\.tsx?$/.test(entry.name)) files.push(rel);
    }
  };
  for (const dir of ["src/components", "src/views", "src/features", "src/ui"]) walk(dir);
  files.push("src/App.tsx");
  const SIGNAL_ROLE = /^(accent|accentSoft|danger|success|warning|track|cat)/;
  const fills = new Set();
  const litRe = /(?:^|[\s"'`])((?:[a-z-]+:)*)(bg|from|via|to)-(\[#[0-9a-fA-F]{3,8}\]|[a-z]+-[0-9]{2,3})(?:\/(\d{1,3}))?/g;
  const ownRe = /(?:^|[\s"'`])((?:[a-z-]+:)*)(bg|from|via|to)-(accent|accentSoft|danger|success|warning|track-[a-z]+|cat-[a-z]+)(?:\/(\d{1,3}))?/g;
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    for (const match of text.matchAll(litRe)) {
      const value = match[3];
      const literal = value.startsWith("[#") ? value.slice(1, -1).toLowerCase() : null;
      const role = literal ? literalRoles[literal] : NAMED_FAMILIES[value.split("-")[0]];
      if (!role || !SIGNAL_ROLE.test(role)) continue;
      fills.add(`${match[1]}${match[2]}-${value}${match[4] ? `/${match[4]}` : ""}`);
    }
    for (const match of text.matchAll(ownRe)) {
      fills.add(`${match[1]}${match[2]}-${match[3]}${match[4] ? `/${match[4]}` : ""}`);
    }
  }
  return fills;
}
function namedPaletteUses() {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!/node_modules|test|__tests__/.test(entry.name)) walk(rel);
      } else if (/\.tsx?$/.test(entry.name)) files.push(rel);
    }
  };
  for (const dir of ["src/components", "src/views", "src/features", "src/ui"]) walk(dir);
  files.push("src/App.tsx");
  const uses = new Set();
  for (const file of files) {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    const re =
      /(?:^|[\s"'])((?:[a-z-]+:)*)(bg|text|border|from|to|via|ring|shadow|fill|stroke|decoration|outline|accent|caret)-(indigo|purple|violet|blue|sky|cyan|fuchsia|pink|teal|emerald|green|lime|red|rose|amber|yellow|orange)-([0-9]{2,3})(?:\/(\d{1,3}))?/g;
    for (const match of text.matchAll(re)) {
      uses.add(`${match[1]}|${match[2]}|${match[3]}|${match[5] ?? ""}|${match[4]}`);
    }
  }
  return [...uses].sort();
}
const GREY_BANDS = { bg: { dark: "panel2", mid: "surface", light: "surface" }, border: { all: "line", strong: "lineStrong" }, text: { bright: "ink", mid: "ink3", deep: "ink2" } };
const GREY_FAMILIES = ["neutral", "zinc", "slate", "gray", "stone"];
const GREY_SHADES = ["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"];
function greyRole(prefix, shade) {
  const n = Number(shade);
  if (prefix === "bg") {
    if (n >= 700) return "panel2";
    if (n >= 400) return "surface";
    return "surface";
  }
  if (prefix === "border") return n >= 400 ? "lineStrong" : "line";
  if (prefix === "text") {
    if (n <= 300) return "ink";
    if (n <= 500) return "ink3";
    return "inkOnPale";
  }
  return null;
}
function roleHexes() {
  const p = DEFAULT_SKIN;
  return {
    bg: p.bg,
    panel: p.panel,
    panel2: p.panel2,
    surface: p.surface,
    line: p.line,
    lineStrong: p.lineStrong,
    ink: p.ink,
    ink2: p.ink2,
    ink3: p.ink3,
    accent: p.accent,
    accentSoft: p.accentSoft ?? p.accent,
    warning: p.warning,
    danger: p.danger,
    success: p.success,
    trackKick: p.track.kick,
    trackSnare: p.track.snare,
    trackHat: p.track.hat,
    trackPerc: p.track.perc,
    trackBass: p.track.bass,
    trackChord: p.track.chord,
    trackLead: p.track.lead,
    trackFx: p.track.fx,
    catElectronic: p.cat.electronic,
    catRock: p.cat.rock,
    catHiphop: p.cat.hiphop,
    catJazz: p.cat.jazz,
    catPop: p.cat.pop,
    catLatin: p.cat.latin,
  };
}
const ROLE_TOKEN = {
  bg: "--d-bg",
  panel: "--d-panel",
  panel2: "--d-panel2",
  surface: "--d-surface",
  line: "--d-line",
  lineStrong: "--d-line-strong",
  ink: "--d-ink",
  ink2: "--d-ink-2",
  ink3: "--d-ink-3",
  accent: "--d-accent",
  accentSoft: "--d-accent-soft",
  surfacePale: "--d-surface-pale",
  surfacePale2: "--d-surface-pale-2",
  inkOnPale: "--d-ink-on-pale",
  onAccent: "--d-on-accent",
  accentInk: "--d-accent-ink",
  warning: "--d-warning",
  danger: "--d-danger",
  success: "--d-success",
  trackKick: "--d-track-kick",
  trackSnare: "--d-track-snare",
  trackHat: "--d-track-hat",
  trackPerc: "--d-track-perc",
  trackBass: "--d-track-bass",
  trackChord: "--d-track-chord",
  trackLead: "--d-track-lead",
  trackFx: "--d-track-fx",
  trackKickOn: "--d-track-kick-on",
  trackSnareOn: "--d-track-snare-on",
  trackHatOn: "--d-track-hat-on",
  trackPercOn: "--d-track-perc-on",
  trackBassOn: "--d-track-bass-on",
  trackChordOn: "--d-track-chord-on",
  trackLeadOn: "--d-track-lead-on",
  trackFxOn: "--d-track-fx-on",
  trackKickInk: "--d-track-kick-ink",
  trackSnareInk: "--d-track-snare-ink",
  trackHatInk: "--d-track-hat-ink",
  trackPercInk: "--d-track-perc-ink",
  trackBassInk: "--d-track-bass-ink",
  trackChordInk: "--d-track-chord-ink",
  trackLeadInk: "--d-track-lead-ink",
  trackFxInk: "--d-track-fx-ink",
  catElectronic: "--d-cat-electronic",
  catRock: "--d-cat-rock",
  catHiphop: "--d-cat-hiphop",
  catJazz: "--d-cat-jazz",
  catPop: "--d-cat-pop",
  catLatin: "--d-cat-latin",
};
const channels = (colour) => parseColourChannels(colour).join(" ");
function tokenRecord(skin) {
  const p = palette(skin);
  const light = isLight(p.bg);
  return {
    "--d-bg": channels(p.bg),
    "--d-panel": channels(p.panel),
    "--d-panel2": channels(p.panel2),
    "--d-surface": channels(p.surface),
    "--d-line": channels(p.line),
    "--d-line-strong": channels(p.lineStrong),
    "--d-ink": channels(p.ink),
    "--d-ink-2": channels(p.ink2),
    "--d-ink-3": channels(ensureContrast(p.ink3, p.surface, 4.5)),
    "--d-surface-pale": channels(p.surfacePale),
    "--d-surface-pale-2": channels(p.surfacePale2),
    "--d-ink-on-pale": channels(p.inkOnPale),
    "--d-on-accent": channels(p.onAccent),
    "--d-accent-ink": channels(p.accentInk),
    "--d-accent": channels(p.accent),
    "--d-accent-hover": channels(step(p.accent, light ? 0.18 : 0.14)),
    "--d-accent-soft": channels(readableStep(p.accent, p.panel, light ? 0.45 : 0.3)),
    "--d-accent-glow": alpha(p.accent, 0.2),
    ...Object.fromEntries(
      Object.entries(p.track).flatMap(([lane, hex]) => [
        [`--d-track-${lane}`, channels(hex)],
        [
          `--d-track-${lane}-ink`,
          channels(bestInkFor(readableStep(hex, p.panel, light ? 0.75 : 0.55), tintGrounds(hex, p.panel, CHIP_TINTS), 4.5)),
        ],
        [`--d-track-${lane}-on`, channels(p.trackOn[lane])],
      ])
    ),
    "--d-danger": channels(p.danger),
    "--d-success": channels(p.success),
    "--d-warning": channels(p.warning),
    "--d-track-kick": channels(p.track.kick),
    "--d-track-snare": channels(p.track.snare),
    "--d-track-hat": channels(p.track.hat),
    "--d-track-perc": channels(p.track.perc),
    "--d-track-bass": channels(p.track.bass),
    "--d-track-chord": channels(p.track.chord),
    "--d-track-lead": channels(p.track.lead),
    "--d-track-fx": channels(p.track.fx),
    "--d-cat-electronic": channels(p.cat.electronic),
    "--d-cat-rock": channels(p.cat.rock),
    "--d-cat-hiphop": channels(p.cat.hiphop),
    "--d-cat-jazz": channels(p.cat.jazz),
    "--d-cat-pop": channels(p.cat.pop),
    "--d-cat-latin": channels(p.cat.latin),
    "--d-scheme": light ? "light" : "dark",
    "--d-page-glow": channels(step(p.bg, light ? 0.04 : 0.05)),
  };
}
function header(eager) {
  return `/*
 * Desktop skin tokens — GENERATED by scripts/desktop_skins.mjs. Do not edit by hand.
 *
 * ${eager ? "This half is EAGER: the default palette, which is what a page that never sets `data-skin`\n * renders with. It is tiny and it is the app's original colours, unchanged." : "This half is LAZY: the five non-default palettes and the literal map, loaded by\n * `useSkin.ts` when one of those skins is applied. The default skin never downloads it."}
 *
 * The app has six skins; this is what makes the desktop (and the iPad, which renders the desktop UI)
 * wear them. \`check:skins\` fails if this file is out of date, and every value is derived from
 * the skin's own tokens in \`src/styles/skinPalettes/<id>.css\` — ground, card, lines, ink and accent come
 * straight across, so a palette change moves the desktop with it.
 *
 * Values are **space-separated channels** (\`18 19 23\`), not hex, because \`tailwind.config.js\` builds
 * its names as \`rgb(var(--d-panel) / <alpha-value>)\`: that is what keeps Tailwind's opacity utilities
 * (\`bg-panel/60\`) working while a skin swaps the palette underneath.
 *
 * \`default\` is the app's existing palette, unchanged. The other five come from \`src/styles/skinPalettes/\`.
 */
`;
}
function generateTokens() {
  const base = tokenRecord("default");
  return header(true) + "\n:root {\n" + Object.entries(base).map(([k, v]) => `  ${k}: ${v};`).join("\n") + "\n}\n";
}
function generate() {
  let allSignals = new Set();
  const parts = [header(false) + "\n"];
  for (const skin of SKINS.filter((s) => s !== "default")) {
    const record = tokenRecord(skin);
    parts.push(
      `\n/* ${skin} — the palette, derived from \`src/styles/skinPalettes/${skin}.css\` */\n` +
        `:root[data-skin="${skin}"] {\n` +
        Object.entries(record).map(([k, v]) => `  ${k}: ${v};`).join("\n") +
        "\n}\n"
    );
  }
  const prefixes = allLiterals();
  const roles = roleHexes();
  const literalRoles = { ...LITERAL_ROLES };
  allSignals = collectSignalFills(literalRoles);
  const roleFor = new Map();
  for (const [hex, uses] of prefixes.entries()) {
    for (const use of uses) {
      const prefix = use.split("|")[1];
      const role = nearestRole(hex, roles, rolesFor(prefix));
      if (role) roleFor.set(`${hex}|${prefix}`, role);
    }
    if (literalRoles[hex]) continue;
    const first = [...roleFor.entries()].find(([key]) => key.startsWith(`${hex}|`));
    if (first) literalRoles[hex] = first[1];
  }
  const rules = [];
  const PROPERTY = {
    bg: "background-color",
    text: "color",
    border: "border-color",
    from: "--tw-gradient-from",
    to: "--tw-gradient-to",
    via: "--tw-gradient-stops",
    ring: "--tw-ring-color",
    shadow: "--tw-shadow-color",
    fill: "fill",
    stroke: "stroke",
    decoration: "text-decoration-color",
    divide: "border-color",
    outline: "outline-color",
    accent: "accent-color",
    caret: "caret-color",
  };
  for (const [hex, role] of Object.entries(literalRoles)) {
    let token = ROLE_TOKEN[role];
    if (!token) throw new Error(`literal ${hex}: role ${role} has no token`);
    const used = prefixes.get(hex);
    if (!used) continue;
    for (const use of [...used].sort()) {
      const [variant, prefix, opacity] = use.split("|");
      const perUse = roleFor.get(`${hex}|${prefix}`);
      const surfacePrefix = prefix !== "text" && prefix !== "decoration" && prefix !== "caret";
      const tableIsInk = INK_ROLES.has(role) && !SURFACE_ROLES.has(role);
      const tableIsLine = LINE_ROLES.has(role) && !LINE_PREFIXES.has(prefix);
      const kindMismatch = (surfacePrefix && tableIsInk) || tableIsLine;
      const baseRole = perUse && kindMismatch ? perUse : role;
      const textRole =
        prefix === "text" && baseRole === "accent"
          ? "accentInk"
          : prefix === "text" && /^track[A-Z]/.test(baseRole)
            ? `${baseRole}Ink`
            : baseRole;
      const inkRole = textRole;
      const chosen = ROLE_TOKEN[inkRole] ?? token;
      const property = PROPERTY[prefix];
      if (!property) continue;
      token = chosen;
      const colour = opacity ? `rgb(var(${token}) / ${(Number(opacity) / 100).toFixed(2)})` : `rgb(var(${token}))`;
      const value =
        prefix === "via"
          ? `var(--tw-gradient-from), ${colour}, var(--tw-gradient-to, rgb(0 0 0 / 0))`
          : colour;
      const selector = `[class~="${variant}${prefix}-[${hex}]${opacity ? `/${opacity}` : ""}"]`;
      const built = variantSelector(variant, selector);
      if (!built) {
        skippedVariants.set(variant, (skippedVariants.get(variant) ?? 0) + 1);
        continue;
      }
      pushRule(rules, built.selector, `${property}: ${value};`, built.media);
    }
  }
  const grouped = new Map();
  for (const use of namedPaletteUses()) {
    const [variant, prefix, family, opacity] = use.split("|");
    const role = NAMED_FAMILIES[family];
    if (!role) continue;
    const token = ROLE_TOKEN[role];
    const key = `${variant}|${prefix}|${token}|${opacity}`;
    if (!grouped.has(key)) grouped.set(key, new Set());
    grouped.get(key).add(`${variant}${prefix}-${family}-${use.split("|")[4]}${opacity ? `/${opacity}` : ""}`);
  }
  const namedRules = [];
  for (const [key, selectors] of [...grouped.entries()].sort()) {
    const [namedVariant, prefix, token, opacity] = key.split("|");
    const property = PROPERTY[prefix];
    if (!property) continue;
    const colour = opacity ? `rgb(var(${token}) / ${(Number(opacity) / 100).toFixed(2)})` : `rgb(var(${token}))`;
    const value =
      prefix === "via"
        ? `var(--tw-gradient-from), ${colour}, var(--tw-gradient-to, rgb(0 0 0 / 0))`
        : colour;
    const selectorList = [...selectors] .sort()
      .map((selector) => `[class~="${selector}"]`)
      .join(",\n");
    const built = variantSelector(namedVariant, selectorList);
    if (!built) {
      skippedVariants.set(namedVariant, (skippedVariants.get(namedVariant) ?? 0) + 1);
      continue;
    }
    pushRule(namedRules, built.selector, `${property}: ${value};`, built.media);
  }
  const greyUses = new Map();
  {
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
        const rel = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!/node_modules|test|__tests__/.test(entry.name)) walk(rel);
        } else if (/\.tsx?$/.test(entry.name)) files.push(rel);
      }
    };
    for (const dir of ["src/components", "src/views", "src/features", "src/ui"]) walk(dir);
    files.push("src/App.tsx");
    for (const file of files) {
      const text = fs.readFileSync(path.join(ROOT, file), "utf8");
      const re = new RegExp(
        `(?:^|[\\s"'])((?:[a-z-]+:)*)(bg|border|text)-(${GREY_FAMILIES.join("|")})-(${GREY_SHADES.join("|")})(?![0-9])(?:\\/(\\d{1,3}))?`,
        "g"
      );
      for (const match of text.matchAll(re)) {
        const role = greyRole(match[2], match[4]);
        if (!role) continue;
        const key = `${match[1]}|${match[2]}|${role}|${match[5] ?? ""}`;
        if (!greyUses.has(key)) greyUses.set(key, new Set());
        greyUses.get(key).add(`${match[1]}${match[2]}-${match[3]}-${match[4]}${match[5] ? `/${match[5]}` : ""}`);
      }
    }
  }
  const greyRules = [];
  for (const [key, selectors] of [...greyUses.entries()].sort()) {
    const [, prefix, role, opacity] = key.split("|");
    const property = PROPERTY[prefix];
    const token = ROLE_TOKEN[role];
    if (!property || !token) continue;
    const colour = opacity ? `rgb(var(${token}) / ${(Number(opacity) / 100).toFixed(2)})` : `rgb(var(${token}))`;
    const parts = [...selectors].sort().map((selector) => {
      const colon = selector.lastIndexOf(":");
      const utility = colon === -1 ? selector : selector.slice(colon + 1);
      const variant = colon === -1 ? "" : selector.slice(0, colon + 1);
      return { selector, variant, base: `[class~="${selector}"]`, utility };
    });
    const grouped = new Map();
    for (const part of parts) {
      const built = variantSelector(part.variant, part.base);
      if (!built) {
        skippedVariants.set(part.variant, (skippedVariants.get(part.variant) ?? 0) + 1);
        continue;
      }
      const key = `${built.selector}|${built.media.join(" and ")}`;
      if (!grouped.has(key)) grouped.set(key, { ...built, count: 0 });
      grouped.get(key).count += 1;
    }
    for (const { selector, media } of grouped.values()) {
      pushRule(greyRules, selector, `${property}: ${colour};`, media);
    }
  }
  parts.push(
    "\n/*\n * Tailwind's neutral ramps, by prefix and shade: a dark grey fill is a panel, a light one is a\n * sheet, a border is a hairline, a grey text is an ink step. Without this the challenge's\n * `bg-neutral-800` option chips kept their dark boxes under the shell's ink on a light skin —\n * invisible text.\n */\n" +
      greyRules.join("\n") +
      "\n"
  );
  parts.push(
    `\n/*\n * Tailwind's own palette names, by meaning: a green is a success, an indigo is a call to action, a\n * shade is decoration. They compile to Tailwind's colours, so without this a skinned page keeps them —\n * which is how a newsprint theme ended up with an indigo speaker key. ${namedRules.length} rules.\n */\n` +
      namedRules.join("\n") +
      "\n"
  );
  parts.push(
    `\n/*\n * The literal map: the desktop's hardcoded hexes, by role.\n *\n * ${rules.length} rules, generated from the literals the source actually uses. Because each rule names a\n * **token**, the same rules serve all six skins — the skin decides what the token resolves to. The few\n * near-duplicate grounds and inks in the default theme therefore converge onto one value each, which is\n * what "the same palette on both surfaces" means in practice.\n */\n` +
      rules.join("\n") +
      "\n"
  );
  {
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
        const rel = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!/node_modules|test|__tests__/.test(entry.name)) walk(rel);
        } else if (/\.tsx?$/.test(entry.name)) files.push(rel);
      }
    };
    for (const dir of ["src/components", "src/views", "src/features", "src/ui"]) walk(dir);
    files.push("src/App.tsx");
    const whiteOnSignal = new Set();
    const darkInkSignals = new Set();
    const blackVariants = new Set();
    const darkOnSignal = new Set();
    const whiteVariants = new Set();
    for (const file of files) {
      const text = fs.readFileSync(path.join(ROOT, file), "utf8");
      for (const match of text.matchAll(/(?:^|[\s"'`])((?:[a-z-]+:)*)(bg|from|via|to)-(\[[^\]]+\]|[a-z]+-[0-9]{2,3}|accent(?:Soft)?|danger|success|warning|track-[a-z]+|cat-[a-z]+)(?:\/(\d{1,3}))?/g)) {
        const window = text.slice(match.index, match.index + 400);
        const wantsWhite = /(?:^|[\s"'])(?:[a-z-]+:)*text-white/.test(window);
        const wantsDark = /(?:^|[\s"'])(?:[a-z-]+:)*text-(?:black|zinc-9[0-9]{2})/.test(window);
        if (wantsWhite || wantsDark) {
          const value = match[3];
          const literal = value.startsWith("[#") ? value.slice(1, -1).toLowerCase() : null;
          const role = literal
            ? literalRoles[literal] ?? nearestRole(literal, roles, rolesFor(match[2]))
            : NAMED_FAMILIES[value.split("-")[0]] ??
              /^(accent|accentSoft|danger|success|warning|track|cat)/.test(value)
                ? value
                : undefined;
          if (role && /^(accent|accentSoft|danger|success|warning|track|cat)/.test(role)) {
            const selector = `${match[1]}${match[2]}-${value}${match[4] ? `/${match[4]}` : ""}`;
            if (wantsWhite) whiteOnSignal.add(selector);
            if (wantsDark) darkInkSignals.add(selector);
          }
        }
      }
      for (const match of text.matchAll(/(?:^|[\s"'])((?:[a-z-]+:)*)text-white/g)) whiteVariants.add(match[1] + "text-white");
      for (const match of text.matchAll(/(?:^|[\s"'])((?:[a-z-]+:)*)text-black/g)) blackVariants.add(match[1] + "text-black");
      for (const match of text.matchAll(/(?:^|[\s"'])((?:[a-z-]+:)*)text-zinc-(?:9[0-9]{2})/g)) {
        darkOnSignal.add(match[1] + match[0].trim().replace(/^[\s"']/, ""));
      }
    }
    const whiteRules = [];
    for (const selector of [...whiteVariants].sort()) {
      const colon = selector.lastIndexOf(":");
      const variant = colon === -1 ? "" : selector.slice(0, colon + 1);
      const built = variantSelector(variant, `[class~="${selector}"]`);
      if (!built) {
        skippedVariants.set(variant, (skippedVariants.get(variant) ?? 0) + 1);
        continue;
      }
      pushRule(whiteRules, built.selector, "color: rgb(var(--d-ink));", built.media);
    }
    const variantOf = (selector) => {
      const colon = selector.lastIndexOf(":");
      return colon === -1 ? "" : selector.slice(0, colon + 1);
    };
    const signalsFor = (inkVariant) =>
      [...allSignals].filter((signal) => variantOf(signal) === inkVariant || variantOf(signal) === "");
    const signalRules = [];
    for (const selector of [...new Set([...whiteOnSignal, ...signalsFor("")])].sort()) {
      const colon = selector.lastIndexOf(":");
      const variant = colon === -1 ? "" : selector.slice(0, colon + 1);
      const built = variantSelector(variant, `[class~="${selector}"][class~="text-white"]`);
      if (!built) {
        skippedVariants.set(variant, (skippedVariants.get(variant) ?? 0) + 1);
        continue;
      }
      pushRule(signalRules, built.selector, "color: rgb(var(--d-on-accent));", built.media);
    }
    const blackRules = [];
    for (const selector of [...blackVariants].sort()) {
      const colon = selector.lastIndexOf(":");
      const variant = colon === -1 ? "" : selector.slice(0, colon + 1);
      const built = variantSelector(variant, `[class~="${selector}"]`);
      if (!built) {
        skippedVariants.set(variant, (skippedVariants.get(variant) ?? 0) + 1);
        continue;
      }
      pushRule(blackRules, built.selector, "color: rgb(var(--d-on-accent));", built.media);
    }
    const darkOnSignalRules = [];
    for (const signal of [...new Set([...darkInkSignals, ...signalsFor("")])].sort()) {
      const colon = signal.lastIndexOf(":");
      const variant = colon === -1 ? "" : signal.slice(0, colon + 1);
      for (const ink of [...darkOnSignal].sort()) {
        const built = variantSelector(variant, `[class~="${signal}"][class~="${ink}"]`);
        if (!built) {
          skippedVariants.set(variant, (skippedVariants.get(variant) ?? 0) + 1);
          continue;
        }
        pushRule(darkOnSignalRules, built.selector, "color: rgb(var(--d-on-accent));", built.media);
      }
    }
    parts.push(
      "\n/*\n * The two named inks, by what they sit on: `text-white` is the surface's ink (or the fill's, on a\n" +
        " * signal fill), `text-black` is the ink of an accent flood.\n */\n" +
        [...whiteRules, ...blackRules, ...signalRules, ...darkOnSignalRules].join("\n") +
        "\n"
    );
  }
  {
    const variants = new Set();
    const files = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
        const rel = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (!/node_modules|test|__tests__/.test(entry.name)) walk(rel);
        } else if (/\.tsx?$/.test(entry.name)) files.push(rel);
      }
    };
    for (const dir of ["src/components", "src/views", "src/features", "src/ui"]) walk(dir);
    files.push("src/App.tsx");
    for (const file of files) {
      const text = fs.readFileSync(path.join(ROOT, file), "utf8");
      for (const match of text.matchAll(/(?:^|[\s"'])((?:[a-z-]+:)*)text-accent(?:[\s"'/]|$)/g)) {
        variants.add(`${match[1]}text-accent`);
      }
    }
    parts.push(
      "\n/*\n * The accent as type; the flood keeps the raw accent and its label uses `--d-on-accent`.\n */\n" +
        (() => {
          const rules = [];
          for (const selector of [...variants].sort()) {
            const colon = selector.lastIndexOf(":");
            const variant = colon === -1 ? "" : selector.slice(0, colon + 1);
            const built = variantSelector(variant, `[class~="${selector}"]`);
            if (!built) {
              skippedVariants.set(variant, (skippedVariants.get(variant) ?? 0) + 1);
              continue;
            }
            pushRule(rules, built.selector, "color: rgb(var(--d-accent-ink));", built.media);
          }
          return rules.join("\n");
        })() +
        "\n"
    );
  }
  if (mediaBuckets.size) {
    const blocks = [...mediaBuckets.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([query, rules]) => `@media ${query} {\n${rules.join("\n")}\n}`);
    parts.push("\n/*\n * Breakpoint variants, wrapped rather than flattened.\n */\n" + blocks.join("\n"));
  }
  if (skippedVariants.size) {
    const summary = [...skippedVariants.entries()].map(([variant, count]) => `${variant || "(none)"}×${count}`).join(", ");
    console.error(`⚠️  desktop skins: ${skippedVariants.size} unhandled variant(s) skipped: ${summary}`);
  }
  return parts.join("\n");
}
function main() {
  const tokens = generateTokens();
  const skins = generate();
  if (CHECK) {
    const stale = [[OUT_TOKENS, tokens], [OUT, skins]].filter(([file, expected]) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "") !== expected);
    if (stale.length) {
      console.error("❌ desktop skin sheets are out of date — run `node scripts/desktop_skins.mjs`.");
      for (const [file] of stale) console.error(`   · ${path.relative(ROOT, file)}`);
      process.exit(1);
    }
    const declared = SKINS.map((s) => `data-skin="${s}"`).filter((needle) => skins.includes(needle));
    console.log(
      `✅ desktop skins up to date (${declared.length + 1} palettes, ${tokens.split("\n").length + skins.split("\n").length} lines)`
    );
    return;
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT_TOKENS, tokens);
  fs.writeFileSync(OUT, skins);
  console.log(`wrote desktopTokens.css (${tokens.split("\n").length}) + desktopSkins.css (${skins.split("\n").length})`);
}
main();
