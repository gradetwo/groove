import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(TEST_DIR, "..");
const read = (relative: string) => readFileSync(path.join(SRC_DIR, relative), "utf8");
const css = read("index.css");
const ruler = read("components/sequencer/Ruler.tsx");
const trackRow = read("components/sequencer/TrackRow.tsx");
const velocityLane = read("components/sequencer/VelocityLane.tsx");
function declaredWidths(): { base: string; sm: string } {
  const base = css.match(/--trk-head-w:\s*([^;]+);/);
  expect(base, "--trk-head-w is not declared in index.css").toBeTruthy();
  const sm = css.match(/@media \(min-width: 640px\)\s*\{[^}]*:root\s*\{[^}]*--trk-head-w:\s*([^;]+);/);
  expect(sm, "--trk-head-w has no sm: override").toBeTruthy();
  return { base: base![1].trim(), sm: sm![1].trim() };
}
describe("the frozen left column has exactly one width", () => {
  it("declares the width and the gap once, as variables", () => {
    const { base, sm } = declaredWidths();
    expect(base).toBe("142px");
    expect(sm).toBe("176px");
    expect(css).toMatch(/--trk-head-gap:\s*[^;]+;/);
  });
  it("gives the ruler label, the track header and the velocity lane that same variable", () => {
    for (const [name, source] of [["Ruler.tsx", ruler], ["TrackRow.tsx", trackRow], ["VelocityLane.tsx", velocityLane]] as const) {
      expect(source, `${name} does not use --trk-head-w`).toContain("w-[var(--trk-head-w)]");
    }
  });
  it("keeps no second hardcoded width for that column", () => {
    for (const [name, source] of [["Ruler.tsx", ruler], ["TrackRow.tsx", trackRow], ["VelocityLane.tsx", velocityLane]] as const) {
      for (const stale of ["w-[138px]", "w-[142px]", "w-[126px]", "w-[172px]", "w-[176px]"]) {
        expect(source, `${name} reintroduced a hardcoded column width (${stale})`).not.toContain(stale);
      }
    }
    /*
     * The scrollbar-gutter clause that lived here asked `src/index.css` to carry
     * `margin-left: var(--trk-head-w)`. That value sat on `.custom-sequencer-scroll`, the v1 step
     * matrix's own scrollbar, which went with the studio and had no consumer left — so the clause
     * was measuring a rule nothing could apply. `check:css` found it; retired rather than moved.
     */
  });
  it("uses one gap between the column and the first step, in the ruler and in the rows", () => {
    expect(ruler).toContain("gap-[var(--trk-head-gap)]");
    expect(trackRow).toContain("gap-[var(--trk-head-gap)]");
    const rowClassList = (source: string) => {
      const marker = "flex items-center gap-[var(--trk-head-gap)]";
      const at = source.indexOf(marker);
      if (at < 0) return "";
      const before = source.slice(0, at);
      const start = Math.max(before.lastIndexOf("`"), before.lastIndexOf('"')) + 1;
      const after = at + marker.length;
      const rest = source.slice(after);
      const end = Math.min(
        ...["`", '"'].map((quote) => (rest.indexOf(quote) >= 0 ? rest.indexOf(quote) : Infinity))
      );
      return source.slice(start, after + end);
    };
    for (const [name, source] of [["ruler", ruler], ["rows", trackRow]] as const) {
      const gaps = rowClassList(source).match(/\bgap-[^ "'`]+/g) ?? [];
      expect(gaps, `${name}: the outer row must carry exactly the variable gap`).toEqual(["gap-[var(--trk-head-gap)]"]);
    }
  });
});
describe("the phone track header fits its column", () => {
  it("marks every control that does not fit as desktop-only", () => {
    for (const testId of ["track-audition-", "track-inspector-open-", "chord-duration-button-"]) {
      const marker = trackRow.indexOf(testId);
      expect(marker, `${testId} is gone from TrackRow`).toBeGreaterThan(-1);
    }
    const desktopOnlyMarkers = trackRow.match(/trk-head-desktop-only/g) ?? [];
    expect(desktopOnlyMarkers.length).toBeGreaterThanOrEqual(4);
    const desktopGroupMarkers = trackRow.match(/trk-head-desktop-group/g) ?? [];
    expect(desktopGroupMarkers.length).toBeGreaterThanOrEqual(2);
  });
  it("hides those controls with a media query that beats their own display class", () => {
    expect(css).toMatch(/@media \(max-width: 639px\)\s*\{[\s\S]*?\.trk-head-desktop-only\s*\{\s*display:\s*none\s*!important;/);
    expect(css).toMatch(/\.trk-head-desktop-group\s*\{\s*display:\s*none\s*!important;/);
  });
  it("keeps mute and solo in the phone column, so they stay one tap from the row", () => {
    for (const testId of ["track-audition-", "chord-duration-button-"]) {
      const idx = trackRow.indexOf(testId);
      const classAt = trackRow.indexOf("className=", idx);
      const cls = trackRow.slice(classAt, classAt + 160);
      expect(cls, `${testId} should be desktop-only`).toContain("trk-head-desktop-only");
    }
    const muteIdx = trackRow.indexOf('aria-label={isMute ? t("track_unmute_aria")');
    expect(muteIdx).toBeGreaterThan(-1);
    for (const idx of [muteIdx, trackRow.indexOf('aria-label={isSolo ? t("track_unsolo_aria")')]) {
      const classAt = trackRow.lastIndexOf("className=", idx);
      const cls = trackRow.slice(classAt, classAt + 160);
      expect(cls).not.toContain("trk-head-desktop-only");
    }
  });
  it("offers the desktop-only audition gesture from the inspector on phones", () => {
    const inspector = read("components/console/TrackInspector.tsx");
    expect(inspector).toContain("track-inspector-audition");
    expect(inspector).toContain("onAudition");
    const studio = read("components/arrangement/ArrangementViewV2.tsx");
    expect(studio).toContain("onAudition={");
    expect(studio).toContain("player?.audition?.({");
  });
});
