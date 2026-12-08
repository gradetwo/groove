import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const playwright = require("playwright");
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const asJson = process.argv.includes("--json");
const outArgument = process.argv.find((argument) => argument.startsWith("--out="));
const SHOT_DIR = path.resolve(ROOT, outArgument === undefined ? path.join("tmp", "probe-arrangement-undo") : outArgument.slice("--out=".length));
const DB_NAME = "groove_projects_db";
const STORE = "arrangements_v2";
if (!fs.existsSync(path.join(ROOT, "dist", "index.html"))) {
  console.error("❌ dist/index.html is missing — build first (`npm run build`)");
  process.exit(1);
}
const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\//, "");
  const candidate = path.join(ROOT, "dist", rel);
  const file = candidate.startsWith(path.join(ROOT, "dist")) && fs.existsSync(candidate) && !fs.statSync(candidate).isDirectory() ? candidate : path.join(ROOT, "dist", "index.html");
  res.writeHead(200, { "content-type": MIME[path.extname(file)] ?? "text/html" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await playwright.chromium.launch({ args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const problems = [];
const fail = async (message) => {
  console.error(`❌ ${message}`);
  await browser.close();
  server.close();
  process.exit(1);
};
await page.addInitScript(() => {
  try {
    localStorage.setItem("groove_onboarding_completed", "true");
    localStorage.setItem("groove_audio_started", "1");
    localStorage.setItem("groove_language", "en");
    localStorage.removeItem("groove_project_v1");
    localStorage.removeItem("groove_active_arrangement_project");
  } catch {
    /* storage disabled */
  }
  window.__grooveKeyLog = [];
});
const readStorage = () =>
  page.evaluate(
    ({ dbName, store }) =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(store)) {
            db.close();
            resolve([]);
            return;
          }
          const all = db.transaction(store, "readonly").objectStore(store).getAll();
          all.onerror = () => reject(all.error);
          all.onsuccess = () => {
            db.close();
            resolve(
              all.result.map((record) => ({
                id: record.id,
                name: record.name,
                tracks: record.arrangement?.tracks?.length ?? 0,
                notes: Object.values(record.arrangement?.notesByTrack ?? {}).reduce((total, notes) => total + notes.length, 0),
                bars: record.arrangement?.bars ?? null,
                updatedAt: record.updatedAt ?? 0,
              }))
            );
          };
        };
      }),
    { dbName: DB_NAME, store: STORE }
  );
const readDom = () =>
  page.evaluate(() => {
    const picker = document.querySelector("[data-testid='arrangement-track-picker']");
    const undo = document.querySelector("[data-testid='arrangement-undo']");
    const redo = document.querySelector("[data-testid='arrangement-redo']");
    const bars = document.querySelector("[data-testid='arrangement-bars']");
    return {
      tracks: picker ? Array.from(picker.querySelectorAll("button")).map((button) => button.textContent) : null,
      notes: document.querySelectorAll("[data-testid^='roll-note-']").length,
      bars: bars ? Number(bars.value) : null,
      undoDisabled: undo ? undo.disabled : null,
      redoDisabled: redo ? redo.disabled : null,
      undoAction: undo ? undo.getAttribute("data-undo-action") : null,
      redoAction: redo ? redo.getAttribute("data-redo-action") : null,
      stored: document.querySelectorAll("[data-testid='arrangement-header-row-']").length,
    };
  });
const noteCountInModel = () =>
  page.evaluate(() => {
    const picker = document.querySelector("[data-testid='arrangement-track-picker']");
    return picker ? picker.querySelectorAll("button").length : 0;
  });
