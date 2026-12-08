#!/usr/bin/env node
import http from "node:http";
import path from "node:path";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const playwright = require("playwright");
const argv = process.argv.slice(2);
const argOf = (name, fallback) => {
  const found = argv.find((entry) => entry.startsWith(`--${name}=`));
  return found === undefined ? fallback : found.slice(name.length + 3);
};
const ROOT = path.resolve(argOf("root", process.cwd()));
const OUT = path.resolve(ROOT, argOf("out", "e2e-out"));
const PROJECT_NAME = "Persist Probe Session";
const LEGACY = argv.includes("--legacy");
const LEGACY_ADD_LABELS = { sampler: "Sampler", drumkit: "Drum kit", synth: "Synth", fx: "FX", folder: "Folder" };
if (!fs.existsSync(path.join(ROOT, "dist", "index.html"))) {
  console.error(`❌ No built app under ${ROOT}/dist — run \`npm run build\` first.`);
  process.exit(1);
}
fs.mkdirSync(OUT, { recursive: true });
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};
const server = http.createServer((req, res) => {
  const url = req.url.split("?")[0];
  const rel = url === "/" ? "/index.html" : url;
  const file = path.join(ROOT, "dist", rel);
  if (!file.startsWith(path.join(ROOT, "dist")) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(200, { "content-type": "text/html" });
    fs.createReadStream(path.join(ROOT, "dist", "index.html")).pipe(res);
    return;
  }
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await playwright.chromium.launch({ args: ["--no-sandbox"] });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await context.addInitScript(() => {
  try {
    localStorage.setItem("groove_onboarding_completed", "true");
    localStorage.setItem("groove_audio_started", "1");
    localStorage.setItem("groove_language", "en");
  } catch {
    /* disabled */
  }
  window.__probeStore = {
    db: null,
    async connect() {
      if (this.db !== null) return this.db;
      this.db = await new Promise((resolve, reject) => {
        const request = window.indexedDB.open("groove_projects_db", 2);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return this.db;
    },
    async read() {
      const db = await this.connect();
      if (!db.objectStoreNames.contains("arrangements_v2")) return { note: "no arrangements_v2 store" };
      const records = await new Promise((resolve, reject) => {
        const tx = db.transaction("arrangements_v2", "readonly");
        const request = tx.objectStore("arrangements_v2").getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const pointer = JSON.parse(window.localStorage.getItem("groove_active_arrangement_v2") ?? "null");
      const all = Array.isArray(records) ? records : [];
      const record = all.find((entry) => entry.id === pointer?.id) ?? all[0];
      if (record === undefined) return { note: "no arrangement record", recordCount: all.length };
      const byTrack = record.arrangement?.notesByTrack ?? {};
      return {
        name: record.name,
        id: record.id,
        pointerId: pointer?.id ?? null,
        recordCount: all.length,
        tracks: (record.arrangement?.tracks ?? []).map((track) => track.id),
        notesPerTrack: Object.fromEntries(Object.entries(byTrack).map(([id, notes]) => [id, notes.length])),
      };
    },
  };
});
const page = await context.newPage();
const result = { root: ROOT, projectName: PROJECT_NAME, steps: {} };
const fail = async (message, detail) => {
  console.error(`❌ ${message}`);
  if (detail !== undefined) console.error(JSON.stringify(detail, null, 2));
  await browser.close();
  server.close();
  process.exit(1);
};
const shot = async (name) => {
  const file = path.join(OUT, `${name}.png`);
  await page.screenshot({ path: file });
  return path.relative(process.cwd(), file);
};
const readStored = async () => {
  const stored = await page.evaluate(() => window.__probeStore.read());
  const counts = stored.notesPerTrack ?? null;
  const total = counts === null ? 0 : Object.values(counts).reduce((sum, n) => sum + n, 0);
  return { ...stored, total };
};
const readScreen = async () => ({
  regions: await page.locator('[data-testid^="arrangement-region-"]').count(),
  headerName: await page.locator('[data-testid="header-project-name"]').first().textContent().catch(() => null),
  trackNames: (await page.locator('[data-testid="arrangement-track-picker"] button').allTextContents()).map((name) => name.trim()),
  localStorageKeys: await page.evaluate(() => Object.keys(window.localStorage).sort()),
});
const readNotesPerTrack = async () => {
  const buttons = page.locator('[data-testid="arrangement-track-picker"] button');
  const total = await buttons.count();
  const perTrack = [];
  for (let index = 0; index < total; index += 1) {
    await buttons.nth(index).click();
    perTrack.push({ name: ((await buttons.nth(index).textContent()) ?? "").trim(), notes: await page.locator('[data-testid^="roll-note-"]').count() });
  }
  return perTrack;
};
try {
  await page.goto(`${base}/new`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-testid="new-project-panel-v2"]', { timeout: 30000 });
  const chooserInputs = await page .locator('[data-testid="new-project-panel-v2"] input, [data-testid="new-project-panel-v2"] select, [data-testid="new-project-panel-v2"] textarea') .count();
  const nameField = page.locator('[data-testid="new-project-name"]');
  const hasNameField = (await nameField.count()) === 1;
  if (!LEGACY && !hasNameField) await fail("the chooser has no project-name field", { chooserInputs });
  if (LEGACY && hasNameField) await fail("--legacy was run against a build that already has the name field");
  const prefilled = hasNameField ? await nameField.inputValue() : null;
  if (!LEGACY && (prefilled ?? "").trim() === "") await fail("the name field is empty, so Create would store an unnamed project");
  result.steps.chooser = { chooserInputs, hasNameField, prefilled, screenshot: await shot("new-project-chooser") };
  if (!LEGACY) await nameField.fill(PROJECT_NAME);
  await page.click('[data-testid="new-project-create"]');
  await page.waitForSelector('[data-testid="arrangement-view-v2"]', { timeout: 30000 });
  const created = await readScreen();
  result.steps.created = { ...created, screenshot: await shot("new-project-created") };
  if (!LEGACY && created.headerName?.trim() !== PROJECT_NAME) await fail("the top bar does not name the project that was just created", created);
  const addTrack = async (kind, expectedTracks) => {
    const headerButton = page.locator(`[data-testid="track-add-${kind}"]`);
    if ((await headerButton.count()) > 0) await headerButton.click();
    else await page.locator(`[data-testid="track-list-add"] button:has-text("${LEGACY_ADD_LABELS[kind]}")`).first().click();
    try {
      await page.waitForFunction((n) => document.querySelectorAll('[data-testid^="arrangement-region-"]').length >= n, expectedTracks, { timeout: 5000 });
    } catch {
      await fail(`adding a ${kind} track did not put a region on screen`, { expectedTracks, screen: await readScreen() });
    }
    await page.waitForTimeout(1500);
    const stored = await readStored();
    if (!LEGACY && (stored.tracks ?? []).length < expectedTracks) {
      await fail(`adding a ${kind} track never reached storage`, { expectedTracks, stored, screen: await readScreen() });
    }
  };
  await addTrack("sampler", 2);
  await addTrack("drumkit", 3);
  const storedBeforeWrite = await readStored();
  if (!LEGACY && (storedBeforeWrite.tracks ?? []).length !== 3) {
    await fail("the stored record does not hold the three tracks that were added", { storedBeforeWrite, screen: await readScreen() });
  }
  if (!LEGACY) await page.evaluate(() => document.querySelector('[data-testid="piano-roll-v2"]')?.focus({ preventScroll: true }));
  const target = await page.evaluate(() => {
    const occupied = new Set(
      Array.from(document.querySelectorAll('[data-testid^="roll-note-"]')).map((node) => node.getAttribute("data-testid")?.replace("roll-note-", ""))
    );
    const cell = Array.from(document.querySelectorAll('[data-testid^="roll-cell-"]')).find((node) => {
      const key = node.getAttribute("data-testid")?.replace("roll-cell-", "") ?? "";
      return !occupied.has(key);
    });
    if (!cell) return null;
    cell.scrollIntoView({ block: "center" });
    return cell.getAttribute("data-testid");
  });
  if (target === null) await fail("the roll offers no empty cell to write into", storedBeforeWrite);
  const targetBox = await page.locator(`[data-testid="${target}"]`).boundingBox();
  if (targetBox === null) await fail("the cell chosen for the note is not on screen", { cell: target, storedBeforeWrite });
  const rollNotesBefore = await page.locator('[data-testid^="roll-note-"]').count();
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  const rollNotesAfter = await page.locator('[data-testid^="roll-note-"]').count();
  if (rollNotesAfter <= rollNotesBefore) {
    await fail("the pointer gesture wrote no note, so there is nothing to look for in storage", { cell: target, box: targetBox, rollNotesBefore, rollNotesAfter, screen: await readScreen() });
  }
  await page.waitForTimeout(1500);
  const storedAfterWrite = await readStored();
  if (!LEGACY && storedAfterWrite.total < storedBeforeWrite.total + 1) {
    await fail("the note that was written never reached storage", { cell: target, storedBeforeWrite, storedAfterWrite });
  }
  result.written = { cell: target, rollNotesBefore, rollNotesAfter, notesBefore: storedBeforeWrite.total, notesAfter: storedAfterWrite.total };
  const before = { screen: await readScreen(), notes: await readNotesPerTrack(), stored: await readStored() };
  result.steps.before = { ...before.screen, notesPerTrack: before.notes, stored: before.stored, screenshot: await shot("new-project-before-refresh") };
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector('[data-testid="arrangement-view-v2"], [data-testid="new-project-panel-v2"]', { timeout: 30000 });
  if (LEGACY) {
    const screen = await readScreen();
    const chooserShown = (await page.locator('[data-testid="new-project-panel-v2"]').count()) > 0;
    result.steps.after = { ...screen, chooserShown, screenshot: await shot("new-project-after-refresh-before-change") };
    if (!chooserShown) await fail("--legacy ran against a build that restored the project, so it is not the pre-change build");
    if (screen.regions !== 0) await fail("--legacy expected no regions after the reload", screen);
    result.ok = true;
    result.defectReproduced = { chooserShown, regions: screen.regions, trackNames: screen.trackNames, headerName: screen.headerName, localStorageKeys: screen.localStorageKeys };
    console.log(JSON.stringify(result, null, 2));
    await browser.close();
    server.close();
    process.exit(0);
  }
  await page.waitForSelector('[data-testid^="arrangement-region-"]', { timeout: 15000 });
  const after = { screen: await readScreen(), notes: await readNotesPerTrack(), stored: await readStored() };
  result.steps.after = { ...after.screen, notesPerTrack: after.notes, stored: after.stored, screenshot: await shot("new-project-after-refresh") };
  if (after.screen.regions !== before.screen.regions) await fail("the region count did not survive the refresh", { before: before.screen, after: after.screen });
  if (JSON.stringify(after.stored) !== JSON.stringify(before.stored)) await fail("the stored record did not survive the refresh", { before: before.stored, after: after.stored });
  if (JSON.stringify(after.notes) !== JSON.stringify(before.notes)) await fail("the notes did not survive the refresh, track for track", { before: before.notes, after: after.notes });
  if (JSON.stringify(after.screen.trackNames) !== JSON.stringify(before.screen.trackNames)) {
    await fail("the track names did not survive the refresh", { before: before.screen, after: after.screen });
  }
  if (after.screen.headerName?.trim() !== PROJECT_NAME) await fail("the top bar lost the project's name across the refresh", after.screen);
  if (!after.screen.localStorageKeys.includes("groove_active_arrangement_v2")) await fail("nothing in localStorage points at the saved arrangement", after.screen);
  result.ok = true;
  result.comparison = { regions: after.screen.regions, trackNames: after.screen.trackNames, notesBefore: before.notes, notesAfter: after.notes, headerName: after.screen.headerName };
  console.log(JSON.stringify(result, null, 2));
} catch (err) {
  await fail(err instanceof Error ? err.message : String(err));
} finally {
  await browser.close();
  server.close();
}
