import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  DENSITY_TIERS,
  DEFAULT_LAYOUT_PREFS,
  LAYOUT_BOOLEAN_KEYS,
  LAYOUT_PREFS_KEY,
  LAYOUT_PREFS_VERSION,
  SESSION_ONLY_FLAGS,
  clearLayoutPrefs,
  coerceLayoutPrefs,
  defaultLayoutPrefs,
  loadLayoutPrefs,
  saveLayoutPrefs,
  toPersistedShape,
} from "../features/sequencer/layoutPrefs";
function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
    raw: map,
  } as unknown as Storage & { raw: Map<string, string> };
}
const write = (storage: Storage, value: unknown) =>
  storage.setItem(LAYOUT_PREFS_KEY, typeof value === "string" ? value : JSON.stringify(value));
describe("G-03 · round trip", () => {
  it("returns defaults when nothing has been stored", () => {
    expect(loadLayoutPrefs(memoryStorage())).toEqual(DEFAULT_LAYOUT_PREFS);
  });
  it("restores every persisted toggle after a save", () => {
    const storage = memoryStorage();
    saveLayoutPrefs(
      { isSidebarCollapsed: true, isEditorMaximized: true, isVelocityLaneOpen: true, isAnalyzerOpen: false, showAdvancedControls: true, density: "compact", autoFollowPlayhead: false },
      storage
    );
    const restored = loadLayoutPrefs(storage);
    expect(restored.isSidebarCollapsed).toBe(true);
    expect(restored.isEditorMaximized).toBe(true);
    expect(restored.isVelocityLaneOpen).toBe(true);
    expect(restored.isAnalyzerOpen).toBe(false);
    expect(restored.showAdvancedControls).toBe(true);
    expect(restored.autoFollowPlayhead).toBe(false);
    expect(restored.density).toBe("compact");
    expect(restored.version).toBe(LAYOUT_PREFS_VERSION);
  });
  it("stamps the schema version into the payload", () => {
    const storage = memoryStorage();
    saveLayoutPrefs({ isAnalyzerOpen: true }, storage);
    const stored = JSON.parse(storage.getItem(LAYOUT_PREFS_KEY)!);
    expect(stored.version).toBe(LAYOUT_PREFS_VERSION);
  });
  it("merges a partial save instead of dropping the other fields", () => {
    const storage = memoryStorage();
    saveLayoutPrefs({ isSidebarCollapsed: true, density: "comfortable" }, storage);
    saveLayoutPrefs({ isAnalyzerOpen: true }, storage);
    const restored = loadLayoutPrefs(storage);
    expect(restored.isSidebarCollapsed).toBe(true);
    expect(restored.density).toBe("comfortable");
    expect(restored.isAnalyzerOpen).toBe(true);
  });
  it("saveLayoutPrefs returns the preferences now in effect", () => {
    const storage = memoryStorage();
    const returned = saveLayoutPrefs({ isEditorMaximized: true }, storage);
    expect(returned.isEditorMaximized).toBe(true);
    expect(returned).toEqual(loadLayoutPrefs(storage));
  });
});
describe("G-03 · corruption class 1 — null / empty", () => {
  it("falls back to defaults for an absent key", () => {
    const storage = memoryStorage();
    expect(() => loadLayoutPrefs(storage)).not.toThrow();
    expect(loadLayoutPrefs(storage)).toEqual(DEFAULT_LAYOUT_PREFS);
  });
  it("falls back to defaults for an empty string", () => {
    const storage = memoryStorage();
    write(storage, "");
    expect(loadLayoutPrefs(storage)).toEqual(DEFAULT_LAYOUT_PREFS);
  });
});
describe("G-03 · corruption class 2 — invalid JSON", () => {
  it("falls back to defaults instead of throwing", () => {
    const storage = memoryStorage();
    write(storage, "{not json at all");
    expect(() => loadLayoutPrefs(storage)).not.toThrow();
    expect(loadLayoutPrefs(storage)).toEqual(DEFAULT_LAYOUT_PREFS);
  });
  it.each(["undefined", "NaN", "[1,2,3]", '"a string"', "42", "true"])(
    "falls back to defaults for the non-object payload %s",
    (payload) => {
      const storage = memoryStorage();
      write(storage, payload);
      expect(() => loadLayoutPrefs(storage)).not.toThrow();
      expect(loadLayoutPrefs(storage)).toEqual(DEFAULT_LAYOUT_PREFS);
    }
  );
});
describe("G-03 · corruption class 3 — unknown version", () => {
  it("falls back wholesale for a future version", () => {
    const storage = memoryStorage();
    write(storage, { version: 999, isSidebarCollapsed: true, density: "compact" });
    const restored = loadLayoutPrefs(storage);
    expect(restored).toEqual(DEFAULT_LAYOUT_PREFS);
  });
  it("falls back when the version is missing entirely", () => {
    const storage = memoryStorage();
    write(storage, { isSidebarCollapsed: true });
    expect(loadLayoutPrefs(storage)).toEqual(DEFAULT_LAYOUT_PREFS);
  });
  it("falls back when the version is the wrong type", () => {
    for (const version of ["1", null, true, 1.5]) {
      expect(coerceLayoutPrefs({ version, isSidebarCollapsed: true })).toEqual(DEFAULT_LAYOUT_PREFS);
    }
  });
});
describe("G-03 · corruption class 4 — wrong field types", () => {
  it("repairs a bad field in place and keeps the good ones", () => {
    const storage = memoryStorage();
    write(storage, {
      version: LAYOUT_PREFS_VERSION,
      isSidebarCollapsed: true,
      isEditorMaximized: "yes", // wrong type
      isVelocityLaneOpen: true,
      isAnalyzerOpen: 1, // wrong type
      showAdvancedControls: true,
      density: "compact",
    });
    const restored = loadLayoutPrefs(storage);
    expect(restored.isSidebarCollapsed).toBe(true);
    expect(restored.isVelocityLaneOpen).toBe(true);
    expect(restored.showAdvancedControls).toBe(true);
    expect(restored.density).toBe("compact");
    expect(restored.isEditorMaximized).toBe(false);
    expect(restored.isAnalyzerOpen).toBe(false);
  });
  it("rejects an unknown density tier", () => {
    expect(coerceLayoutPrefs({ version: LAYOUT_PREFS_VERSION, density: "ultra" }).density).toBe(DEFAULT_LAYOUT_PREFS.density);
    expect(coerceLayoutPrefs({ version: LAYOUT_PREFS_VERSION, density: 3 }).density).toBe(DEFAULT_LAYOUT_PREFS.density);
  });
  it("accepts every declared density tier", () => {
    for (const tier of DENSITY_TIERS) {
      expect(coerceLayoutPrefs({ version: LAYOUT_PREFS_VERSION, density: tier }).density).toBe(tier);
    }
  });
  it("tolerates extra unknown fields without adopting or choking on them", () => {
    const restored = coerceLayoutPrefs({ version: LAYOUT_PREFS_VERSION, isSidebarCollapsed: true, somethingFromTheFuture: { nested: true } });
    expect(restored.isSidebarCollapsed).toBe(true);
    expect(restored).not.toHaveProperty("somethingFromTheFuture");
  });
});
describe("G-03 · storage failures never propagate", () => {
  it("survives a throwing getItem", () => {
    const hostile = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("SecurityError");
      },
      removeItem: () => {
        throw new Error("SecurityError");
      },
    } as unknown as Storage;
    expect(() => loadLayoutPrefs(hostile)).not.toThrow();
    expect(loadLayoutPrefs(hostile)).toEqual(DEFAULT_LAYOUT_PREFS);
    expect(() => saveLayoutPrefs({ isAnalyzerOpen: true }, hostile)).not.toThrow();
  });
  it("survives a quota-exceeded write and still reports the new state", () => {
    const full = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {},
    } as unknown as Storage;
    const returned = saveLayoutPrefs({ isAnalyzerOpen: true }, full);
    expect(returned.isAnalyzerOpen).toBe(true);
  });
  it("works when there is no storage at all", () => {
    expect(() => loadLayoutPrefs(null)).not.toThrow();
    expect(loadLayoutPrefs(null)).toEqual(DEFAULT_LAYOUT_PREFS);
    expect(saveLayoutPrefs({ isSidebarCollapsed: true }, null).isSidebarCollapsed).toBe(true);
  });
});
describe("G-03 · must not pollute other data", () => {
  it("writes only its own versioned key", () => {
    const storage = memoryStorage({ groove_project_v1: '{"sentinel":true}' });
    saveLayoutPrefs({ isSidebarCollapsed: true }, storage);
    expect(storage.getItem("groove_project_v1")).toBe('{"sentinel":true}');
    expect([...storage.raw.keys()].sort()).toEqual([LAYOUT_PREFS_KEY, "groove_project_v1"].sort());
  });
  it("clear() removes only its own key, never the project snapshot", () => {
    const storage = memoryStorage({ groove_project_v1: '{"sentinel":true}' });
    saveLayoutPrefs({ isSidebarCollapsed: true }, storage);
    clearLayoutPrefs(storage);
    expect(storage.getItem(LAYOUT_PREFS_KEY)).toBeNull();
    expect(storage.getItem("groove_project_v1")).toBe('{"sentinel":true}');
  });
  it("never persists the session-only flags (D-06)", () => {
    const storage = memoryStorage();
    const roguePayload: Record<string, unknown> = { isSidebarCollapsed: true };
    for (const flag of SESSION_ONLY_FLAGS) roguePayload[flag] = true;
    saveLayoutPrefs(roguePayload as Parameters<typeof saveLayoutPrefs>[0], storage);
    const persisted = JSON.parse(storage.getItem(LAYOUT_PREFS_KEY)!);
    for (const flag of SESSION_ONLY_FLAGS) {
      expect(persisted).not.toHaveProperty(flag);
    }
    expect(Object.keys(persisted).sort()).toEqual(["version", "density", ...LAYOUT_BOOLEAN_KEYS].sort());
  });
});
describe("G-03 · shape is exactly what we think it is", () => {
  it("persists the version, the five booleans and the density tier — nothing else", () => {
    const shape = toPersistedShape({ ...defaultLayoutPrefs(), isAnalyzerOpen: true });
    expect(Object.keys(shape).sort()).toEqual(["version", "density", ...LAYOUT_BOOLEAN_KEYS].sort());
    expect(shape.isAnalyzerOpen).toBe(true);
  });
  it("hands out a mutable copy of the defaults, not the frozen shared object", () => {
    const a = defaultLayoutPrefs();
    a.isSidebarCollapsed = true;
    expect(defaultLayoutPrefs().isSidebarCollapsed).toBe(false);
  });
});
describe("G-03 · the real localStorage is used by default", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => window.localStorage.clear());
  it("round-trips through the browser storage this app actually ships against", () => {
    saveLayoutPrefs({ isSidebarCollapsed: true, density: "compact" });
    const stored = window.localStorage.getItem(LAYOUT_PREFS_KEY);
    expect(stored).toBeTruthy();
    expect(loadLayoutPrefs().isSidebarCollapsed).toBe(true);
  });
  it("does not throw when the stored blob is garbage", () => {
    window.localStorage.setItem(LAYOUT_PREFS_KEY, "{{{");
    const spy = vi.fn();
    try {
      spy(loadLayoutPrefs());
    } catch {
      throw new Error("loadLayoutPrefs must not throw on garbage input");
    }
    expect(spy).toHaveBeenCalledWith(DEFAULT_LAYOUT_PREFS);
  });
});
describe("D-02 · the preference store is wired", () => {
  const read = (rel: string) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");
  const settingsSource = read("src/components/settings/SettingsModal.tsx");
  const appSource = read("src/App.tsx");
  it("reads the preferences once on mount and writes them on change", () => {
    expect(settingsSource).toMatch(/loadLayoutPrefs\(\)/);
    expect(settingsSource).toMatch(/saveLayoutPrefs\(/);
  });
  it("offers every declared layout toggle, on the surface that owns it", () => {
    const surfaces = [settingsSource, read("src/components/arrangement/ArrangementViewV2.tsx"), read("src/components/arrangement/NewProjectPanelV2.tsx")].join("\n");
    for (const key of LAYOUT_BOOLEAN_KEYS) {
      expect(surfaces, "layout toggle " + key + " has no control").toContain(key);
    }
  });
  it("keeps the session-only flags out of what is persisted", () => {
    for (const flag of SESSION_ONLY_FLAGS) {
      expect(settingsSource, flag + " must stay session-only (D-06)").not.toMatch(
        new RegExp(`saveLayoutPrefs\\([^)]*${flag}`)
      );
    }
  });
  it("seeds the layout from the loaded preferences, not from a bare literal", () => {
    expect(settingsSource, "the modal does not read the stored preferences").toMatch(/useState<LayoutPrefs>\(\(\) => loadLayoutPrefs\(\)\)/);
  });
  it("is actually mounted by the app, or the modal is dead code", () => {
    expect(appSource, "the settings modal is never rendered").toContain("SettingsModal");
  });
});
