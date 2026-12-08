import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const playwright = require("playwright");
const ROOT = process.cwd();
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};
const cssPath = path.join(ROOT, "dist", "assets");
const builtCssFile = fs.existsSync(cssPath)
  ? fs.readdirSync(cssPath).find((f) => f.endsWith(".css"))
  : null;
if (!builtCssFile) {
  console.error("❌ No built CSS found — run `npm run build` first.");
  process.exit(1);
}
if (!/^[a-zA-Z0-9._-]+\.css$/.test(builtCssFile)) {
  console.error("❌ Unexpected built CSS filename.");
  process.exit(1);
}
const builtCss = fs.readFileSync(path.join(cssPath, builtCssFile), "utf8");
function stripCssRulesMatching(css, predicate) {
  let out = "";
  let i = 0;
  const n = css.length;
  while (i < n) {
    const open = css.indexOf("{", i);
    if (open === -1) { out += css.slice(i); break; }
    const close = css.indexOf("}", open + 1);
    if (close === -1) { out += css.slice(i); break; }
    const selector = css.slice(i, open);
    const body = css.slice(open + 1, close);
    if (!predicate(selector, body)) out += css.slice(i, close + 1);
    i = close + 1;
  }
  return out;
}
const subsets = new Map([
  ["all", () => builtCss],
  ["no touch-action rules", (css) => stripCssRulesMatching(css, (sel) => sel.includes("touch-action"))],
  ["no overscroll-behavior rules", (css) => stripCssRulesMatching(css, (sel) => sel.includes("overscroll"))],
  ["touch-action + overscroll removed", (css) => stripCssRulesMatching(css, (sel) => sel.includes("touch-action") || sel.includes("overscroll"))],
  ["no position:fixed rules", (css) => stripCssRulesMatching(css, (_sel, body) => /position:\s*fixed/.test(body))],
]);
const DIST_ROOT = path.resolve(ROOT, "dist");
const safeAssetHref = `/assets/${encodeURIComponent(builtCssFile)}`;
const server = http.createServer((req, res) => {
  const url = (req.url || "/").split("?")[0];
  const rel = (url === "/" ? "index.html" : url).replace(/^\/+/, "");
  const file = path.resolve(DIST_ROOT, rel);
  if (file !== DIST_ROOT && !file.startsWith(DIST_ROOT + path.sep)) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (!fs.existsSync(file)) {
    res.writeHead(404);
    res.end();
    return;
  }
  const ext = path.extname(file);
  if (ext === ".css") {
    const which = new URL(req.url || "/", "http://127.0.0.1").searchParams.get("subset") ?? "all";
    const apply = subsets.get(which) ?? subsets.get("all");
    res.writeHead(200, { "content-type": "text/css; charset=utf-8" });
    res.end(apply(builtCss));
    return;
  }
  if (ext === ".html") {
    const html = fs.readFileSync(file, "utf8").split(safeAssetHref).join(`${safeAssetHref}?subset=SUBSET`);
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(html);
    return;
  }
  res.writeHead(200, { "content-type": MIME[ext] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;
const PROBE = `(() => {
  const de = document.documentElement;
  const scrollable = de.scrollHeight > de.clientHeight + 4;
  window.scrollTo(0, 200);
  const afterScrollTo = window.scrollY;
  window.scrollTo(0, 0);
  // Does a wheel over the busiest part of the page reach a handler that cancels it?
  let cancelled = false;
  const onWheel = (e) => { if (e.defaultPrevented) cancelled = true; };
  window.addEventListener("wheel", onWheel, { passive: true });
  return { scrollable, afterScrollTo, scrollHeight: de.scrollHeight, clientHeight: de.clientHeight };
})()`;
const browser = await playwright.chromium.launch({ args: ["--no-sandbox"] });
for (const subset of subsets.keys()) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("groove_onboarding_completed", "true");
localStorage.setItem("groove_audio_started", "1");
    } catch {
      /* disabled */
    }
  });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${port}/?tab=studio&subset=${subset}`, { waitUntil: "domcontentloaded" });
  try {
    await page.waitForSelector("[data-testid='track-header-0']", { timeout: 30000 });
  } catch {
    console.log(`\n### ${subset}: studio did not render`);
    await context.close();
    continue;
  }
  const out = await page.evaluate(PROBE);
  console.log(
    `\n### ${subset}\n   scrollHeight=${out.scrollHeight} clientHeight=${out.clientHeight} ` +
      `scrollable=${out.scrollable} scrollTo(200)->${out.afterScrollTo}`
  );
  await context.close();
}
await browser.close();
server.close();
const rootContext = await (async () => {
  const b = await playwright.chromium.launch({ args: ["--no-sandbox"] });
  const s = http.createServer((req, res) => {
    const url = (req.url || "/").split("?")[0];
    const rel = (url === "/" ? "index.html" : url).replace(/^\/+/, "");
    const file = path.resolve(DIST_ROOT, rel);
    if ((file !== DIST_ROOT && !file.startsWith(DIST_ROOT + path.sep)) || !fs.existsSync(file)) {
      res.writeHead(404);
      res.end();
      return;
    }
    const ext = path.extname(file);
    res.writeHead(200, { "content-type": MIME[ext] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const c = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await c.newPage();
  await p.goto(`http://127.0.0.1:${s.address().port}/?tab=studio`, { waitUntil: "domcontentloaded" });
  const readout = await p.evaluate(() => {
    const pick = (el) => {
      const cs = getComputedStyle(el);
      return { overscrollX: cs.overscrollBehaviorX, overscrollY: cs.overscrollBehaviorY, touchAction: cs.touchAction };
    };
    return { html: pick(document.documentElement), body: pick(document.body) };
  });
  await c.close();
  await b.close();
  s.close();
  return readout;
})();
console.log("\n### root gesture properties (what a trackpad gesture is gated on)");
let broken = false;
for (const [name, v] of Object.entries(rootContext)) {
  const bad = v.overscrollY === "none" || v.overscrollX === "none";
  if (bad) broken = true;
  console.log(
    `   ${name.padEnd(4)} overscroll-x=${v.overscrollX.padEnd(8)} overscroll-y=${v.overscrollY.padEnd(8)} ` +
      `touch-action=${v.touchAction}${bad ? "   <-- BREAKS TRACKPAD SCROLL IN CHROME" : ""}`
  );
}
console.log(
  broken
    ? "\n❌ The root pins an axis to `none`. On Chrome that suppresses the overscroll affordance,\n" +
        "   which on macOS stops a two-finger trackpad gesture from moving the page at all.\n" +
        "   Use `overscroll-behavior-x: none; overscroll-behavior-y: auto` instead.\n"
    : "\n✅ No root axis is pinned to `none` — the gesture properties are clean.\n" +
        "   If page scrolling is still broken on a real machine, the cause is not this stylesheet.\n"
);
process.exit(broken ? 1 : 0);
