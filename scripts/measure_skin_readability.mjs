#!/usr/bin/env node
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
const ROOT = process.cwd();
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const argValue = (name, fallback) => {
  const inline = argv.find((a) => a.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = argv.indexOf(name);
  return index !== -1 && argv[index + 1] ? argv[index + 1] : fallback;
};
const FULL = flag("--full");
const REPORT_ONLY = flag("--report");
const ONLY_VIEW = argValue("--only", "");
const ONLY_SKINS = argValue("--skins", "");
const JSON_OUT = flag("--json");
const DIST = path.resolve(argValue("--dist", path.join(ROOT, "dist")));
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};
function startServer() {
  return new Promise((resolve) => {
    const distRoot = path.resolve(DIST);
    const indexFile = path.join(distRoot, "index.html");
    const server = http.createServer((req, res) => {
      const raw = (req.url || "/").split("?")[0];
      const rel = (raw === "/" ? "index.html" : raw).replace(/^\/+/, "");
      let file = path.resolve(distRoot, rel);
      if (file !== distRoot && !file.startsWith(distRoot + path.sep)) { res.writeHead(403); res.end(); return; }
      if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = indexFile;
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, () => resolve({ server, port: server.address().port }));
  });
}
const SKINS = ["default", "minimal", "comic", "soviet", "sovietYears", "pixel"];
const DESKTOP_VIEWS = [
  { name: "studio", url: "/?tab=studio", waitFor: "[data-testid='arrangement-play']" },
  { name: "chords", url: "/?tab=chords", waitFor: "[data-testid^='chord-style-'], [data-testid='mobile-explore']" },
  { name: "challenge", url: "/?tab=challenge", waitFor: "[data-testid='challenge-view'], [data-testid='mobile-challenge']" },
  { name: "compare", url: "/?tab=compare", waitFor: "[data-testid='compare-view'], [data-testid='mobile-shell']" },
  { name: "timeline", url: "/?tab=timeline", waitFor: "[data-testid='timeline-view'], [data-testid='mobile-shell']" },
  { name: "analyzer", url: "/?tab=analyzer", waitFor: "[data-testid='analyzer-view'], [data-testid='mobile-shell']" },
  { name: "kick", url: "/?tab=kick", waitFor: "[data-testid='kick-view'], canvas, [data-testid='mobile-shell']" },
  { name: "galaxy", url: "/?tab=galaxy", waitFor: "canvas, [data-testid='mobile-shell']" },
  { name: "arrangement", url: "/new", waitFor: "[data-testid='track-list-add']" },
  {
    name: "arrangement-editor",
    url: "/new",
    steps: [{ click: "[data-testid='template-blank']" }, { click: "[data-testid='new-project-create']" }, { click: "[data-testid='track-list-add'] button:nth-child(1)" }],
    waitFor: "[data-testid='arrangement-keyboard']",
  },
];
const PHONE_VIEWS = [
  { name: "phone-home", url: "/m/home", waitFor: "[data-testid^='mobile-genre-row-']" },
  { name: "phone-jam", url: "/m/jam", waitFor: "[data-testid='mobile-jam-tempo']" },
  { name: "phone-challenge", url: "/m/challenge", waitFor: "[data-testid^='mobile-challenge-option-']" },
  { name: "phone-explore", url: "/m/explore", waitFor: "[data-testid^='chord-style-']" },
];
const SAMPLE_SKINS = ["minimal", "sovietYears", "comic"];
const SAMPLE_DESKTOP = ["studio", "chords", "challenge"];
const SAMPLE_PHONE = ["phone-home", "phone-challenge"];
const AUDIT = () => {
  const channel = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const luminance = ([r, g, b]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  const ratio = (a, b) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const parse = (value) => {
    if (!value) return null;
    const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+))?/.exec(value);
    if (!m) return null;
    return { rgb: [Number(m[1]), Number(m[2]), Number(m[3])], a: m[4] === undefined ? 1 : Number(m[4]) };
  };
  const over = (fg, bg) => fg.rgb.map((c, i) => Math.round(c * fg.a + bg[i] * (1 - fg.a)));
  const gradientStops = (image) => {
    const stops = [];
    for (const m of image.matchAll(/rgba?\([^)]*\)/g)) {
      const parsed = parse(m[0]);
      if (parsed) stops.push(parsed);
    }
    for (const m of image.matchAll(/#[0-9a-f]{3,8}\b/gi)) {
      const hex = m[0].slice(1);
      const full = hex.length === 3 ? hex.split("").map((c) => c + c).join("") : hex;
      stops.push({ rgb: [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)), a: 1 });
    }
    return stops;
  };
  const backgrounds = (el) => {
    const layers = [];
    let node = el;
    let ground = null;
    while (node && node !== document.documentElement.parentElement) {
      const style = getComputedStyle(node);
      const bg = parse(style.backgroundColor);
      const size = style.backgroundSize || "auto";
      const imageLooksLikeTexture = (image) => /repeating-/.test(image) || /\b[1-4](\.\d+)?px\b/.test(image);
      void size;
      const coversBox = !imageLooksLikeTexture(style.backgroundImage || "");
      const resolveOnce = (image) =>
        image.replace(/var\(\s*(--[a-zA-Z0-9-]+)\s*(?:,\s*([^)]*))?\)/g, (_match, name, fallback) => {
          const value = style.getPropertyValue(name).trim();
          return value || (fallback ?? "").trim() || "transparent";
        });
      let rawImage = style.backgroundImage && style.backgroundImage !== "none" ? style.backgroundImage : "";
      for (let pass = 0; pass < 5 && rawImage.includes("var("); pass += 1) rawImage = resolveOnce(rawImage);
      const stops = coversBox && rawImage && !rawImage.includes("var(") ? gradientStops(rawImage) : [];
      layers.push({ bg, stops });
      if (bg && bg.a >= 0.999) {
        ground = bg.rgb;
        break;
      }
      node = node.parentElement;
    }
    const opaque = ground ?? [10, 11, 13];
    let current = opaque;
    let candidates = [opaque];
    for (let i = layers.length - 1; i >= 0; i -= 1) {
      const layer = layers[i];
      if (layer.stops.length) {
        const painted = layer.stops.map((stop) => (stop.a >= 0.999 ? stop.rgb : over(stop, current)));
        const opaqueStop = layer.stops.every((stop) => stop.a >= 0.999);
        candidates = opaqueStop ? painted : painted.map((colour) => over({ rgb: colour, a: 1 }, current));
        current = painted[0];
        if (opaqueStop) {
          candidates = painted;
        } else {
          candidates = painted;
        }
      }
      if (layer.bg && layer.bg.a > 0) {
        current = over(layer.bg, current);
        candidates = candidates.map((colour) => over(layer.bg, colour));
      }
    }
    return candidates;
  };
  const isVisible = (el) => {
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return false;
    if (rect.bottom < 0 || rect.top > window.innerHeight * 4) return false;
    const style = getComputedStyle(el);
    return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0.3;
  };
  const label = (el) => {
    const id = el.getAttribute("data-testid");
    const text = (el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40);
    const classes = (el.className || "").toString().split(/\s+/).filter((c) => /text-|color/.test(c)).slice(0, 3).join(" ");
    return { testid: id, text, classes, tag: el.tagName.toLowerCase() };
  };
  const failures = [];
  const checked = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  while (walker.nextNode()) {
    const text = (walker.currentNode.nodeValue || "").trim();
    if (text.length < 2) continue;
    const el = walker.currentNode.parentElement;
    if (!el || seen.has(el)) continue;
    seen.add(el);
    if (el.closest("canvas, svg, [aria-hidden='true']")) continue;
    if (!isVisible(el)) continue;
    const style = getComputedStyle(el);
    const fg = parse(style.color);
    if (!fg || fg.a < 0.2) continue;
    const bgs = backgrounds(el);
    if (!bgs.length) continue;
    const size = Number.parseFloat(style.fontSize);
    const weight = Number(style.fontWeight) || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const floor = large ? 3 : 4.5;
    let worst = Infinity;
    let worstBg = null;
    for (const bg of bgs) {
      if (!bg) continue;
      const composited = fg.a >= 0.999 ? fg.rgb : over(fg, bg);
      const value = ratio(composited, bg);
      if (value < worst) {
        worst = value;
        worstBg = bg;
      }
    }
    if (!worstBg || !Number.isFinite(worst)) continue;
    const record = { ...label(el), ratio: Math.round(worst * 100) / 100, floor, colour: style.color, bg: `rgb(${worstBg.join(" ")})` };
    checked.push(record);
    if (worst < floor) failures.push(record);
  }
  const inScrollRail = (node) => {
    for (let parent = node.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent);
      if (/(auto|scroll)/.test(style.overflowX)) return true;
    }
    return false;
  };
  const clipped = [];
  for (const node of document.querySelectorAll("button, select, input, textarea, a[href], [role='button']")) {
    if (node.closest("canvas, svg")) continue;
    const rect = node.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) continue;
    if (rect.left < -0.5 || rect.right > window.innerWidth + 0.5) {
      if (inScrollRail(node)) continue;
      clipped.push(label(node));
    }
  }
  return { failures, checked: checked.length, clipped };
};
async function main() {
  if (!fs.existsSync(path.join(DIST, "index.html"))) {
    console.error(`❌ no build at ${DIST} — run \`npm run build\` first.`);
    process.exit(1);
  }
  const { server, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const browser = await chromium.launch();
  const results = [];
  const skinsToRun = ONLY_SKINS
    ? ONLY_SKINS.split(",").map((value) => value.trim()).filter(Boolean)
    : FULL
    ? SKINS
    : SAMPLE_SKINS;
  for (const skin of skinsToRun) {
    for (const isPhone of [false, true]) {
      const views = isPhone ? PHONE_VIEWS : DESKTOP_VIEWS;
      const names = ONLY_VIEW
        ? [ONLY_VIEW]
        : isPhone
        ? FULL
          ? views.map((v) => v.name)
          : SAMPLE_PHONE
        : FULL
        ? views.map((v) => v.name)
        : SAMPLE_DESKTOP;
      for (const view of views.filter((v) => names.includes(v.name))) {
        const context = await browser.newContext({ viewport: isPhone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: isPhone, hasTouch: isPhone, deviceScaleFactor: 1 });
        await context.addInitScript((id) => {
          try {
            localStorage.setItem("groove_skin_v1", id);
            localStorage.setItem("groove_onboarding_completed", "1");
            localStorage.setItem("groove_audio_started", "1");
            localStorage.setItem("groove_language", "en");
          } catch {
            /* storage may be unavailable; the audit then measures the default skin */
          }
        }, skin);
        const page = await context.newPage();
        const consoleErrors = [];
        page.on("pageerror", (error) => consoleErrors.push(String(error).slice(0, 160)));
        page.on("console", (message) => {
          if (message.type() === "error") consoleErrors.push(message.text().slice(0, 160));
        });
        try {
          await page.goto(`${base}${view.url}`, { waitUntil: "domcontentloaded" });
          for (const step of view.steps ?? []) {
            await page.click(step.click, { timeout: 15000 });
          }
          await page.waitForSelector(view.waitFor, { timeout: 30000 }).catch(() => {});
          await page.waitForTimeout(1400);
          const audit = await page.evaluate(AUDIT);
          results.push({ skin, view: view.name, errors: consoleErrors, ...audit });
        } catch (error) {
          results.push({ skin, view: view.name, errors: [...consoleErrors, String(error).slice(0, 160)], failures: [], checked: 0, clipped: [] });
        }
        try {
          await context.close();
        } catch (error) {
          results.push({ skin, view: view.name, errors: [...consoleErrors, `teardown: ${String(error).slice(0, 140)}`], failures: [], checked: 0, clipped: [] });
        }
      }
    }
  }
  await browser.close();
  server.close();
  const summary = results.map((r) => ({ skin: r.skin, view: r.view, checked: r.checked, lowContrast: r.failures.length, clipped: r.clipped.length, errors: r.errors.length }));
  const BUDGET = { studio: 0, chords: 0, challenge: 0, "phone-home": 0, "phone-challenge": 0, arrangement: 0 };
  if (JSON_OUT) {
    console.log(JSON.stringify({ summary, results }, null, 2));
  } else {
    console.log("\n🎨 SKIN READABILITY AUDIT\n");
    const allowedFor = (view) => BUDGET[view] ?? (FULL ? 0 : Infinity);
    for (const row of summary) {
      const allowed = allowedFor(row.view);
      const broken = row.clipped > 0 || row.errors > 0 || row.lowContrast > allowed;
      const warn = !broken && row.lowContrast > 0;
      console.log(
        `  ${broken ? "❌" : warn ? "⚠️" : "✅"} ${row.skin.padEnd(12)} ${row.view.padEnd(16)} text ${String(row.checked).padStart(4)}  ` +
          `low-contrast ${row.lowContrast}${warn || broken ? `/${allowed}` : ""}  clipped ${row.clipped}  console ${row.errors}`
      );
    }
    const offenders = results.flatMap((r) => r.failures.map((f) => ({ skin: r.skin, view: r.view, ...f })));
    if (offenders.length) {
      console.log(`\n  ${offenders.length} element(s) below the floor:`);
      for (const o of offenders.slice(0, 40)) {
        console.log(
          `   · ${o.skin}/${o.view}  ${o.ratio}:1 (floor ${o.floor})  ${o.colour} on ${o.bg}  ` +
            `"${o.text}"  [${o.testid ?? o.tag}] ${o.classes ?? ""}`
        );
      }
      if (offenders.length > 40) console.log(`   … and ${offenders.length - 40} more`);
    }
    const clipped = results.flatMap((r) => r.clipped.map((c) => ({ skin: r.skin, view: r.view, ...c })));
    if (clipped.length) {
      console.log(`\n  ${clipped.length} clipped control(s):`);
      for (const c of clipped.slice(0, 20)) console.log(`   · ${c.skin}/${c.view}  "${c.text}"  [${c.testid ?? c.tag}]`);
    }
    const errored = results.filter((r) => r.errors.length);
    if (errored.length) {
      console.log(`\n  ${errored.length} page(s) with console errors:`);
      for (const e of errored.slice(0, 10)) console.log(`   · ${e.skin}/${e.view}  ${e.errors[0]}`);
    }
  }
  const over = [];
  const tighten = [];
  for (const row of summary) {
    const allowed = BUDGET[row.view] ?? (FULL ? 0 : Infinity);
    if (row.lowContrast > allowed) over.push(`${row.skin}/${row.view}: ${row.lowContrast} low-contrast (budget ${allowed})`);
    else if (BUDGET[row.view] !== undefined && row.lowContrast < allowed) {
      tighten.push(`${row.view} ${row.lowContrast} < ${allowed}`);
    }
  }
  if (!JSON_OUT && tighten.length) console.log(`\n  budget could be tightened: ${[...new Set(tighten)].join(", ")}`);
  const failed = over.length > 0 || results.some((r) => r.clipped.length || r.errors.length);
  if (REPORT_ONLY) {
    console.log(
      failed
        ? `\n📋 report only: ${over.length} view(s) over budget, ${results.reduce((n, r) => n + r.failures.length, 0)} element(s) below the floor (not failing)`
        : "\n📋 report only: everything inside budget"
    );
    return;
  }
  if (failed) {
    console.error("\n❌ skin readability audit failed");
    for (const line of over) console.error(`   · ${line}`);
    process.exit(1);
  }
  console.log("\n✅ skin readability holds: unclipped, error-free, and inside the contrast budget");
}
main().catch((error) => {
  console.error(error);
  process.exit(1);
});
