#!/usr/bin/env node
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = process.cwd();
const argv = process.argv.slice(2);
const argValue = (flag, fallback = null) => {
  const i = argv.indexOf(flag);
  return i !== -1 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : fallback;
};
const asJson = argv.includes("--json");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".map": "application/json; charset=utf-8",
};
function startStaticServer() {
  const dist = path.join(ROOT, "dist");
  if (!fs.existsSync(path.join(dist, "index.html"))) {
    console.error("❌ dist/index.html not found — run `npm run build` first.");
    process.exit(1);
  }
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    let file = path.join(dist, decodeURIComponent(url.pathname));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(dist, "index.html");
    }
    const body = fs.readFileSync(file);
    res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
    res.end(body);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}
async function importPlaywright() {
  const mod = await import("playwright");
  return mod;
}
const fmt = (n, digits = 1) => (Number.isFinite(n) ? n.toFixed(digits) : "n/a");
async function measure(page, label, action, settle) {
  await page.evaluate(() => {
    window.__probe = { tasks: [] };
  });
  const t0 = await page.evaluate(() => performance.now());
  await action();
  await settle();
  const t1 = await page.evaluate(() => performance.now());
  const tasks = await page.evaluate(() => window.__probe?.tasks ?? []);
  const durations = tasks.map((t) => t.duration);
  const row = {
    label,
    latencyMs: +(t1 - t0).toFixed(1),
    longTasks: durations.length,
    totalBlockedMs: +durations.reduce((s, d) => s + d, 0).toFixed(1),
    worstTaskMs: durations.length ? +Math.max(...durations).toFixed(1) : 0,
    tasks: tasks.map((t) => ({ offsetMs: +(t.start - t0).toFixed(1), durationMs: +t.duration.toFixed(1) })),
  };
  if (!asJson) {
    console.log(
      `${row.label.padEnd(28)} ${String(row.latencyMs).padStart(10)}  ${String(row.longTasks).padStart(9)}  ${String(row.totalBlockedMs).padStart(11)}  ${String(row.worstTaskMs).padStart(9)}`
    );
  }
  return row;
}
async function main() {
  const { chromium } = await importPlaywright();
  const explicitUrl = argValue("--url");
  let server = null;
  let baseUrl = explicitUrl;
  if (!explicitUrl) {
    const started = await startStaticServer();
    server = started.server;
    baseUrl = `http://127.0.0.1:${started.port}`;
  }
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  globalThis.__probePage = page;
  await page.addInitScript(() => {
    window.__probe = { tasks: [] };
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          window.__probe.tasks.push({ start: entry.startTime, duration: entry.duration });
        }
      }).observe({ entryTypes: ["longtask"] });
    } catch {
      /* engines without longtask: the latency column still works */
    }
  });
