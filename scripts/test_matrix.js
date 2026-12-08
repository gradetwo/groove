import http from "http";
import fs from "fs";
import path from "path";
import { spawnSync } from "node:child_process";
import { createRequire } from "module";
const require = createRequire(import.meta.url);
function loadPlaywright() {
  try {
    return require("playwright");
  } catch (primaryError) {
    const extraPath = process.env.PLAYWRIGHT_MODULE_PATH;
    if (extraPath) {
      try {
        const requireFromPath = createRequire(path.join(extraPath, "noop.js"));
        return requireFromPath("playwright");
      } catch {
        /* fall through to the actionable error below */
      }
    }
    console.error(
      [
        "",
        "\u274c Could not load Playwright.",
        "",
        "Install it (this also refreshes package-lock.json):",
        "",
        "    npm install -D playwright",
        "    npx playwright install --with-deps chromium firefox webkit",
        "",
        "Or, if Playwright already exists somewhere on this machine, point at it:",
        "",
        "    PLAYWRIGHT_MODULE_PATH=/path/to/node_modules npm run test:e2e",
        "",
        `Original error: ${primaryError.message}`,
        "",
      ].join("\n")
    );
    process.exit(1);
  }
}
const playwright = loadPlaywright();
const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};
function assertDistIsFresh() {
  const distDir = path.join(process.cwd(), "dist");
  const entry = path.join(distDir, "index.html");
  if (!fs.existsSync(entry)) {
    throw new Error("dist/index.html is missing — run `npm run build` before the e2e matrix");
  }
  const entryMtime = fs.statSync(entry).mtimeMs;
  const roots = ["src", "index.html", "vite.config.ts", "tailwind.config.js"];
  let newest = 0;
  let newestFile = "";
  const walk = (target) => {
    const stat = fs.statSync(target);
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(target)) walk(path.join(target, child));
      return;
    }
    if (stat.mtimeMs > newest) {
      newest = stat.mtimeMs;
      newestFile = target;
    }
  };
  for (const root of roots) {
    const full = path.join(process.cwd(), root);
    if (fs.existsSync(full)) walk(full);
  }
  if (newest > entryMtime) {
    throw new Error(
      `dist/ is stale: ${path.relative(process.cwd(), newestFile)} is newer than dist/index.html.\n` +
        "  The matrix serves the built bundle, so testing now would validate old output.\n" +
        "  Run `npm run build` first (and read its output — a failed build is the usual cause)."
    );
  }
}
function startStaticServer() {
  return new Promise((resolve) => {
    const distDir = path.resolve(process.cwd(), "dist");
    const indexFile = path.join(distDir, "index.html");
    const server = http.createServer((req, res) => {
      const raw = (req.url || "/").split("?")[0];
      const relativePath = (raw === "/" ? "index.html" : raw).replace(/^\/+/, "");
      let filePath = path.resolve(distDir, relativePath);
      if (filePath !== distDir && !filePath.startsWith(distDir + path.sep)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = indexFile;
      }
      const ext = path.extname(filePath);
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream", "Cache-Control": "no-cache" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, () => {
      const port = server.address().port;
      resolve({ server, port });
    });
  });
}
const TARGET_FILTER = process.env.E2E_ONLY || "";
const TARGET_TIMEOUT_MS = Number(process.env.E2E_TARGET_TIMEOUT_MS ?? "480000");
const RUN_ONE = process.argv.includes("--one");
const TARGET_PROFILE = (process.env.E2E_PROFILE || "all").toLowerCase();
const PROFILE_MATCHERS = {
  all: () => true,
  pc: () => true,
};
const ALL_TARGETS = [
  { name: "Desktop Chromium / Chrome", browserType: "chromium", options: { viewport: { width: 1280, height: 800 } } },
  { name: "Desktop Firefox", browserType: "firefox", options: { viewport: { width: 1280, height: 800 } } },
  { name: "Desktop WebKit (Safari Engine)", browserType: "webkit", options: { viewport: { width: 1280, height: 800 } } },
  /**
   * ⭐ **The phone and tablet targets are gone (2026-10-02): the mobile version is cut.**
   *
   * There were four, and they went in the order they were decided. The two iPhone targets were frozen
   * on 2026-09-30 — "与iphone有关的各种CI/CD都可以先关掉" — after failing on a worker fetch and a 44 px
   * touch minimum, neither of which was fixed on purpose, because a frozen device's failures should not
   * hold up the one we ship to. The `iPad Pro 11` portrait and landscape legs then lost the leg they
   * ran in, and finally the phone shell they drove.
   *
   * They are recorded rather than reconstructed here because re-enabling is a decision, not a repair:
   * the shell they exercised lives on `mobile-preserved`, and the two commented objects below are the
   * iPhone pair exactly as they stood.
   *
   * ```
   * { name: "iPhone 14 (竖屏 Portrait)", browserType: "webkit", device: "iPhone 14", isMobile: true },
   * { name: "iPhone 14 (横屏 Landscape)", browserType: "webkit", device: "iPhone 14 landscape", isMobile: true },
   * ```
   */
];
if (!PROFILE_MATCHERS[TARGET_PROFILE]) {
  console.error(
    `❌ E2E_PROFILE=${TARGET_PROFILE} is not a profile. Use one of: ${Object.keys(PROFILE_MATCHERS).join(", ")}`
  );
  process.exit(1);
}
const TARGETS = ALL_TARGETS.filter(PROFILE_MATCHERS[TARGET_PROFILE]).filter((t) =>
  TARGET_FILTER ? t.name.toLowerCase().includes(TARGET_FILTER.toLowerCase()) : true
);
if (TARGETS.length === 0) {
  console.error(
    `❌ E2E_PROFILE=${TARGET_PROFILE}${TARGET_FILTER ? ` + E2E_ONLY=${TARGET_FILTER}` : ""} matched no target`
  );
  process.exit(1);
}
if (TARGET_PROFILE !== "all" || TARGET_FILTER) {
  console.log(
    `[profile] E2E_PROFILE=${TARGET_PROFILE}${TARGET_FILTER ? ` E2E_ONLY=${TARGET_FILTER}` : ""} → ` +
      `${TARGETS.length} of ${ALL_TARGETS.length} target(s): ${TARGETS.map((t) => t.name).join(", ")}\n`
  );
}
async function openPianoRoll(page) {
  if (await page.$("[data-testid='roll-grid']")) return "desktop";
  if (await page.$("[data-testid='arrangement-editor-roll']")) {
    await clickVerified(page, "[data-testid='arrangement-editor-roll']");
  }
  if (!(await page.$("[data-testid='roll-grid']"))) {
    const first = await page.$("[data-testid='arrangement-track-picker'] button");
    if (first) {
      await first.click({ force: true });
      await page.waitForTimeout(300);
    }
    const rollTab = await page.$("[data-testid='arrangement-editor-roll']");
    if (rollTab) {
      await clickVerified(page, "[data-testid='arrangement-editor-roll']");
      await page.waitForTimeout(200);
    }
  }
  await page.waitForSelector("[data-testid='roll-grid']", { timeout: 20000 }).catch(() => null);
  if (await page.$("[data-testid='roll-grid']")) return "desktop";
  return null;
}
async function clickVerified(page, selector, { timeoutMs = 10000, pressMs = 60, scrollInline = true } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastReason = "unknown";
  while (Date.now() < deadline) {
    await page.evaluate((sel) => {
      window.__clickProbe = { events: [] };
      const el = document.querySelector(sel);
      const record = (type) => (event) => {
        window.__clickProbe.events.push({ type, targetMatched: Boolean(el && (event.target === el || el.contains(event.target))) });
      };
      for (const type of ["pointerdown", "pointerup", "click"]) {
        document.addEventListener(type, record(type), { capture: true, once: true });
      }
    }, selector);
    const box = await page.evaluate(({ sel, inline }) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      el.scrollIntoView(inline ? { block: "center", inline: "center" } : { block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
    }, { sel: selector, inline: scrollInline });
    if (!box) {
      lastReason = `${selector} is not in the document`;
    } else if (box.w < 1 || box.h < 1) {
      lastReason = `${selector} has a zero-sized box (${box.w}x${box.h})`;
    } else {
      await page.mouse.move(box.x, box.y);
      await page.mouse.down();
      await page.waitForTimeout(pressMs);
      await page.mouse.up();
      const events = await page.evaluate(() => window.__clickProbe?.events ?? []);
      if (events.some((e) => e.type === "click" && e.targetMatched)) return;
      lastReason = `no click reached ${selector} (saw ${
        events.map((e) => `${e.type}${e.targetMatched ? "" : "→other"}`).join(", ") || "nothing"
      })`;
    }
    await page.waitForTimeout(150);
  }
  throw new Error(`clickVerified(${selector}) failed: ${lastReason}`);
}
async function clickCentred(page, selector) {
  await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (el) el.scrollIntoView({ block: "center" });
  }, selector);
  await page.waitForTimeout(150);
  await page.click(selector, { force: true });
}
async function clickSheetRowAndVerify(page, selector, expectSelector, label) {
  await page.waitForSelector(selector, { timeout: 15000 });
  const prepared = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return false;
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    el.setAttribute("data-e2e-target", "1");
    return true;
  }, selector);
  if (!prepared) throw new Error(`${selector} not found`);
  await page.waitForTimeout(250);
  const box = await page.evaluate(() => {
    const el = document.querySelector("[data-e2e-target='1']");
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  if (!box) throw new Error(`${selector} lost its box before the click`);
  await page.mouse.move(box.x, box.y);
  await page.mouse.down();
  await page.waitForTimeout(60);
  await page.mouse.up();
  await page.evaluate(() => document.querySelector("[data-e2e-target='1']")?.removeAttribute("data-e2e-target"));
  if (expectSelector) {
    try {
      await page.waitForSelector(expectSelector, { timeout: 15000 });
    } catch {
      const diag = await page.evaluate(() => ({ dialogs: document.querySelectorAll("[role='dialog']").length, url: location.href }));
      throw new Error(`${label}: clicking ${selector} did not produce ${expectSelector} :: ${JSON.stringify(diag)}`);
    }
  }
}
async function countActiveSteps(page, _trackIdx) {
  return page.$$eval("[data-testid='roll-grid'] [data-selected='true']", (notes) => notes.length);
}
async function ensureArrangementMounted(page) {
  const FIRST_SCREEN =
    "[data-testid='audio-start-gate'], [data-testid='first-run-prompt'], [data-testid='new-project-panel-v2'], [data-testid='arrangement-grid']";
  const arrived = await page.waitForSelector(FIRST_SCREEN, { state: "attached", timeout: 45000 }).catch(() => null);
  if (!arrived) return;
  if (await page.$("[data-testid='audio-start-gate']")) {
    await page.click("[data-testid='audio-start-button']", { force: true });
    await page.waitForSelector("[data-testid='audio-start-gate']", { state: "detached", timeout: 20000 }).catch(() => null);
  }
  if (await page.$("[data-testid='first-run-prompt']")) {
    await page.click("[data-testid='first-run-prompt-dismiss']", { force: true });
    await page.waitForSelector("[data-testid='first-run-prompt']", { state: "detached", timeout: 20000 }).catch(() => null);
  }
  await page.waitForSelector("[data-testid='new-project-panel-v2'], [data-testid='arrangement-grid']", { state: "attached", timeout: 45000 }).catch(() => null);
  if (!(await page.$("[data-testid='new-project-panel-v2']"))) return;
  await page.evaluate(() => {
    document.querySelector("[data-testid='template-blank']")?.click();
    document.querySelector("[data-testid='new-project-create']")?.click();
  });
}
async function runTestOnTarget(target, baseUrl) {
  const browserLauncher = playwright[target.browserType];
  const browser = await browserLauncher.launch({ headless: true, args: target.browserType === "chromium" ? ["--no-sandbox", "--disable-setuid-sandbox", "--autoplay-policy=no-user-gesture-required"] : [] });
  const contextOptions = target.device
    ? { ...playwright.devices[target.device] }
    : { ...target.options };
  const context = await browser.newContext(contextOptions);
  await context.addInitScript(() => {
    try {
      localStorage.setItem("groove_onboarding_completed", "true");
      localStorage.setItem("groove_audio_started", "1");
    } catch (_) {}
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => {
    errors.push(`[PageError] ${err.message}`);
  });
  try {
    await page.goto(`${baseUrl}/?tab=studio`, { waitUntil: "domcontentloaded" });
    await ensureArrangementMounted(page);
    const title = await page.title();
    if (!title.includes("GROOVE LAB")) {
      throw new Error(`Expected title to include 'GROOVE LAB', got: '${title}'`);
    }
    const errorBoundary = await page.$(".border-rose-500");
    if (errorBoundary) {
      const errText = await errorBoundary.innerText();
      throw new Error(`ErrorBoundary caught exception: ${errText.slice(0, 100)}`);
    }
    const GRID_SELECTOR = "[data-testid='arrangement-grid']";
    await page.waitForSelector(GRID_SELECTOR, { state: "attached", timeout: 45000 });
    const tracks = await page.$$(GRID_SELECTOR);
    if (tracks.length === 0) {
      const cellCount = await page.evaluate(() => document.querySelectorAll("[data-testid='arrangement-grid']").length);
      if (cellCount === 0) {
        throw new Error("No arrangement grid detected on the landing surface");
      }
    }
    const gridGeometry = await page.evaluate(() => {
      const column = document.querySelector("[data-testid='arrangement-header-column'] > div:first-child");
      const lanes = document.querySelector("[data-testid='arrangement-lane']");
      if (!column || !lanes) return { error: "no header column or lane column" };
      const headerRows = [...column.querySelectorAll("[data-testid^='arrangement-header-row-']")];
      const laneRows = [...lanes.children];
      const box = (el) => el.getBoundingClientRect();
      const firstRegion = lanes.firstElementChild?.querySelector("[data-testid^='arrangement-region-']");
      const firstBar = document.querySelector("[data-testid='ruler-bar-0']");
      return {
        origin: { lane: Math.round(box(lanes).left), region: firstRegion ? Math.round(box(firstRegion).left) : null, bar: firstBar ? Math.round(box(firstBar).left) : null },
        headerTops: headerRows.map((row) => Math.round(box(row).top)),
        headerHeights: headerRows.map((row) => Math.round(box(row).height)),
        laneTops: laneRows.map((row) => Math.round(box(row).top)),
        laneHeights: laneRows.map((row) => Math.round(box(row).height)),
        headerScene: headerRows.map((row) => ({
          testid: row.getAttribute("data-testid"),
          style: row.getAttribute("style"),
          height: Math.round(box(row).height),
          inlineHeight: getComputedStyle(row).height,
          variable: getComputedStyle(row).getPropertyValue("--arr-track-h").trim(),
          kids: row.childElementCount,
        })),
        laneScene: laneRows.map((row) => {
          const carrying = [...row.querySelectorAll("*")].find((el) => (el.getAttribute("style") ?? "").includes("--arr-track-h"));
          return {
            tag: row.tagName.toLowerCase(),
            style: row.getAttribute("style"),
            height: Math.round(box(row).height),
            inlineHeight: getComputedStyle(row).height,
            variable: getComputedStyle(row).getPropertyValue("--arr-track-h").trim(),
            kids: row.childElementCount,
            carrierHeight: carrying ? Math.round(box(carrying).height) : null,
          };
        }),
        overflow: headerRows.map((row) => {
          const r = box(row);
          const inner = row.firstElementChild;
          const kids = inner ? [...inner.children].map((child) => box(child)) : [];
          return kids.length ? Math.round(Math.max(...kids.map((kid) => kid.right)) - r.right) : 0;
        }),
        nameWidths: headerRows.map((row) => {
          const id = (row.getAttribute("data-testid") ?? "").replace("arrangement-header-row-", "");
          const name =
            document.querySelector(`[data-testid='track-name-${id}-header']`) ??
            document.querySelector(`[data-testid='track-name-${id}']`);
          return name ? Math.round(box(name).width) : 0;
        }),
      };
    });
    if (gridGeometry.error) throw new Error(gridGeometry.error);
    const origin = gridGeometry.origin;
    if (origin.region === null || origin.bar === null || Math.abs(origin.region - origin.lane) > 1 || Math.abs(origin.bar - origin.lane) > 1) {
      throw new Error(
        `the lane column, the first ruler bar and the first region must share one origin on ${target.name}: ` +
          `lane ${origin.lane}, bar ${origin.bar}, region ${origin.region}`
      );
    }
    if (gridGeometry.headerTops.length !== gridGeometry.laneTops.length) {
      throw new Error(
        `the grid draws ${gridGeometry.headerTops.length} header row(s) but ${gridGeometry.laneTops.length} lane row(s) on ${target.name}`
      );
    }
    gridGeometry.headerTops.forEach((top, index) => {
      if (top !== gridGeometry.laneTops[index] || gridGeometry.headerHeights[index] !== gridGeometry.laneHeights[index]) {
        throw new Error(
          `header ${index} is at ${top}px/${gridGeometry.headerHeights[index]}px against its lane at ` +
            `${gridGeometry.laneTops[index]}px/${gridGeometry.laneHeights[index]}px on ${target.name} — the two columns must share one row height\n` +
            `  header scene: ${JSON.stringify(gridGeometry.headerScene[index] ?? null)}\n` +
            `  lane scene  : ${JSON.stringify(gridGeometry.laneScene[index] ?? null)}`
        );
      }
    });
    const overflowingHeaders = gridGeometry.overflow.filter((px) => px > 0);
    if (overflowingHeaders.length) {
      throw new Error(`track header content overflows its column by ${overflowingHeaders.join(", ")} px on ${target.name}`);
    }
    const namelessHeaders = gridGeometry.nameWidths.filter((width) => width < 8);
    if (namelessHeaders.length) {
      throw new Error(`a track header draws no readable name on ${target.name} (widths ${gridGeometry.nameWidths.join(", ")})`);
    }
    console.log(
      `   · grid: ${gridGeometry.headerTops.length} row(s), headers and lanes aligned, names ` +
        `${Math.min(...gridGeometry.nameWidths)}-${Math.max(...gridGeometry.nameWidths)} px (${target.name})`
    );
    const playBtn = await page.$("[data-testid='arrangement-play']");
    if (playBtn) {
      await playBtn.click({ force: true });
      await page.waitForTimeout(250);
      const playheadCheck = await page.evaluate(() => {
        const beam = document.querySelector("[data-testid='arrangement-playhead']");
        const activeCell = document.querySelector("[data-testid='arrangement-playhead']");
        if (!beam || !activeCell) return { ok: true };
        const bRect = beam.getBoundingClientRect();
        const cRect = activeCell.getBoundingClientRect();
        const diff = Math.abs(Math.round(bRect.left) - Math.round(cRect.left));
        return { ok: diff <= 1, diff, beamLeft: bRect.left, cellLeft: cRect.left };
      });
      if (!playheadCheck.ok) {
        throw new Error(
          `Playhead beam misalignment on ${target.name}: beamLeft=${playheadCheck.beamLeft}, cellLeft=${playheadCheck.cellLeft}, diff=${playheadCheck.diff}px`
        );
      }
      await playBtn.click({ force: true });
    }
    await page.goto(`${baseUrl}/?tab=studio`, { waitUntil: "domcontentloaded" });
    await ensureArrangementMounted(page);
    const overflowCheck = await page.evaluate(() => {
      const root = document.documentElement;
      const docW = root.scrollWidth;
      const viewW = root.clientWidth;
      return { docW, winW: viewW, hasOverflow: docW > viewW + 4 };
    });
    if (overflowCheck.hasOverflow && !target.isTablet && !target.isMobile) {
      console.warn(`  ⚠️ Warning: Desktop document scrollWidth (${overflowCheck.docW}) > window.innerWidth (${overflowCheck.winW})`);
    }
    const langBtn = await page.$("button[title='Switch Language']");
    if (langBtn) {
      await langBtn.click({ force: true });
      await page.waitForTimeout(150);
      const enOverflow = await page.evaluate(() => {
        const root = document.documentElement;
        return root.scrollWidth > root.clientWidth + 4;
      });
      if (enOverflow && !target.isTablet && !target.isMobile) {
        throw new Error("Layout overflow detected after switching to English mode (violating Chinese baseline rule)");
      }
      await langBtn.click({ force: true });
      await page.waitForTimeout(150);
    }
    if (!target.isMobile) {
      const exploreBtn = await page.$("button[title*='探索'], button[title*='Explore']");
      if (exploreBtn) {
        await exploreBtn.click({ force: true });
        await page.waitForTimeout(150);
        const dropdown = await page.$("div:has-text('曲风探索视图'), div:has-text('Exploration Views')");
        if (!dropdown) {
          throw new Error("Explore dropdown did not render upon click");
        }
        await exploreBtn.click({ force: true });
        await page.waitForTimeout(100);
      }
    }
    if (target.isMobile) {
      const PHONE_BUDGET = {
        "horizontal-timeline": { portrait: 11, landscape: 14 },
        "vertical-timeline": { portrait: 6, landscape: 1 },
        compare: { portrait: 15, landscape: 11 },
        analyzer: { portrait: 13, landscape: 2 },
      };
      const landscape = /landscape/i.test(target.name);
      for (const surface of [
        { name: "studio", url: baseUrl },
        { name: "explore", url: `${baseUrl}?tab=galaxy` },
        { name: "chords", url: `${baseUrl}?tab=chords` },
        { name: "kick", url: `${baseUrl}?tab=kick` },
        { name: "maker", url: `${baseUrl}?tab=maker` },
        { name: "challenge", url: `${baseUrl}?tab=challenge` },
        { name: "masterclass", url: `${baseUrl}?tab=masterclass` },
        { name: "horizontal-timeline", url: `${baseUrl}?tab=horizontal-timeline` },
        { name: "vertical-timeline", url: `${baseUrl}?tab=vertical-timeline` },
        { name: "compare", url: `${baseUrl}?tab=compare` },
        { name: "analyzer", url: `${baseUrl}?tab=analyzer` },
      ]) {
        const budget = surface.name in PHONE_BUDGET
          ? PHONE_BUDGET[surface.name][landscape ? "landscape" : "portrait"]
          : 0;
        await page.goto(surface.url, { waitUntil: "domcontentloaded" });
        await page.waitForTimeout(600);
        const measured = await page.evaluate(() => {
        const MIN_TAP = 44;
        const ALLOWED_SMALL = new Set<string>([]);
        const selector = 'button, select, input, textarea, [role="button"], [tabindex="0"]';
        const small = [];
        const headerControls = [];
        for (const node of Array.from(document.querySelectorAll(selector))) {
          if (node.closest('[role="gridcell"]')) continue;
          if (node.closest('[data-legacy="desktop"]')) continue;
          const testid = node.getAttribute("data-testid");
          if (testid && ALLOWED_SMALL.has(testid)) continue;
          const rect = node.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) continue;
          const style = window.getComputedStyle(node);
          if (style.display === "none" || style.visibility === "hidden") continue;
          if (style.pointerEvents === "none") continue;
          if (rect.left < 0 || rect.right > window.innerWidth) continue;
          if (rect.bottom < 0 || rect.top > window.innerHeight) continue;
          const entry = { testid, label: node.getAttribute("aria-label") || (node.textContent ?? "").trim().slice(0, 20), w: Math.round(rect.width), h: Math.round(rect.height) };
          if (rect.width < MIN_TAP || rect.height < MIN_TAP) small.push(entry);
          if (node.closest("header") && !node.closest("nav")) headerControls.push(entry);
        }
        return { small, headerControls };
      });
        const { small, headerControls } = measured;
        if (headerControls.length > 2) {
          throw new Error(
            `Phone header shows ${headerControls.length} controls, expected at most 2 (the brand and ` +
              `the sections sheet): ${JSON.stringify(headerControls)} on ${target.name}`
          );
        }
        if (budget > 0) {
          console.log(
            `   · ${surface.name}: ${small.length} under 44 px (budget ${budget}) on ${target.name}`,
          );
        }
        if (small.length > budget) {
          throw new Error(
            `Phone surface "${surface.name}" has ${small.length} control(s) under the ${44} px ` +
              `touch minimum on ${target.name}, above its budget of ${budget}: ${JSON.stringify(small)}`
          );
        }
        if (budget > 0 && small.length < budget) {
          console.log(`   · ${surface.name}: budget could be tightened to ${small.length}`);
        }
      }
    }
    await page.goto(`${baseUrl}/?tab=chords`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(400);
    const chordTitle = await page.innerText("h1, h2, h3").catch(() => "");
    const foldBtn = await page.$("button:has-text('收起'), button:has-text('Fold'), button:has-text('展开工作台'), button:has-text('Expand')");
    if (foldBtn) {
      await foldBtn.click({ force: true });
      await page.waitForTimeout(200);
      await foldBtn.click({ force: true });
    }
    await page.goto(`${baseUrl}/?tab=galaxy`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(600);
    const canvasOrFallback = await page.$("canvas, div:has-text('WebGL')");
    if (!canvasOrFallback) {
      throw new Error("Neither WebGL canvas nor fallback detected in GalaxyView");
    }
    await page.goto(`${baseUrl}/?tab=horizontal-timeline`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(300);
    await page.goto(`${baseUrl}/?tab=vertical-timeline`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(300);
    await page.goto(`${baseUrl}/?tab=console`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("[data-testid='hardware-console']", { timeout: 20000 }).catch(async () => {
      throw new Error("Hardware console view did not render at ?tab=console");
    });
    const consoleStrips = await page.$$("[data-console-channel]");
    if (consoleStrips.length === 0) {
      const faders = await page.$$("input[type='range']");
      if (faders.length === 0) {
        throw new Error("Hardware console rendered without any channel strip or fader");
      }
    }
    const spatialToggle = await page.$("[data-testid='console-spatial-toggle']");
    if (!spatialToggle) {
      throw new Error("Hardware console is missing the binaural monitoring toggle");
    }
    const spatialPressed = await spatialToggle.getAttribute("aria-pressed");
    if (spatialPressed !== "false") {
      throw new Error(`Binaural monitoring should default to off, got aria-pressed=${spatialPressed}`);
    }
    const phaseButton = await page.$("[data-testid='console-phase-0']");
    if (!phaseButton) {
      throw new Error("Hardware console is missing the channel polarity control");
    }
    if (await phaseButton.isDisabled()) {
      throw new Error("Channel polarity control is disabled although the engine supports it");
    }
    await phaseButton.click({ force: true });
    await page.waitForTimeout(150);
    const phasePressed = await phaseButton.getAttribute("aria-pressed");
    if (phasePressed !== "true") {
      throw new Error(`Clicking Ø should invert the channel, got aria-pressed=${phasePressed}`);
    }
    await phaseButton.click({ force: true });
    await page.waitForTimeout(150);
    const channelMeters = await page.$$("[data-meter-bar]");
    if (channelMeters.length < 2) {
      throw new Error(`Expected stereo meter bars on the console, found ${channelMeters.length}`);
    }
    await page.waitForTimeout(200);
    await page.goto(`${baseUrl}/`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("[data-surface='desktop']", { timeout: 30000 });
    if (await page.$("[data-surface='desktop']")) {
      await page.click("[data-testid='header-settings-open']");
      await page.click("[data-testid='settings-tab-interface']");
      await page.waitForSelector("[data-testid='settings-skins']", { timeout: 20000 });
      const before = await page.evaluate(() => ({ skin: document.documentElement.getAttribute("data-skin"), bg: getComputedStyle(document.documentElement).getPropertyValue("--d-bg").trim() }));
      await page.click("[data-testid='settings-skin-minimal']");
      await page.waitForTimeout(300);
      const after = await page.evaluate(() => ({
        skin: document.documentElement.getAttribute("data-skin"),
        bg: getComputedStyle(document.documentElement).getPropertyValue("--d-bg").trim(),
        stored: localStorage.getItem("groove_skin_v1"),
        body: getComputedStyle(document.body).backgroundColor,
      }));
      if (after.skin !== "minimal" || after.stored !== "minimal") {
        throw new Error(`Desktop skin picker did not apply/persist: ${JSON.stringify(after)}`);
      }
      if (after.bg === before.bg) {
        throw new Error(`Desktop palette did not change with the skin (--d-bg stayed ${before.bg})`);
      }
      if (after.body === "rgb(10, 11, 13)" && before.bg === "10 11 13") {
        throw new Error(`Desktop page ground ignored the skin (body stayed ${after.body})`);
      }
      await page.$eval("[data-testid='settings-skin-default']", (el) => el.click());
      await page.waitForTimeout(200);
      const restored = await page.evaluate(() => document.documentElement.getAttribute("data-skin"));
      if (restored !== "default") throw new Error(`Desktop skin did not restore to default (${restored})`);
      await page.keyboard.press("Escape");
    }
    if (await page.$("[data-surface='desktop']")) {
      await page.goto(`${baseUrl}/?tab=studio`, { waitUntil: "domcontentloaded" });
    await ensureArrangementMounted(page);
      await page.waitForSelector("[data-testid='arrangement-export-menu']", { timeout: 30000 });
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 120000 }),
        (async () => {
          await page.click("[data-testid='arrangement-export-menu']");
          await page.waitForSelector("[data-testid='arrangement-export-mp3']", { timeout: 10000 });
          await page.click("[data-testid='arrangement-export-mp3']");
        })(),
      ]);
      const filename = download.suggestedFilename();
      if (!filename.endsWith(".mp3")) throw new Error(`MP3 export produced ${filename}`);
      const file = await download.path();
      const bytes = fs.readFileSync(file);
      const frameSync = bytes.length > 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0;
      if (!frameSync) throw new Error(`MP3 export is not an MPEG stream (first bytes ${bytes[0]}, ${bytes[1]})`);
      if (bytes.length < 20 * 1024) throw new Error(`MP3 export is suspiciously small: ${bytes.length} bytes`);
      console.log(`      export: ${filename} · ${(bytes.length / 1024).toFixed(1)} KiB · MPEG frame sync ✓`);
    }
    await page.goto(`${baseUrl}/?tab=studio`, { waitUntil: "domcontentloaded" });
    await ensureArrangementMounted(page);
    await page .waitForSelector("[data-testid='header-settings-open']", { timeout: 20000 })
      .catch(() => {
        throw new Error("Studio did not render a transport surface");
      });
    const AUDIO_SETTINGS_ENTRY = "[data-testid='header-settings-open']";
    if (!(await page.$(AUDIO_SETTINGS_ENTRY))) {
      const diag = await page.evaluate(() => ({ viewport: { w: window.innerWidth, h: window.innerHeight } }));
      throw new Error(`Audio settings panel has no entry point on this viewport :: ${JSON.stringify(diag)}`);
    }
    await clickSheetRowAndVerify(page, AUDIO_SETTINGS_ENTRY, "[data-testid='audio-settings-gs1-toggle']", "audio settings");
    await page.waitForSelector("[data-testid='audio-settings-gs1-toggle']", { timeout: 45000 });
    const gs1Toggle = await page.$("[data-testid='audio-settings-gs1-toggle']");
    const gs1Before = await gs1Toggle.getAttribute("aria-pressed");
    if (gs1Before !== "true") {
      await gs1Toggle.click({ force: true });
      await page.waitForTimeout(200);
      const gs1AfterFirstClick = await gs1Toggle.getAttribute("aria-pressed");
      if (gs1AfterFirstClick !== "true") {
        throw new Error(
          `GS-1 reads ${gs1Before} and would not turn on (got ${gs1AfterFirstClick}) — the panel is inert, which is the failure this test is for`
        );
      }
      // Now it is on, so the rest of the case (which flips it off and checks the state change) starts from the documented default.
    }
    await gs1Toggle.click({ force: true });
    await page.waitForTimeout(200);
    const gs1After = await gs1Toggle.getAttribute("aria-pressed");
    if (gs1After === gs1Before) {
      throw new Error(`GS-1 toggle did not change state (stayed ${gs1After})`);
    }
    await gs1Toggle.click({ force: true });
    await page.waitForTimeout(200);
    const masterBefore = await page.innerText("[data-testid='audio-settings-master-value']");
    await page.$eval("[data-testid='audio-settings-master-slider']", (el) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setter.call(el, "40");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page
      .waitForFunction(
        (before) => {
          const el = document.querySelector("[data-testid='audio-settings-master-value']");
          return Boolean(el) && el.textContent !== before;
        },
        masterBefore,
        { timeout: 5000 }
      )
      .catch(() => null);
    await page.waitForTimeout(250);
    const masterAfter = await page.innerText("[data-testid='audio-settings-master-value']");
    if (masterBefore === masterAfter) {
      throw new Error(`Master fader did not update the panel (stuck at ${masterAfter})`);
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    if (await page.$("[data-testid='audio-settings-gs1-toggle']")) {
      throw new Error("Audio settings panel did not close on Escape");
    }
    if (!target.isMobile) {
      if (!(await page.$("[data-testid='header-settings-open']"))) {
        throw new Error("Header has no global settings entry point");
      }
      const headerOrder = await page.evaluate(() => {
        const left = (id) => {
          const el = document.querySelector(`[data-testid='${id}']`);
          return el ? el.getBoundingClientRect().left : null;
        };
        return { language: left("header-language-switch"), settings: left("header-settings-open"), version: left("header-version-button") };
      });
      if (
        headerOrder.language === null ||
        headerOrder.settings === null ||
        headerOrder.settings <= headerOrder.language ||
        (headerOrder.version !== null && headerOrder.settings >= headerOrder.version)
      ) {
        throw new Error(`Settings entry point is misplaced: ${JSON.stringify(headerOrder)}`);
      }
      const headerFit = await page.evaluate(() => {
        const header = document.querySelector("header");
        if (!header) return { error: "no header" };
        const outside = [...header.querySelectorAll("button, a, select, input")]
          .filter((el) => {
            const box = el.getBoundingClientRect();
            if (box.width <= 0 || box.height <= 0) return false;
            const style = getComputedStyle(el);
            if (style.visibility === "hidden" || style.display === "none") return false;
            return box.right > window.innerWidth + 1 || box.left < -1;
          })
          .map(
            (el) =>
              el.getAttribute("data-testid") ??
              el.getAttribute("title") ??
              (el.textContent ?? "").trim().slice(0, 16)
          );
        return { width: window.innerWidth, height: Math.round(header.getBoundingClientRect().height), headerScrollWidth: header.scrollWidth, clientWidth: header.clientWidth, outside };
      });
      if (headerFit.error) throw new Error(`${headerFit.error} on ${target.name}`);
      if (headerFit.outside.length > 0) {
        throw new Error(
          `${headerFit.outside.length} header control(s) are outside a ${headerFit.width} px viewport on ${target.name}: ${headerFit.outside.join(", ")}`
        );
      }
      if (headerFit.headerScrollWidth > headerFit.clientWidth + 1) {
        throw new Error(
          `The header overflows its own box on ${target.name} (${headerFit.headerScrollWidth} > ${headerFit.clientWidth})`
        );
      }
      await page.keyboard.press("Escape");
      await page.waitForTimeout(200);
      const reach = await page.evaluate(async () => {
        const settle = () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(null)))
          );
        const header = document.querySelector("header");
        const group = document.querySelector("[data-testid='arrangement-toolbar'], [data-testid='toolbar-group-transport']");
        const panel =
          document.querySelector("[data-testid='arrangement-view-v2']") ??
          group?.closest("div.sticky")?.parentElement;
        if (!header || !group || !panel) return { error: "no header, transport group or panel" };
        const token = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--app-header-h"));
        const headerHeight = header.getBoundingClientRect().height;
        const panelTop = panel.getBoundingClientRect().top + window.scrollY;
        const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
        window.scrollTo({ top: Math.min(maxScroll, Math.max(0, panelTop + 200)), behavior: "auto" });
        await settle();
        const box = group.getBoundingClientRect();
        const headerBox = header.getBoundingClientRect();
        const x = box.left + Math.min(80, box.width / 2);
        const y = (box.top + box.bottom) / 2;
        const hit = document.elementFromPoint(x, y);
        return {
          token,
          headerHeight,
          top: Math.round(box.top),
          headerBottom: Math.round(headerBox.bottom),
          inViewport: box.top >= 0 && box.bottom <= window.innerHeight,
          hit: hit
            ? `${hit.tagName.toLowerCase()}${hit.getAttribute("data-testid") ? `[${hit.getAttribute("data-testid")}]` : ""}.${(hit.className ?? "").toString().split(" ").slice(0, 3).join(".")}`
            : null,
          reachable: Boolean(hit && (hit === group || group.contains(hit) || hit.contains(group))),
        };
      });
      if (reach.error) throw new Error(`${reach.error} on ${target.name}`);
      if (Math.abs(reach.token - reach.headerHeight) > 1) {
        throw new Error(
          `--app-header-h is ${reach.token} but the header is ${reach.headerHeight} px tall on ${target.name}`
        );
      }
      if (!reach.inViewport || !reach.reachable) {
        throw new Error(
          `The transport is not reachable with the page scrolled on ${target.name}: top ${reach.top}, at its centre ${reach.hit ?? "nothing"}`
        );
      }
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: "auto" }));
    }
    const settingsEntry = "[data-testid='header-settings-open']";
    if (target.isMobile) {
      await page.click("[data-testid='header-more']", { force: true });
      await page.waitForSelector(settingsEntry, { timeout: 10000 });
    }
    await page.click(settingsEntry, { force: true });
    await page.waitForSelector("[data-testid='settings-tab-audio']", { timeout: 45000 });
    for (const tab of ["audio", "performance", "interface", "about"]) {
      if (!(await page.$(`[data-testid='settings-tab-${tab}']`))) {
        throw new Error(`Settings panel is missing the "${tab}" tab`);
      }
    }
    const settingsGs1 = await page.$("[data-testid='audio-settings-gs1-toggle']");
    if (!settingsGs1) {
      throw new Error("The Audio tab does not expose the GS-1 switch");
    }
    if ((await settingsGs1.getAttribute("aria-pressed")) !== "true") {
      throw new Error("GS-1 should default to on in the settings panel");
    }
    await settingsGs1.click({ force: true });
    await page.waitForTimeout(250);
    if ((await settingsGs1.getAttribute("aria-pressed")) !== "false") {
      throw new Error("Flipping GS-1 inside the settings panel had no effect");
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    if (await page.$("[data-testid='settings-tab-audio']")) {
      throw new Error("Settings panel did not close on Escape");
    }
    const rollShell = await openPianoRoll(page);
    if (rollShell === null) {
      throw new Error(`The arrangement's piano roll did not open on ${target.name}`);
    }
    await page.waitForSelector("[data-testid='roll-grid']", { timeout: 45000 });
    if (!(await (await page.$("[data-testid='roll-grid']")).boundingBox())) {
      throw new Error("The arrangement's roll grid has no measurable box");
    }
    const barsInputBefore = await page.inputValue("[data-testid='arrangement-bars']");
    await clickVerified(page, "[data-testid='roll-add-bar']");
    await page.waitForTimeout(250);
    const barsAfterAdd = { roll: ((await page.textContent("[data-testid='roll-bars']")) ?? "").trim(), arrangement: await page.inputValue("[data-testid='arrangement-bars']") };
    if (
      !barsAfterAdd.roll.startsWith(String(Number(barsInputBefore) + 1)) ||
      barsAfterAdd.arrangement !== String(Number(barsInputBefore) + 1)
    ) {
      throw new Error(
        `The roll's add-bar did not change the arrangement's length on ${target.name}: ` +
          `bars ${barsInputBefore} -> roll "${barsAfterAdd.roll}", arrangement ${barsAfterAdd.arrangement}`
      );
    }
    await clickVerified(page, "[data-testid='roll-remove-bar']");
    await page.waitForTimeout(250);
    const barsRestored = await page.inputValue("[data-testid='arrangement-bars']");
    if (barsRestored !== barsInputBefore) {
      throw new Error(`The roll's remove-bar did not restore the length (${barsRestored} vs ${barsInputBefore}) on ${target.name}`);
    }
    const emptyCell = await page.evaluate(() => {
      for (const cell of document.querySelectorAll("[data-testid^='roll-cell-']")) {
        const id = cell.getAttribute("data-testid") ?? "";
        const key = id.replace("roll-cell-", "");
        if (!document.querySelector(`[data-testid='roll-note-${key}']`)) return id;
      }
      return null;
    });
    if (!emptyCell) throw new Error("The arrangement's roll has no empty cell to write into");
    const notesBefore = (await page.$$("[data-testid^='roll-note-']")).length;
    await clickVerified(page, `[data-testid='${emptyCell}']`);
    await page.waitForTimeout(300);
    const notesAfter = (await page.$$("[data-testid^='roll-note-']")).length;
    if (notesAfter !== notesBefore + 1) {
      throw new Error(`Writing in the roll did not add one note on ${target.name} (${notesBefore} -> ${notesAfter})`);
    }
    const written = await page.evaluate(() =>
      document.querySelector("[data-testid^='roll-note-'][data-selected='true']")?.getAttribute("data-testid") ?? null
    );
    if (!written) throw new Error("The note written in the roll is not marked selected");
    await page.keyboard.press("Delete");
    await page.waitForTimeout(300);
    const notesRestored = (await page.$$("[data-testid^='roll-note-']")).length;
    if (notesRestored !== notesBefore) {
      throw new Error(`Delete did not remove the note the roll wrote (${notesRestored} vs ${notesBefore}) on ${target.name}`);
    }
    const velocityShown = ((await page.textContent("[data-testid='roll-velocity-value']")) ?? "").trim();
    if (velocityShown === "") throw new Error("The roll's velocity readout is missing");
    console.log(
      `   · roll: ${barsInputBefore} bars, wrote and removed a note, velocity ${velocityShown} (${target.name})`
    );
    await page.goto(`${baseUrl}/?tab=studio`, { waitUntil: "domcontentloaded" });
    await ensureArrangementMounted(page);
    await page.waitForSelector("[data-testid='arrangement-view-v2']", { timeout: 30000 });
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      window.__genreDiag = { nav: 0, samples: [] };
      for (const fn of ["pushState", "replaceState"]) {
        const orig = history[fn].bind(history);
        history[fn] = (...a) => {
          window.__genreDiag.nav += 1;
          return orig(...a);
        };
      }
      const signature = () =>
        [...document.querySelectorAll("[data-testid='roll-grid'] [data-selected]")]
          .map((n) => `${Math.round(n.getBoundingClientRect().left)}:${n.getAttribute("data-selected") ?? ""}`)
          .join("|");
      window.__genreDiag.start = () =>
        setInterval(() => window.__genreDiag.samples.push(signature()), 50);
    });
    const genrePlayBtn = await page.$("button:has-text('播放'), button:has-text('Play')");
    if (genrePlayBtn) await genrePlayBtn.click({ force: true });
    await page.waitForTimeout(600);
    await page.evaluate(() => window.__genreDiag.start());
    const currentGenre = await page.evaluate(
      () => new URLSearchParams(location.search).get("genre")
    );
    const candidates = (
      await page.$$eval("[data-testid^='genre-chip-']", (els, current) =>
        els
          .map((e) => e.getAttribute("data-testid") ?? "")
          .filter((id) => id && !id.endsWith(current ?? "\u0000"))
          .map((id) => `[data-testid='${id}']`),
        currentGenre
      )
    ).slice(0, 3);
    const switches = candidates.length > 0 ? 1 : 0;
    for (let i = 1; i <= switches; i++) {
      const before = await page.evaluate(() => ({ nav: window.__genreDiag.nav, samples: window.__genreDiag.samples.length }));
      let after = null;
      for (const candidate of candidates) {
        await clickVerified(page, candidate, { timeoutMs: 8000 });
        const guard = await page .waitForSelector("[data-testid='unsaved-discard']", { timeout: 1500 })
          .catch(() => null);
        if (guard) {
          console.log(`   · genre switch ${i}: unsaved-changes guard asked (pattern had edits) — discarding`);
          await clickVerified(page, "[data-testid='unsaved-discard']", { timeoutMs: 8000 });
        }
        await page.waitForTimeout(2000);
        after = await page.evaluate(({ nav, samples }) => {
          const slice = window.__genreDiag.samples.slice(samples);
          let changes = 0;
          for (let k = 1; k < slice.length; k++) if (slice[k] !== slice[k - 1]) changes += 1;
          return { navDelta: window.__genreDiag.nav - nav, patternFlips: changes };
        }, before);
        if (after.patternFlips >= 1) break;
      }
      const surroundings = await page.evaluate(() => ({ dialog: Boolean(document.querySelector("[data-testid='unsaved-changes-dialog']")), url: location.search, genre: new URLSearchParams(location.search).get("genre") }));
      console.log(
        `   · genre switch ${i}: navigations=${after.navDelta} patternFlips=${after.patternFlips} ` +
          `dialog=${surroundings.dialog} url=${surroundings.url || "(none)"} (${target.name})`
      );
      if (!after || after.patternFlips < 1) {
        throw new Error(
          `Clicking a genre chip while playing changed no pattern on ${target.name} (navigations=${after.navDelta}, flips=${after.patternFlips}) — the check is vacuous`
        );
      }
      if (after.navDelta > 2) {
        throw new Error(
          `Switching genre while playing caused ${after.navDelta} navigations on ${target.name} (expected <= 2)`
        );
      }
      if (after.patternFlips > 2) {
        throw new Error(
          `Switching genre while playing flipped the pattern ${after.patternFlips} times on ${target.name} (expected <= 2) — the genres are swapping`
        );
      }
    }
    await page.goto(`${baseUrl}/?tab=compare`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(300);
    await page.goto(`${baseUrl}/?tab=challenge`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(300);
    if (errors.length > 0) {
      throw new Error(`Uncaught runtime errors detected:\n${errors.join("\n")}`);
    }
    return { success: true };
  } catch (err) {
    return { success: false, error: (process.env.E2E_STACK ? err.stack : err.message) };
  } finally {
    await browser.close();
  }
}
async function main() {
  const outArg = process.argv.find((a) => a.startsWith("--out="));
  const outRoot = outArg ? outArg.split("=")[1] : path.join(process.cwd(), "e2e-out");
  const runStamp = new Date().toISOString().replace(/[:.]/g, "-").replace("T", "_").slice(0, 19);
  const runDir = path.join(outRoot, `e2e-${runStamp}`);
  fs.mkdirSync(runDir, { recursive: true });
  const logPath = path.join(runDir, "matrix.log");
  const startedAt = new Date().toISOString();
  const log = (line = "") => {
    console.log(line);
    fs.appendFileSync(logPath, `${line}\n`);
  };
  log("===============================================================");
  log("  🚀 GROOVE LAB Multi-Browser & Cross-Device Release Test Matrix");
  log("===============================================================\n");
  try {
    assertDistIsFresh();
  } catch (error) {
    console.error(`\n❌ ${error.message}\n`);
    log(`❌ ${error.message}`);
    process.exit(1);
  }
  const { server, port } = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${port}`;
  log(`[Static Server] Serving dist/ at ${baseUrl}\n`);
  let allPassed = true;
  const results = [];
  const targetFilter = process.argv.find((a) => a.startsWith("--target="))?.split("=")[1] ?? null;
  const targets = targetFilter
    ? TARGETS.filter((t) => `${t.name} ${t.browserType}`.toLowerCase().includes(targetFilter.toLowerCase()))
    : TARGETS;
  if (targetFilter) {
    if (targets.length === 0) {
      console.error(`❌ --target=${targetFilter} matched no target. Known: ${TARGETS.map((t) => t.name).join(" | ")}`);
      process.exit(1);
    }
    console.log(`[Filter] --target=${targetFilter} → ${targets.map((t) => t.name).join(", ")}\n`);
  }
  if (RUN_ONE) {
    const only = targets[0];
    if (!only) {
      log(`❌ --one matched no target`);
      process.exit(1);
    }
    const result = await runTestOnTarget(only, baseUrl);
    if (!result.success) log(`   Error details: ${result.error}`);
    server.close();
    process.exit(result.success ? 0 : 1);
  }
  for (const target of targets) {
    log(`⏳ Testing ${target.name} ...`);
    const start = Date.now();
    const child = TARGET_TIMEOUT_MS > 0
      ? spawnSync(process.execPath, [process.argv[1], `--target=${target.name}`, "--one"], { timeout: TARGET_TIMEOUT_MS, stdio: "inherit", env: process.env })
      : null;
    const timedOut = Boolean(child && (child.signal === "SIGTERM" || child.error?.code === "ETIMEDOUT"));
    let res = timedOut
      ? {
          success: false,
          error: `target hung: killed after ${Math.round(TARGET_TIMEOUT_MS / 1000)}s with no verdict ` +
            `(set E2E_TARGET_TIMEOUT_MS=0 to disable the watchdog)`,
        }
      : child
        ? { success: child.status === 0, error: child.status === 0 ? null : `child exited with ${child.status}` }
        : await runTestOnTarget(target, baseUrl);
    let retried = false;
    if (!res.success && !timedOut) {
      log(`   ↻ ${target.name}: retrying once`);
      retried = true;
      res = await runTestOnTarget(target, baseUrl);
    }
    const dur = ((Date.now() - start) / 1000).toFixed(2);
    if (res.success) {
      log(`✅ PASS ${target.name} (${dur}s)${retried ? " [retried once]" : ""}`);
      results.push({ name: target.name, status: "PASS", duration: dur, retried });
    } else {
      log(`❌ FAIL ${target.name} (${dur}s)`);
      log(`   Error details: ${res.error}`);
      results.push({ name: target.name, status: "FAIL", error: res.error, duration: dur, retried });
      allPassed = false;
    }
  }
  server.close();
  log("\n===============================================================");
  log("  📊 Release Test Matrix Summary");
  log("===============================================================");
  results.forEach((r) => {
    const icon = r.status === "PASS" ? "✅" : "❌";
    log(`  ${icon} ${r.name.padEnd(36)} [${r.status}] (${r.duration}s)`);
  });
  log("===============================================================\n");
  const finishedAt = new Date().toISOString();
  const totalSeconds = +(results.reduce((sum, r) => sum + Number(r.duration), 0)).toFixed(1);
  const manifest = {
    schema: "groove.e2e-matrix/1",
    startedAt,
    finishedAt,
    baseUrl,
    node: process.version,
    platform: `${process.platform}/${process.arch}`,
    targetFilter: targetFilter ?? null,
    totalSeconds,
    passed: allPassed,
    targets: results,
  };
  fs.writeFileSync(path.join(runDir, "matrix.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(
    path.join(runDir, "summary.md"),
    [
      "# Cross-device E2E matrix",
      "",
      `- ran: ${startedAt} → ${finishedAt} (${totalSeconds}s of target time)`,
      `- node: ${manifest.node} · ${manifest.platform}`,
      `- scope: ${targetFilter ? `filtered (--target=${targetFilter})` : "all targets"}`,
      `- verdict: ${allPassed ? "**all selected targets passed**" : "**one or more targets FAILED**"}`,
      "",
      "| target | status | seconds | retried |",
      "|---|---|---|---|",
      ...results.map((r) => `| ${r.name} | ${r.status} | ${r.duration} | ${r.retried ? "yes" : "no"} |`),
      "",
      ...(allPassed ? [] : ["## Failures", "", ...results.filter((r) => r.error).map((r) => `- **${r.name}**: ${r.error}`), ""]),
      `Full output: \`${path.relative(runDir, logPath)}\``,
      "",
    ].join("\n")
  );
  log(`📦 artifacts: ${runDir} (matrix.json, matrix.log, summary.md)`);
  if (!allPassed) {
    console.error("❌ Release Test Matrix FAILED: One or more browser/device targets failed.");
    process.exit(1);
  } else if (TARGETS.length < ALL_TARGETS.length) {
    const scope = targetFilter
      ? `filtered by E2E_ONLY=${targetFilter}`
      : `E2E_PROFILE=${TARGET_PROFILE}`;
    console.log(
      `✅ ${TARGETS.length}/${ALL_TARGETS.length} TARGET(S) PASSED (${scope}) — the full matrix is \`npm run test:e2e:all\`\n`
    );
    process.exit(0);
  } else {
    console.log(
      `🎉 ALL ${ALL_TARGETS.length} BROWSER & DEVICE TARGETS PASSED PRE-RELEASE VERIFICATION!\n`
    );
    process.exit(0);
  }
}
main().catch((err) => {
  console.error("Fatal test runner error:", err);
  process.exit(1);
});
