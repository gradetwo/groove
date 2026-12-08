#!/usr/bin/env node
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";
const ROOT = process.cwd();
const argv = process.argv.slice(2);
const argValue = (name, fallback) => {
  const inline = argv.find((a) => a.startsWith(`${name}=`));
  if (inline) return inline.slice(name.length + 1);
  const index = argv.indexOf(name);
  return index !== -1 && argv[index + 1] && !argv[index + 1].startsWith("--") ? argv[index + 1] : fallback;
};
const DIST = path.resolve(argValue("--dist", path.join(ROOT, "dist")));
const BASE = argValue("--base", "");
const SHOTS = argValue("--shots", "");
const SKINS = ["default", "minimal", "comic", "soviet", "sovietYears", "pixel"];
const ONLY_SKINS = argValue("--skins", "");
const skinsToRun = ONLY_SKINS
  ? ONLY_SKINS.split(",")
      .map((value) => value.trim())
      .filter(Boolean)
  : SKINS;
const FLOOR = 4.5;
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
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(path.join(DIST, "index.html"))) {
      reject(new Error(`no build at ${DIST} — run \`npm run build\`, or pass --base <url>`));
      return;
    }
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
    server.listen(0, "127.0.0.1", () => resolve({ server, base: `http://127.0.0.1:${server.address().port}` }));
  });
}
const MEASURE = () => {
  const host = document.querySelector("[data-testid='score-canvas']");
  if (!host) return { error: "no [data-testid='score-canvas']" };
  const svg = host.querySelector("svg");
  if (!svg) return { error: "the score canvas has no svg" };
  const inks = new Map();
  for (const shape of svg.querySelectorAll("path, rect, text, polyline, line, polygon")) {
    const styles = getComputedStyle(shape);
    for (const property of ["fill", "stroke"]) {
      const value = styles[property];
      if (!value || value === "none" || value === "transparent") continue;
      inks.set(value, (inks.get(value) || 0) + 1);
    }
  }
  const painted = [...inks.entries()].sort((a, b) => b[1] - a[1]);
  let node = host;
  let ground = null;
  while (node) {
    const background = getComputedStyle(node).backgroundColor;
    if (background && !/rgba\(0,\s*0,\s*0,\s*0\)|transparent/.test(background)) {
      ground = { where: node.getAttribute("data-testid") || String(node.className).slice(0, 40), background };
      break;
    }
    node = node.parentElement;
  }
  const root = getComputedStyle(document.documentElement);
  return {
    inks: painted,
    shapeCount: svg.querySelectorAll("*").length,
    ground,
    skin: document.documentElement.getAttribute("data-skin"),
    tokens: { ink: root.getPropertyValue("--d-ink").trim(), surface: root.getPropertyValue("--d-surface").trim() },
  };
};
const channel = (c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const luminance = ([r, g, b]) => 0.2126 * channel(r / 255) + 0.7152 * channel(g / 255) + 0.0722 * channel(b / 255);
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const toRgb = (value) => {
  const match = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(value || "");
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
};
const inkFor = (triple) => {
  const parts = (triple || "").trim().split(/\s+/);
  return parts.length === 3 ? `rgb(${parts.join(", ")})` : null;
};
async function openScore(page, url) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-testid='template-blank']", { timeout: 60000 });
  await page.click("[data-testid='template-blank']");
  await page.click("[data-testid='new-project-create']");
  await page.waitForSelector("[data-testid='track-list-add'] button:nth-child(1)", { timeout: 60000 });
  await page.click("[data-testid='track-list-add'] button:nth-child(1)");
  await page.waitForSelector("[data-testid='arrangement-editor-tabs']", { timeout: 60000 });
  await page.click("[data-testid='arrangement-editor-score']");
  await page.waitForSelector("[data-testid='score-canvas'] svg", { timeout: 60000 });
}
async function switchSkin(page, skin) {
  const opened = await page .$("[data-testid='header-settings-open']")
    .then((handle) => !!handle)
    .catch(() => false);
  if (opened) {
    await page.click("[data-testid='header-settings-open']");
    const tab = await page.$("[data-testid='settings-tab-interface']");
    if (tab) {
      await tab.click();
      const choice = await page.$(`[data-testid='settings-skin-${skin}']`);
      if (choice) {
        await choice.click();
        await page.keyboard.press("Escape");
        return "picker";
      }
    }
    await page.keyboard.press("Escape");
  }
  await page.evaluate((id) => {
    window.localStorage.setItem("groove_skin_v1", id);
    window.dispatchEvent(new CustomEvent("groove_skin_changed", { detail: { skin: id } }));
  }, skin);
  return "stored preference + change event";
}
const { server, base } = BASE ? { server: null, base: BASE } : await startServer();
const browser = await chromium.launch();
const rows = [];
let failed = 0;
for (const skin of skinsToRun) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
  await context.addInitScript((id) => {
    try {
      window.localStorage.setItem("groove_skin_v1", id);
      window.localStorage.setItem("groove_onboarding_completed", "1");
      window.localStorage.setItem("groove_audio_started", "1");
      window.localStorage.setItem("groove_language", "en");
    } catch {
      /* storage may be unavailable; the audit then measures the default skin */
    }
  }, skin);
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("pageerror", (error) => consoleErrors.push(String(error).slice(0, 200)));
  const row = { skin, errors: consoleErrors };
  try {
    await openScore(page, `${base}/new`);
    await page.waitForTimeout(600);
    const before = await page.evaluate(MEASURE);
    if (before.error) throw new Error(before.error);
    const ink = toRgb(before.inks[0][0]);
    const ground = toRgb(before.ground.background);
    row.ink = before.inks[0][0];
    row.inkShapes = before.inks[0][1];
    row.shapes = before.shapeCount;
    row.inkVariants = before.inks.length;
    row.ground = before.ground.background;
    row.groundWhere = before.ground.where;
    row.ratio = ink && ground ? contrast(ink, ground) : null;
    row.canvasSkin = before.skin;
    row.tokenInk = inkFor(before.tokens.ink);
    row.inkIsTheRole = row.ink !== null && row.ink === row.tokenInk;
    if (SHOTS) await page.locator("[data-testid='score-v2']").screenshot({ path: path.join(SHOTS, `${skin}-score.png`) });
    await page.evaluate(() => {
      document.querySelector("[data-testid='score-canvas'] svg")?.setAttribute("data-probe-generation", "before");
    });
    const target = SKINS[(SKINS.indexOf(skin) + 1) % SKINS.length];
    row.switchedTo = target;
    row.switchPath = await switchSkin(page, target);
    row.redrew = await page
      .waitForFunction(
        () => {
          const svg = document.querySelector("[data-testid='score-canvas'] svg");
          return !!svg && svg.getAttribute("data-probe-generation") !== "before";
        },
        null,
        { timeout: 15000 }
      )
      .then(() => true)
      .catch(() => false);
    const expectedAfter = inkFor(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--d-ink")));
    await page
      .waitForFunction(
        (expected) => document.querySelector("[data-testid='score-canvas'] svg")?.getAttribute("fill") === expected,
        expectedAfter,
        { timeout: 15000 }
      )
      .catch(() => {});
    const after = await page.evaluate(MEASURE);
    row.afterInk = after.inks?.[0]?.[0] ?? null;
    row.afterSkin = after.skin;
    row.afterRatio =
      after.inks?.[0]?.[0] && after.ground ? contrast(toRgb(after.inks[0][0]), toRgb(after.ground.background)) : null;
    row.switchFollows = row.redrew && row.afterInk !== row.ink && row.afterInk === expectedAfter;
    row.expectedAfter = expectedAfter;
  } catch (error) {
    row.error = String(error).slice(0, 300);
  } finally {
    await context.close().catch(() => {});
  }
  row.ok =
    !row.error &&
    row.ratio !== null &&
    row.ratio >= FLOOR &&
    row.inkIsTheRole === true &&
    row.inkVariants === 1 &&
    row.switchFollows === true;
  if (!row.ok) failed += 1;
  rows.push(row);
}
await browser.close();
server?.close();
console.log(`\nThe score's ink, measured in a browser (floor ${FLOOR}:1 — WCAG 2.1 SC 1.4.3; SC 1.4.11 asks 3:1 for graphics)\n`);
for (const row of rows) {
  if (row.error) {
    console.log(`❌ ${row.skin.padEnd(12)} ${row.error}`);
    continue;
  }
  console.log(
    `${row.ok ? "✅" : "❌"} ${row.skin.padEnd(12)} ink ${String(row.ink).padEnd(22)} on ${String(row.ground).padEnd(22)} ` +
      `${row.ratio.toFixed(2)}:1  ${row.inkShapes}/${row.shapes} shapes  ` +
      `switch→${String(row.switchedTo).padEnd(12)} ${row.switchFollows ? "✓" : "✗"} ${row.switchFollows ? `(${row.afterInk}, ${row.afterRatio?.toFixed(2)}:1)` : `(expected ${row.expectedAfter ?? "?"}, got ${row.afterInk ?? "?"})`}`
  );
  if (!row.inkIsTheRole) console.log(`   · the painted ink is not the skin's --d-ink (${row.tokenInk})`);
  if (row.inkVariants > 1) console.log(`   · ${row.inkVariants} distinct inks on one stave — a colour VexFlow chose itself`);
  if (row.redrew === false) console.log("   · the score did not repaint when the skin changed");
  if (row.switchPath && row.switchPath !== "picker") console.log(`   · the skin was switched by ${row.switchPath}`);
  if (row.errors.length) console.log(`   · page error: ${row.errors[0]}`);
}
if (failed) {
  console.error(`\n❌ ${failed}/${rows.length} skin(s) fail: the score's ink is not the skin's, or does not follow it.`);
  console.error("   The ink is read from --d-ink at draw time in ScoreV2.tsx and the effect depends on the skin;");
  console.error("   see src/test/scoreInk.test.tsx for the same claim at unit speed.");
  process.exit(1);
}
console.log("\n✅ every skin draws the stave in the skin's ink, and redraws with the next one");