const installKeyRecorder = async () => {
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    if (window.__grooveKeyRecorder === true) return;
    window.__grooveKeyRecorder = true;
    window.__grooveKeyLog = [];
    window.addEventListener("keydown", (event) => window.__grooveKeyLog.push({ key: event.key, prevented: event.defaultPrevented }));
  });
};
const pressOn = async (selector, key, modifiers = ["Control"]) => {
  await page.evaluate(() => {
    window.__grooveKeyLog = [];
  });
  if (selector === null) await page.keyboard.press(`${modifiers.join("+")}+${key}`);
  else {
    await page.focus(selector);
    await page.keyboard.press(`${modifiers.join("+")}+${key}`);
  }
  return page.evaluate((wanted) => window.__grooveKeyLog.filter((entry) => entry.key.toLowerCase() === wanted), key.toLowerCase());
};
const report = { readings: {}, problems };
await page.goto(`${base}/new`, { waitUntil: "domcontentloaded" });
try {
  await page.waitForSelector("[data-testid='new-project-panel-v2']", { timeout: 30000 });
} catch {
  await fail("the new-project chooser never rendered");
}
await installKeyRecorder();
await page.fill("[data-testid='new-project-name']", "Undo Evidence");
report.readings.nameFieldTyped = await page.inputValue("[data-testid='new-project-name']");
const nameFieldKeys = await pressOn("[data-testid='new-project-name']", "z");
report.readings.nameFieldKeyPresses = nameFieldKeys;
report.readings.nameFieldValue = await page.inputValue("[data-testid='new-project-name']");
if (nameFieldKeys.some((entry) => entry.prevented)) {
  problems.push("Ctrl+Z inside the project-name field was consumed by the arrangement listener (defaultPrevented=true)");
}
await page.fill("[data-testid='new-project-name']", "Undo Evidence");
await page.click("[data-testid='new-project-create']");
await page.waitForSelector("[data-testid='arrangement-view-v2']", { timeout: 20000 });
await page.waitForSelector("[data-testid='arrangement-undo']", { timeout: 10000 });
const stateOne = await readDom();
report.readings.stateOne = stateOne;
if (stateOne.undoDisabled !== true || stateOne.redoDisabled !== true) {
  problems.push(`a freshly created project must have nothing to undo or redo, read ${JSON.stringify(stateOne)}`);
}
await page.click("[data-testid='track-add-sampler']");
const afterAddTrack = await readDom();
report.readings.afterAddTrack = afterAddTrack;
fs.mkdirSync(SHOT_DIR, { recursive: true });
await page.screenshot({ path: path.join(SHOT_DIR, "arrangement-undo-toolbar-undoable.png"), fullPage: false });
if (afterAddTrack.tracks.length !== stateOne.tracks.length + 1) problems.push("adding a track did not add a track");
if (afterAddTrack.undoDisabled !== false) problems.push("Undo is still disabled after an edit");
if (afterAddTrack.redoDisabled !== true) problems.push("Redo is enabled before anything was undone");
if (afterAddTrack.undoAction !== "add-track") problems.push(`Undo should name the action it would undo, read "${afterAddTrack.undoAction}"`);
await page.click(`[data-testid='arrangement-track-picker'] >> text=sampler`);
await page.waitForSelector("[data-testid='piano-roll-v2']", { timeout: 10000 });
const emptyCell = await page.evaluate(() => {
  for (const cell of document.querySelectorAll("[data-testid^='roll-cell-']")) {
    const id = cell.getAttribute("data-testid");
    const match = /^roll-cell-(\d+)-(\d+)$/.exec(id ?? "");
    if (!match) continue;
    if (!document.querySelector(`[data-testid='roll-note-${match[1]}-${match[2]}']`)) return id;
  }
  return null;
});
if (emptyCell === null) await fail("the piano roll drew no empty cell to write into");
await page.evaluate(() => {
  const picker = document.querySelector("[data-testid='arrangement-track-picker']");
  if (!picker) return;
  const buttons = Array.from(picker.querySelectorAll('button'));
  const target = buttons.find((b) => !(b.textContent || '').toLowerCase().includes('sampler')) || buttons[1] || null;
  if (target) target.click();
});
await page.waitForTimeout(300);
report.readings.settle = await page.evaluate(async () => {
  const seen = [];
  let last = -1; let stable = 0;
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    const y = Math.round(window.scrollY);
    seen.push(y);
    if (y === last) { stable += 1; if (stable >= 3) break; } else { stable = 0; }
    last = y;
  }
  return { first: seen[0], last: seen[seen.length - 1], frames: seen.length, moved: seen[0] !== seen[seen.length - 1] };
});
const focusProbe = await page.evaluate((id) => {
  const cell = document.querySelector(`[data-testid='${id}']`);
  if (!cell) return null;
  const before = Math.round(window.scrollY);
  cell.focus();
  const after = Math.round(window.scrollY);
  return { before, after, active: document.activeElement ? (document.activeElement.getAttribute('data-testid') || document.activeElement.tagName) : null };
}, emptyCell);
report.readings.focusProbe = focusProbe;
const notesBeforeClick = (await readDom()).notes;
const noteIdsBefore = await page.evaluate(() => Array.from(document.querySelectorAll("[data-testid^='roll-note-']")).map((e) => e.getAttribute('data-testid')).sort());
const selectedTrack = () =>
  page.evaluate(() => {
    const picker = document.querySelector("[data-testid='arrangement-track-picker']");
    if (!picker) return null;
    const active = picker.querySelector("button[aria-pressed='true'], button[data-active='true'], button.bg-accent");
    return active ? active.textContent : null;
  });
