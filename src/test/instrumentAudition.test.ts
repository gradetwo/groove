import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const list = readFileSync(resolve(__dirname, "../components/arrangement/InstrumentLibraryV2.tsx"), "utf8");
const browser = readFileSync(resolve(__dirname, "../components/arrangement/InstrumentBrowserV2.tsx"), "utf8");
describe("the chooser's audition", () => {
  it("⭐ is a sibling of the row, because a button cannot be nested in a button", () => {
    const li = list.indexOf("<li key={entry.assetId}>");
    const rowClose = list.indexOf("</button>", li);
    const audition = list.indexOf("instrument-audition-${entry.assetId}");
    expect(li, "the row wrapper").toBeGreaterThan(-1);
    expect(audition, "the audition control exists").toBeGreaterThan(rowClose);
  });
  it("⭐ is thumb-sized and names what it will play", () => {
    const at = list.indexOf("instrument-audition-${entry.assetId}");
    const block = list.slice(at, at + 900);
    expect(block, "44 px for a thumb").toContain("min-h-11 min-w-11");
    expect(block, "an accessible name").toContain("aria-label=");
    expect(block, "and it sounds the row's own asset").toMatch(/onAudition\(entry\.assetId\)/);
  });
  it("⭐ and does not exist when there is nothing to audition with", () => {
    expect(list, "the button is conditional").toMatch(/\{onAudition && \(/);
    expect(browser, "the browser passes it through only when given").toMatch(/\{\.\.\.\(onAudition \? \{ onAudition \} : \{\}\)\}/);
  });
});
describe("the audition's words", () => {
  it("⭐ exist in both languages, with a slot for the instrument's name", () => {
    const locale = readFileSync(resolve(__dirname, "../i18n/locales/common.ts"), "utf8");
    for (const key of ["instrument_auditioning:", "instrument_audition_hint:"]) {
      const at = locale.indexOf(key);
      expect(at, `${key} exists`).toBeGreaterThan(-1);
      const block = locale.slice(at, at + 260);
      expect(block, `${key} is English and Chinese`).toMatch(/en: ".*[\u4e00-\u9fff]|zh: "[\u4e00-\u9fff]/);
    }
    expect(locale.slice(locale.indexOf("instrument_auditioning:"), locale.indexOf("instrument_auditioning:") + 160)).toContain("{name}");
  });
});
