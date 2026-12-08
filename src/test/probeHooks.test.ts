import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installProbeHooks, probeRequested, uninstallProbeHooks } from "../platform/probeHooks";
const surface = {
  engine: {} as never,
  readState: () => ({}) as never,
  commit: () => {},
};
describe("probe hooks · only when the URL asks", () => {
  beforeEach(() => {
    uninstallProbeHooks();
  });
  afterEach(() => {
    uninstallProbeHooks();
  });
  it("reads the flag from the search string", () => {
    expect(probeRequested("?probe=1")).toBe(true);
    expect(probeRequested("?tab=studio&probe=1")).toBe(true);
    expect(probeRequested("?probe=0")).toBe(false);
    expect(probeRequested("?probe=yes")).toBe(false);
    expect(probeRequested("")).toBe(false);
    expect(probeRequested("?tab=studio")).toBe(false);
  });
  it("installs only for the flag, and removes itself", () => {
    expect(installProbeHooks(surface, "?tab=studio")).toBe(false);
    expect(window.__grooveProbe).toBeUndefined();
    expect(installProbeHooks(surface, "?tab=studio&probe=1")).toBe(true);
    expect(window.__grooveProbe?.engine).toBe(surface.engine);
    uninstallProbeHooks();
    expect(window.__grooveProbe).toBeUndefined();
  });
  it("installs when the page asked before the app started, even though the modules loaded first", () => {
    uninstallProbeHooks();
    const launch = (window as unknown as { __grooveLaunchSearch?: string }).__grooveLaunchSearch;
    try {
      (window as unknown as { __grooveLaunchSearch?: string }).__grooveLaunchSearch = "?tab=studio&probe=1";
      expect(installProbeHooks(surface)).toBe(true);
      expect(window.__grooveProbe?.engine).toBe(surface.engine);
      uninstallProbeHooks();
    } finally {
      (window as unknown as { __grooveLaunchSearch?: string }).__grooveLaunchSearch = launch;
    }
  });
  it("keeps what an earlier install brought, because both shells install it", () => {
    const desktop = { engine: { id: "desktop" } } as unknown as Parameters<typeof installProbeHooks>[0];
    const phone = { engine: { id: "phone" }, auditionById: () => undefined } as unknown as Parameters<
      typeof installProbeHooks
    >[0];
    installProbeHooks(desktop, "?probe=1");
    installProbeHooks(phone, "?probe=1");
    expect(window.__grooveProbe?.engine).toEqual({ id: "phone" });
    expect(typeof window.__grooveProbe?.auditionById).toBe("function");
    uninstallProbeHooks();
  });
});
