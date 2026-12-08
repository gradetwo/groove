import { describe, it, expect } from "vitest";
import { classifyDevice, DEVICE_QUERIES, PHONE_MAX_HEIGHT_PX, PHONE_MAX_WIDTH_PX, useDeviceCapabilities } from "../hooks/useDeviceCapabilities";
import { renderHook } from "@testing-library/react";
import fs from "node:fs";
import path from "node:path";
const base = { touch: false, phoneWidth: false, shortViewport: false, landscape: false, reducedMotion: false };
describe("device classification", () => {
  it("treats a desktop as neither touch nor phone", () => {
    const caps = classifyDevice(base);
    expect(caps).toMatchObject({ isTouch: false, isPhone: false, isMobile: false });
  });
  it("treats a portrait phone as mobile", () => {
    const caps = classifyDevice({ ...base, touch: true, phoneWidth: true });
    expect(caps).toMatchObject({ isTouch: true, isPhone: true, isMobile: true });
  });
  it("treats a landscape phone as mobile even though it is wider than the breakpoint", () => {
    const caps = classifyDevice({ ...base, touch: true, phoneWidth: false, shortViewport: true, landscape: true });
    expect(caps.isPhone).toBe(true);
    expect(caps.isMobile).toBe(true);
  });
  it("does not treat a touch laptop as a phone", () => {
    const caps = classifyDevice({ ...base, touch: true, phoneWidth: false, shortViewport: false });
    expect(caps).toMatchObject({ isTouch: true, isPhone: false, isMobile: false });
  });
  it("does not treat a narrow desktop window as mobile without touch", () => {
    const caps = classifyDevice({ ...base, touch: false, phoneWidth: true });
    expect(caps.isMobile).toBe(false);
  });
  it("does not mistake a landscape tablet for a landscape phone", () => {
    const caps = classifyDevice({ ...base, touch: true, landscape: true, shortViewport: false });
    expect(caps.isMobile).toBe(false);
  });
  it("carries the reduced-motion preference through", () => {
    expect(classifyDevice({ ...base, reducedMotion: true }).prefersReducedMotion).toBe(true);
  });
  it("flags a short landscape viewport, which is the shape with the least room", () => {
    const caps = classifyDevice({ ...base, touch: true, landscape: true, shortViewport: true });
    expect(caps.isShortLandscape).toBe(true);
  });
  it("does not flag portrait, nor a tall landscape viewport", () => {
    expect(classifyDevice({ ...base, touch: true, landscape: false, shortViewport: true }).isShortLandscape).toBe(false);
    expect(classifyDevice({ ...base, touch: true, landscape: true, shortViewport: false }).isShortLandscape).toBe(false);
  });
  it("builds both boundary queries from the tokens", () => {
    expect(DEVICE_QUERIES.short).toBe(`(max-height: ${PHONE_MAX_HEIGHT_PX}px)`);
    expect(DEVICE_QUERIES.phoneWidth).toBe(`(max-width: ${PHONE_MAX_WIDTH_PX}px)`);
  });
});
describe("mobile zoom and gesture guards", () => {
  const root = process.cwd();
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const css = fs.readFileSync(path.join(root, "src/index.css"), "utf8");
  const cssRules = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const blockOf = (selector: string): string => {
    const match = cssRules.match(new RegExp(`(?:^|\\n)\\s*${selector}\\s*\\{([^{}]*)\\}`));
    if (!match) throw new Error(`src/index.css has no \`${selector}\` block`);
    return match[1];
  };
  it("blocks viewport zoom at the source", () => {
    const meta = html.match(/<meta\s+name="viewport"\s+content="([^"]+)"/)?.[1] ?? "";
    expect(meta).toContain("width=device-width");
    expect(meta).toContain("initial-scale=1");
    expect(meta).toMatch(/maximum-scale=1(\.0)?/);
    expect(meta).toMatch(/user-scalable=no/);
  });
  it("removes the double-tap zoom on controls and the iOS callout globally", () => {
    expect(css).toMatch(/touch-action:\s*manipulation/);
    expect(css).toMatch(/-webkit-touch-callout:\s*none/);
  });
  it("does NOT put touch-action on the root, which broke trackpad scrolling", () => {
    for (const selector of ["html", "body"]) {
      expect(blockOf(selector), `${selector} block`).not.toMatch(/touch-action/);
    }
    expect(cssRules).toMatch(/button,[\s\S]{0,120}touch-action:\s*manipulation/);
  });
  it("suppresses overscroll on the horizontal axis only, so the page still scrolls", () => {
    for (const selector of ["html", "body"]) {
      const declarations = blockOf(selector) .split(";")
        .map((d) => d.trim().replace(/\s+/g, " "));
      expect(declarations, `${selector} block`).toContain("overscroll-behavior-x: none");
      expect(declarations, `${selector} block`).toContain("overscroll-behavior-y: auto");
      expect(declarations, `${selector} block`).not.toContain("overscroll-behavior: none");
      expect(declarations, `${selector} block`).not.toContain("overscroll-behavior-y: none");
    }
  });
});
describe("useDeviceCapabilities robustness", () => {
  it("mounts and returns the desktop default when matchMedia is unavailable", () => {
    const original = window.matchMedia;
    // @ts-expect-error deliberately removing an API the hook must tolerate losing.
    delete window.matchMedia;
    try {
      const { result } = renderHook(() => useDeviceCapabilities());
      expect(result.current.isMobile).toBe(false);
      expect(result.current.isTouch).toBe(false);
      expect(typeof result.current.isPhone).toBe("boolean");
    } finally {
      window.matchMedia = original;
    }
  });
});