async function waitForTestId(page, id, timeout = 15000) {
  const sel = `[data-testid='${id}']`;
  try {
    await page.waitForSelector(sel, { timeout });
  } catch (error) {
    let present = [];
    try {
      present = await page.evaluate(() =>
        Array.from(document.querySelectorAll("[data-testid]"))
          .map((el) => el.getAttribute("data-testid"))
          .filter(Boolean)
          .slice(0, 40)
      );
    } catch { /* the page may be gone; the message below still helps */ }
    throw new Error(
      `the probe waited ${timeout} ms for ${sel} and it never appeared.\n` +
      `  test ids present on the page (up to 40): ${present.join(", ") || "(none)"}\n` +
      `  if the control was renamed or moved, update this probe; the id has to exist in src/**.`
    );
  }
}
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.goto(`${baseUrl}/?tab=studio`, { waitUntil: "domcontentloaded" });
  await page
    .waitForSelector(
      "[data-testid='audio-start-gate'], [data-testid='first-run-prompt'], [data-testid='new-project-panel-v2'], [data-testid='arrangement-view-v2']",
      { timeout: 45000 }
    )
    .catch(() => {});
  await page.click("[data-testid='audio-start-button']", { timeout: 5000 }).catch(() => {});
  await page.click("[data-testid='audio-start-gate']", { timeout: 1000 }).catch(() => {});
  await page.click("[data-testid='first-run-prompt-dismiss']", { timeout: 3000 }).catch(() => {});
  await page.click("[data-testid='first-run-prompt-play']", { timeout: 1000 }).catch(() => {});
  await page .waitForSelector("[data-testid='new-project-panel-v2'], [data-testid='arrangement-view-v2']", { state: "attached", timeout: 45000 })
    .catch(() => null);
  if (await page.$("[data-testid='new-project-panel-v2']")) {
    await page.evaluate(() => document.querySelector("[data-testid='template-samplers']")?.click());
    await page
      .waitForFunction(
        () => document.querySelector("[data-testid='template-samplers']")?.getAttribute("aria-pressed") === "true",
        { timeout: 5000 }
      )
      .catch(() => null);
    await page.waitForTimeout(150);
    await page.evaluate(() => document.querySelector("[data-testid='new-project-create']")?.click());
  }
  await waitForTestId(page, "arrangement-view-v2", 30000);
  await page.waitForTimeout(1500);
  const results = [];
  if (!asJson) {
    console.log(`\ninteraction latency probe — ${baseUrl}\n`);
    console.log("action                       settle(ms)  longTasks  blocked(ms)  worst(ms)");
  }
  await page.click("button:has-text('播放'), button:has-text('Play')", { force: true }).catch(() => {});
  await page.waitForTimeout(800);
  results.push(await measure(page, "baseline (playing, no input)", async () => {}, () => page.waitForTimeout(1500)));
  let settingsOpened = false;
  for (let attempt = 1; attempt <= 3 && !settingsOpened; attempt += 1) {
    await page.click("[data-testid='header-settings-open']", { force: true }).catch(() => {});
    settingsOpened = await page .waitForSelector("[data-testid='settings-panel-audio'], [data-testid='settings-tab-audio']", { timeout: 4000 })
      .then(() => true)
      .catch(() => false);
    if (!settingsOpened && attempt < 3) await page.waitForTimeout(400);
  }
  if (!settingsOpened) throw new Error("the settings panel did not open after three attempts");
  if (process.env.PROBE_DIAG) {
    await page.waitForTimeout(600);
    const panelIds = await page.evaluate(() =>
      Array.from(document.querySelectorAll("[data-testid]"))
        .map((el) => el.getAttribute("data-testid")).filter(Boolean)
        .filter((id) => /settings|audio|gs1|tab|modal|dialog/i.test(id))
    );
    console.error(`[diag] settings-ish test ids (${panelIds.length}): ${panelIds.join(", ")}`);
  }
  await waitForTestId(page, "audio-settings-gs1-toggle", 15000);
  const gs1 = "[data-testid='audio-settings-gs1-toggle']";
  for (const label of ["GS-1 off", "GS-1 on"]) {
    const expected = await page.getAttribute(gs1, "aria-pressed");
    const target = expected === "true" ? "false" : "true";
    results.push(
      await measure(
        page,
        label,
        async () => {
          await page.click(gs1, { force: true });
        },
        () =>
          page.waitForFunction(
            ({ sel, want }) => document.querySelector(sel)?.getAttribute("aria-pressed") === want,
            { sel: gs1, want: target },
            { timeout: 10000 }
          )
      )
    );
  }
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  const chip = await page.$("[data-testid^='instrument-open-']");
  if (chip === null) {
    const why = await page.evaluate(() => ({
      kinds: [...document.querySelectorAll("[data-testid^='track-kind-']")].map((el) => `${el.getAttribute("data-testid")}=${el.value ?? el.textContent}`).slice(0, 6),
      slots: document.querySelectorAll("[data-testid^='instrument-slot-']").length,
      chooseLabels: [...document.querySelectorAll("button")].filter((el) => /choose|instrument/i.test(el.textContent ?? "")).length,
    }));
    console.log(
      `   · no instrument chip — track kinds [${why.kinds.join(", ")}], instrument slots ${why.slots}, ` +
        `choose-ish buttons ${why.chooseLabels} (a chip needs a sampler track and a loaded catalogue)`
    );
  } else {
    const chipId = (await chip.getAttribute("data-testid")) ?? "";
    const chipSel = `[data-testid='${chipId}']`;
    for (let round = 0; round < 4; round += 1) {
      let opened = false;
      for (let attempt = 1; attempt <= 2 && !opened; attempt += 1) {
        if (attempt === 1) await page.click(chipSel, { force: true }).catch(() => {});
        else await page.evaluate((sel) => document.querySelector(sel)?.click(), chipSel);
        opened = await page
          .waitForFunction((sel) => document.querySelector(sel)?.getAttribute("aria-expanded") === "true", chipSel, { timeout: 8000 })
          .then(() => true)
          .catch(() => false);
      }
      if (!opened) {
        const state = await page.evaluate((sel) => ({
          expanded: document.querySelector(sel)?.getAttribute("aria-expanded") ?? null,
          options: document.querySelectorAll("[data-testid='instrument-options']").length,
          dialogs: [...document.querySelectorAll("[role='dialog'], [role='menu']")]
            .filter((el) => el.getBoundingClientRect().height > 0)
            .map((el) => el.getAttribute("data-testid") || el.getAttribute("role")),
        }), chipSel);
        console.log(
          `   · the instrument library did not open — chip aria-expanded=${state.expanded}, options=${state.options}, ` +
            `open overlays [${state.dialogs.join(", ")}] (skipping the timbre rows)`
        );
        break;
      }
      await page.waitForSelector("[data-testid='instrument-options']", { timeout: 8000 }).catch(() => null);
      const optionIds = await page.$$eval("[data-testid^='instrument-option-']", (rows) =>
        rows.map((row) => row.getAttribute("data-testid")).filter(Boolean)
      );
      if (optionIds.length === 0) break;
      let target = null;
      for (const id of optionIds) {
        const pressed = await page.getAttribute(`[data-testid='${id}']`, "aria-pressed");
        if (pressed === "false") { target = id; break; }
      }
      const optionSel = `[data-testid='${target ?? optionIds[0]}']`;
      const label = ((await page.textContent(optionSel)) ?? "").trim().slice(0, 28);
      const was = ((await page.textContent(chipSel)) ?? "").trim();
      results.push(
        await measure(
          page,
          `timbre → ${label}`,
          async () => {
            await page.evaluate((sel) => document.querySelector(sel)?.click(), optionSel);
          },
          () =>
            page.waitForFunction(
              ({ sel, before }) => {
                const el = document.querySelector(sel);
                if (el === null) return false;
                return (el.textContent ?? "").trim() !== before;
              },
              { sel: chipSel, before: was },
              { timeout: 10000 }
            )
        )
      );
      await page.keyboard.press("Escape").catch(() => {});
      await page.waitForTimeout(200);
    }
  }
  {
    if ((await page.$("[data-testid='roll-grid']")) === null) {
      await page.click("[data-testid='arrangement-track-picker'] button", { force: true }).catch(() => {});
      await page.click("[data-testid='arrangement-editor-roll']", { force: true }).catch(() => {});
      await page.waitForSelector("[data-testid='roll-grid']", { timeout: 20000 }).catch(() => null);
    }
    const empty = await page.evaluate(() => {
      for (const cell of document.querySelectorAll("[data-testid^='roll-cell-']")) {
        const id = cell.getAttribute("data-testid");
        if (id === null) continue;
        const key = id.replace("roll-cell-", "");
        if (document.querySelector(`[data-testid='roll-note-${key}']`) === null) return { id, noteId: `roll-note-${key}` };
      }
      return null;
    });
    if (empty === null) {
      console.log("   · no empty roll cell to write into — the note row cannot be measured here");
    } else {
      results.push(
        await measure(
          page,
          "write one note",
          async () => {
            await page.click(`[data-testid='${empty.id}']`, { force: true });
          },
          () => page.waitForSelector(`[data-testid='${empty.noteId}']`, { timeout: 10000 })
        )
      );
    }
  }
  await browser.close();
  if (server) server.close();
  const payload = { url: baseUrl, pageErrors, results };
  if (asJson) {
    console.log(JSON.stringify(payload, null, 2));
  } else {
    if (pageErrors.length) console.log(`\npage errors: ${pageErrors.slice(0, 3).join(" | ")}`);
    console.log("\n(rows are printed as they are measured, so a failure still leaves the data above)");
  }
  return 0;
}
main()
  .then((code) => process.exit(code))
  .catch(async (err) => {
    console.error(`❌ probe failed: ${err?.stack ?? err}`);
    try {
      const live = globalThis.__probePage;
      const ids = live
        ? await live.evaluate(() =>
            Array.from(document.querySelectorAll("[data-testid]"))
              .map((el) => el.getAttribute("data-testid")).filter(Boolean)
          )
        : [];
      console.error(`   page test ids (${ids.length}): ${ids.join(", ") || "(none)"}`);
    } catch { /* the page may already be gone */ }
    process.exit(1);
  });