report.readings.selectedTrackBefore = await selectedTrack();
report.readings.cellBoxBeforeScroll = await page.locator(`[data-testid='${emptyCell}']`).first().boundingBox();
await page.waitForTimeout(120);
report.readings.cellBoxAfterScroll = await page.locator(`[data-testid='${emptyCell}']`).first().boundingBox();
report.readings.viewport = page.viewportSize();
await page.evaluate(() => {
  (window).__hits = [];
  (window).__scrollCalls = [];
  const note = (kind, extra) => {
    const st = new Error().stack || '';
    (window).__scrollCalls.push({ kind, extra: extra ?? null, stack: st.split('\n').slice(1, 5).join(' | ') });
  };
  const el0 = Element.prototype;
  const si = el0.scrollIntoView;
  el0.scrollIntoView = function (...a) { note('scrollIntoView', (this.getAttribute && this.getAttribute('data-testid')) || this.tagName); return si.apply(this, a); };
  const wt = window.scrollTo.bind(window);
  window.scrollTo = (...a) => { note('scrollTo', JSON.stringify(a)); return wt(...a); };
  const wb = window.scrollBy.bind(window);
  window.scrollBy = (...a) => { note('scrollBy', JSON.stringify(a)); return wb(...a); };
  const hf = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function (...a) { note('focus', (this.getAttribute && this.getAttribute('data-testid')) || this.tagName); return hf.apply(this, a); };
  (window).__focusin = [];
  document.addEventListener('focusin', (e) => {
    const el = e.target;
    (window).__focusin.push({ id: el && el.getAttribute ? (el.getAttribute('data-testid') || el.tagName) : String(el), y: Math.round(window.scrollY), t: Math.round(performance.now()) });
  }, true);
  (window).__scrolls = [];
  window.addEventListener('scroll', () => {
    const a = document.activeElement;
    (window).__scrolls.push({ y: Math.round(window.scrollY), active: a && a.getAttribute ? (a.getAttribute('data-testid') || a.tagName) : null });
  }, true);
  for (const kind of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    document.addEventListener(kind, (e) => {
      const el = e.target;
      (window).__hits.push({ kind, tag: el && el.tagName ? el.tagName.toLowerCase() : String(el),
        testid: el && el.getAttribute ? el.getAttribute('data-testid') : null,
        x: Math.round(e.clientX || 0), y: Math.round(e.clientY || 0),
        scrollTop: (() => { const s = document.querySelector("[data-testid='piano-roll-v2']"); const sc = s ? s.closest('[class*=overflow]') : null; return sc ? Math.round(sc.scrollTop) : null; })(),
        windowScrollY: Math.round(window.scrollY),
        activeElement: document.activeElement && document.activeElement.getAttribute ? (document.activeElement.getAttribute('data-testid') || document.activeElement.tagName) : null });
    }, true);
  }
  document.addEventListener('pointerdown', (e) => {
    const el = e.target;
    (window).__hits.push({
      tag: el && el.tagName ? el.tagName.toLowerCase() : String(el),
      testid: el && el.getAttribute ? el.getAttribute('data-testid') : null,
      x: Math.round(e.clientX), y: Math.round(e.clientY),
      scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY),
      kind: 'pointerdown',
      scrollTop: (() => { const s = document.querySelector("[data-testid='piano-roll-v2']"); const sc = s ? s.closest('[class*=overflow]') : null; return sc ? Math.round(sc.scrollTop) : null; })(),
      windowScrollY: Math.round(window.scrollY),
      atPoint: (() => { const t = document.elementFromPoint(e.clientX, e.clientY); return t ? (t.getAttribute('data-testid') || t.tagName) : null; })(),
    });
  }, true);
});
const preBox = await page.locator(`[data-testid='${emptyCell}']`).first().boundingBox();
if (preBox) await page.mouse.move(preBox.x + preBox.width / 2, preBox.y + preBox.height / 2);
await page.waitForTimeout(120);
const cellBox = await page.locator(`[data-testid='${emptyCell}']`).first().boundingBox();
if (cellBox) {
  const cx = cellBox.x + cellBox.width / 2;
  const cy = cellBox.y + cellBox.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  const samples = [];
  for (let k = 0; k < 8; k++) {
    samples.push(await page.evaluate(() => Math.round(window.scrollY)));
    await page.waitForTimeout(100);
  }
  report.readings.scrollSamples = samples;
  await page.mouse.up();
} else {
  await page.click(`[data-testid='${emptyCell}']`);
}
const afterAddNote = await readDom();
report.readings.pointerHits = await page.evaluate(() => (window).__hits ?? null);
report.readings.scrollCalls = await page.evaluate(() => (window).__scrollCalls ?? null);
report.readings.scrolls = await page.evaluate(() => (window).__scrolls ?? null);
report.readings.focusin = await page.evaluate(() => (window).__focusin ?? null);
report.readings.noteIdsBefore = noteIdsBefore;
report.readings.noteIdsAfter = await page.evaluate(() => Array.from(document.querySelectorAll("[data-testid^='roll-note-']")).map((e) => e.getAttribute('data-testid')).sort());
report.readings.selectedTrackAfter = await selectedTrack();
report.readings.addedNoteAt = emptyCell;
report.readings.afterAddNote = afterAddNote;
if (afterAddNote.notes !== notesBeforeClick + 1) problems.push(`adding a note should have drawn one more, ${notesBeforeClick} → ${afterAddNote.notes}`);
if (afterAddNote.undoAction !== "add-note") problems.push(`Undo should say "add-note", read "${afterAddNote.undoAction}"`);
const barsField = page.locator("[data-testid='arrangement-bars']");
await barsField.fill("16");
await barsField.blur();
const afterLength = await readDom();
report.readings.afterLength = afterLength;
if (afterLength.bars !== 16) problems.push(`the arrangement length should be 16, read ${afterLength.bars}`);
if (afterLength.undoAction !== "bars") problems.push(`Undo should say "bars", read "${afterLength.undoAction}"`);
const keyPlay = [];
for (let step = 0; step < 3; step += 1) {
  const log = await pressOn(null, "z");
  await page.waitForTimeout(150);
  const dom = await readDom();
  keyPlay.push({ press: step + 1, prevented: log.map((entry) => entry.prevented), dom });
  report.readings[`afterUndo${step + 1}`] = dom;
  if (!log.some((entry) => entry.prevented)) problems.push(`Ctrl+Z number ${step + 1} was not consumed by the arrangement`);
}
if (keyPlay[0].dom.bars !== 8) problems.push(`the first Ctrl+Z must undo the newest edit (the length), read ${keyPlay[0].dom.bars} bars`);
if (keyPlay[1].dom.notes !== afterAddTrack.notes) problems.push(`the second Ctrl+Z did not take the note back off, read ${keyPlay[1].dom.notes} notes`);
if (keyPlay[2].dom.tracks.length !== stateOne.tracks.length) problems.push("the third Ctrl+Z did not remove the added track");
if (keyPlay[2].dom.undoDisabled !== true) problems.push("after undoing everything, Undo must be disabled again");
if (keyPlay[2].dom.redoDisabled !== false) problems.push("after undoing everything, Redo must be enabled");
report.readings.keyPlay = keyPlay;
for (let step = 0; step < 3; step += 1) {
  await page.keyboard.press("Control+Shift+Z");
  await page.waitForTimeout(150);
}
const afterRedoAll = await readDom();
report.readings.afterRedoAll = afterRedoAll;
if (afterRedoAll.tracks.length !== afterLength.tracks.length) problems.push("redo did not put the track back");
if (afterRedoAll.bars !== 16) problems.push(`redo did not put the length back, read ${afterRedoAll.bars}`);
if (afterRedoAll.redoDisabled !== true) problems.push("after redoing everything, Redo must be disabled");
const tracksBeforeFieldPress = (await readDom()).tracks.length;
const fieldKeys = await pressOn("[data-testid='arrangement-tempo']", "z");
const afterFieldPress = await readDom();
report.readings.tempoFieldPress = { keys: fieldKeys, dom: afterFieldPress };
if (fieldKeys.some((entry) => entry.prevented)) problems.push("Ctrl+Z inside the tempo field was consumed by the arrangement listener");
if (afterFieldPress.tracks.length !== tracksBeforeFieldPress) problems.push("Ctrl+Z inside a text field moved the arrangement");
if (afterFieldPress.undoDisabled !== false) problems.push("Ctrl+Z inside a text field consumed the history");
await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
const beforeBodyPress = await readDom();
const bodyKeys = await pressOn(null, "z");
await page.waitForTimeout(150);
const afterBodyPress = await readDom();
report.readings.bodyPress = { keys: bodyKeys, before: beforeBodyPress, after: afterBodyPress };
if (!bodyKeys.some((entry) => entry.prevented)) problems.push("Ctrl+Z with nothing focused was not consumed by the arrangement");
if (afterBodyPress.bars !== 8) problems.push(`Ctrl+Z on the body should have taken the length back to 8, read ${afterBodyPress.bars}`);
const intended = await readDom();
report.readings.beforeReload = intended;
await page.waitForTimeout(1200);
const stored = await readStorage();
report.readings.storageAfterUndo = stored;
const active = stored.slice().sort((a, b) => b.updatedAt - a.updatedAt)[0];
if (!active) problems.push("nothing was stored for the arrangement at all");
else {
  if (active.tracks !== intended.tracks.length) problems.push(`storage holds ${active.tracks} tracks, the screen shows ${intended.tracks.length}`);
  if (active.bars !== intended.bars) problems.push(`storage holds ${active.bars} bars, the screen shows the undone ${intended.bars}`);
  if (active.bars === 16) problems.push("storage still holds the pre-undo length — the undo was only on screen");
}
await page.reload({ waitUntil: "domcontentloaded" });
await page.waitForSelector("[data-testid='arrangement-view-v2']", { timeout: 20000 });
await page.waitForSelector("[data-testid='arrangement-undo']", { timeout: 10000 });
const afterReload = await readDom();
report.readings.afterReload = afterReload;
if (afterReload.tracks.length !== intended.tracks.length) problems.push(`after a reload the arrangement has ${afterReload.tracks.length} tracks, not the undone ${intended.tracks.length}`);
if (afterReload.bars !== intended.bars) problems.push(`after a reload the arrangement is ${afterReload.bars} bars, not the undone ${intended.bars}`);
if (afterReload.undoDisabled !== true) problems.push("after a reload the history should be empty — a reopened project is a new baseline");
await page.keyboard.press("?");
await page.waitForSelector("[role='dialog']", { timeout: 10000 });
const modal = await page.evaluate(() => {
  const dialog = document.querySelector("[role='dialog']");
  const text = dialog ? dialog.textContent ?? "" : "";
  return {
    hasArrangementUndo: /Undo arrangement edit/.test(text),
    hasArrangementRedo: /Redo arrangement edit/.test(text),
    hasStudioUndo: /Undo pattern change/.test(text),
    hasScopeNote: Boolean(document.querySelector("[data-testid='shortcut-arrangement-scope-note']")),
    text: text.replace(/\s+/g, " ").slice(0, 400),
  };
});
report.readings.shortcutsModal = modal;
if (!modal.hasArrangementUndo) problems.push("the arrangement's Ctrl+Z row is not printed on /new, where it now works");
if (modal.hasStudioUndo) problems.push("the sequencer's undo row is printed on /new, where that listener is not mounted");
fs.mkdirSync(SHOT_DIR, { recursive: true });
await page.screenshot({ path: path.join(SHOT_DIR, "arrangement-undo-shortcuts.png"), fullPage: false });
await page.keyboard.press("Escape");
await page.waitForTimeout(200);
await page.screenshot({ path: path.join(SHOT_DIR, "arrangement-undo-after-reload.png"), fullPage: false });
report.screenshots = ["arrangement-undo-toolbar-undoable.png", "arrangement-undo-shortcuts.png", "arrangement-undo-after-reload.png"].map((name) =>
  path.relative(ROOT, path.join(SHOT_DIR, name))
);
await browser.close();
server.close();
report.ok = problems.length === 0;
if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const r = report.readings;
  const line = (label, value) => console.log(`  ${label.padEnd(46)} ${value}`);
  console.log("\n=== the new arrangement's undo/redo, measured in a browser ===\n");
  line("① project-name field: Ctrl+Z consumed?", String(r.nameFieldKeyPresses.map((k) => k.prevented).join(",")));
  line("   …the field's own undo ran instead", `${JSON.stringify(r.nameFieldTyped)} → ${JSON.stringify(r.nameFieldValue)}`);
  line("② state one (fresh project)", `undo=${r.stateOne.undoDisabled} redo=${r.stateOne.redoDisabled} tracks=${r.stateOne.tracks.length}`);
  line("③ after add track", `tracks=${r.afterAddTrack.tracks.length} undo=${r.afterAddTrack.undoDisabled} redo=${r.afterAddTrack.redoDisabled} action=${r.afterAddTrack.undoAction}`);
  line("④ after add note", `notes=${r.afterAddNote.notes} action=${r.afterAddNote.undoAction}`);
  line("   direct dispatch", `dispatched=${r.dispatchedDirectly} notesAfter=${r.notesAfterDispatch}`);
  line("   hit test at cell centre", JSON.stringify(r.hitTest));
  line("   selected track", `before=${JSON.stringify(r.selectedTrackBefore)} after=${JSON.stringify(r.selectedTrackAfter)}`);
        line("   focusin trace", JSON.stringify(r.focusin));
      line("   page settle", JSON.stringify(r.settle));
