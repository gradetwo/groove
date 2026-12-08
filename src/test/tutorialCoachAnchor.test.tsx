import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import React from "react";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { resolve, join } from "node:path";
import { InteractiveTutorialCoach } from "../components/help/InteractiveTutorialCoach";
import { LanguageProvider } from "../i18n/LanguageContext";
import { TUTORIAL_COURSES } from "../data/tutorialCourses";
const SRC = resolve(__dirname, "..");
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...sourceFiles(full));
    else if (/\.tsx?$/.test(entry)) out.push(full);
  }
  return out;
}
function renderCoach(stepIndex: number, courseId = "drum") {
  return render(
    <LanguageProvider>
      <InteractiveTutorialCoach courseId={courseId} stepIndex={stepIndex} onStepChange={vi.fn()} onClose={vi.fn()} onNavigateTab={vi.fn()} />
    </LanguageProvider>
  );
}
function mountTarget(attribute: string, value: string, rect: Partial<DOMRect> = {}) {
  const el = document.createElement("button");
  el.setAttribute(attribute, value);
  el.getBoundingClientRect = () =>
    ({ top: 100, left: 40, width: 120, height: 30, ...rect }) as DOMRect;
  document.body.appendChild(el);
  return el;
}
let mounted: HTMLElement[] = [];
beforeEach(() => {
  mounted = [];
});
afterEach(() => {
  for (const el of mounted) el.remove();
});
function target(attribute: string, value: string, rect?: Partial<DOMRect>) {
  const el = mountTarget(attribute, value, rect);
  mounted.push(el);
  return el;
}
describe("tutorial coach · anchored steps", () => {
  it("rings the control a step is about, at the control's own rect", () => {
    target("data-testid", "arrangement-play", { top: 100, left: 40, width: 120, height: 30 });
    renderCoach(0);
    const ring = screen.getByTestId("tutorial-coach-anchor");
    expect(ring.style.top).toBe("96px");
    expect(ring.style.left).toBe("36px");
    expect(ring.style.width).toBe("128px");
    expect(ring.style.height).toBe("38px");
    expect(ring.className).toContain("pointer-events-none");
  });
  it("admits it cannot show the control instead of ringing empty space", () => {
    renderCoach(0);
    expect(screen.queryByTestId("tutorial-coach-anchor")).toBeNull();
    expect(screen.getByTestId("tutorial-coach-anchor-missing")).toBeTruthy();
  });
  it("shows neither a ring nor a complaint for a step that has no anchor", () => {
    renderCoach(1, "piano");
    expect(screen.queryByTestId("tutorial-coach-anchor")).toBeNull();
    expect(screen.queryByTestId("tutorial-coach-anchor-missing")).toBeNull();
  });
  it("re-measures when the step changes", () => {
    const play = target("data-testid", "arrangement-play", { top: 10, left: 10, width: 20, height: 20 });
    target("data-testid", "arrangement-grid", { top: 500, left: 300, width: 40, height: 40 });
    const { rerender } = renderCoach(0);
    expect(screen.getByTestId("tutorial-coach-anchor").style.top).toBe("6px");
    act(() => {
      rerender(
        <LanguageProvider>
          <InteractiveTutorialCoach courseId="drum" stepIndex={1} onStepChange={vi.fn()} onClose={vi.fn()} onNavigateTab={vi.fn()} />
        </LanguageProvider>
      );
    });
    expect(screen.getByTestId("tutorial-coach-anchor").style.top).toBe("496px");
    expect(play.getAttribute("data-testid")).toBe("arrangement-play");
  });
});
function anchorExists(sources: string, attribute: string, value: string): boolean {
  if (sources.includes(`${attribute}="${value}"`)) return true;
  const parts = value.split("-");
  for (let end = parts.length - 1; end >= 1; end--) {
    const prefix = parts.slice(0, end).join("-");
    if (sources.includes(`${attribute}={\`${prefix}-`)) return true;
  }
  return false;
}
describe("tutorial coach · anchor gate", () => {
  it("every anchored step names a control that exists in the source", () => {
    const sources = sourceFiles(SRC)
      .filter((file) => !file.includes("/test/"))
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    const anchors = TUTORIAL_COURSES.flatMap((course) =>
      course.steps.flatMap((step) => (step.anchor ? [{ course: course.id, ...step.anchor }] : []))
    );
    expect(anchors.length).toBeGreaterThanOrEqual(5);
    for (const anchor of anchors) {
      expect(
        anchorExists(sources, anchor.attribute, anchor.value),
        `${anchor.course}: no element carries ${anchor.attribute}="${anchor.value}"`
      ).toBe(true);
    }
  });
  it("would notice a control that no longer exists", () => {
    const sources = sourceFiles(SRC)
      .filter((file) => !file.includes("/test/"))
      .map((file) => readFileSync(file, "utf8"))
      .join("\n");
    expect(anchorExists(sources, "data-testid", "arrangement-play")).toBe(true);
    expect(anchorExists(sources, "data-testid", "this-control-does-not-exist")).toBe(false);
    expect(anchorExists(sources, "data-testid", "console-fader-99")).toBe(true);
    expect(anchorExists(sources, "data-testid", "no-such-widget-3")).toBe(false);
  });
});