line("   manual focus probe", JSON.stringify(r.focusProbe));
line("   scrollY samples while held", JSON.stringify(r.scrollSamples));
  line("   who scrolled", JSON.stringify(r.scrollCalls));
line("   window scroll events", JSON.stringify(r.scrolls));
line("   real pointerdown landed on", JSON.stringify(r.pointerHits));
line("   note ids added", JSON.stringify((r.noteIdsAfter || []).filter((i) => !(r.noteIdsBefore || []).includes(i))));
  line("   note ids removed", JSON.stringify((r.noteIdsBefore || []).filter((i) => !(r.noteIdsAfter || []).includes(i))));
  line("   cell box", `before=${JSON.stringify(r.cellBoxBeforeScroll)} after=${JSON.stringify(r.cellBoxAfterScroll)} viewport=${JSON.stringify(r.viewport)}`);
  line("⑤ after change length", `bars=${r.afterLength.bars} action=${r.afterLength.undoAction}`);
  line("⑥ after Ctrl+Z ×3", `tracks=${r.afterUndo3.tracks.length} bars=${r.afterUndo3.bars} undo=${r.afterUndo3.undoDisabled} redo=${r.afterUndo3.redoDisabled}`);
  line("   order unwound (newest first)", `bars ${r.afterLength.bars}→${r.afterUndo1.bars}, notes ${r.afterUndo1.notes}→${r.afterUndo2.notes}, tracks ${r.afterUndo2.tracks.length}→${r.afterUndo3.tracks.length}`);
  line("   (consumed by the app each time)", String(r.keyPlay.map((entry) => entry.prevented.join(",")).join(" | ")));
  line("⑦ after Ctrl+Shift+Z ×3", `tracks=${r.afterRedoAll.tracks.length} bars=${r.afterRedoAll.bars} redo=${r.afterRedoAll.redoDisabled}`);
  line("⑧ Ctrl+Z inside the tempo field", `consumed=${r.tempoFieldPress.keys.map((k) => k.prevented).join(",")} tracks=${r.tempoFieldPress.dom.tracks.length}`);
  line("   Ctrl+Z with nothing focused", `consumed=${r.bodyPress.keys.map((k) => k.prevented).join(",")} bars ${r.bodyPress.before.bars}→${r.bodyPress.after.bars}`);
  line("⑨ storage after the undos", JSON.stringify(r.storageAfterUndo));
  line("   after a reload", `tracks=${r.afterReload.tracks.length} bars=${r.afterReload.bars} undo=${r.afterReload.undoDisabled}`);
  line("⑩ `?` on /new shows the arrangement row", `${r.shortcutsModal.hasArrangementUndo} (studio row printed: ${r.shortcutsModal.hasStudioUndo})`);
  console.log(`\nscreenshots: ${report.screenshots.join(", ")}`);
  if (problems.length === 0) console.log("\n✅ every reading above is what the change claims");
  else {
    console.log("\n❌ problems:");
    for (const problem of problems) console.log(`   · ${problem}`);
  }
}
process.exit(problems.length === 0 ? 0 : 1);
