export interface StorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
}
export function createStorageFallback(seed?: Iterable<[string, string]>): StorageLike {
  const map = new Map<string, string>();
  if (seed) for (const [k, v] of seed) map.set(String(k), String(v));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    getItem(key: string) {
      const k = String(key);
      return map.has(k) ? (map.get(k) as string) : null;
    },
    setItem(key: string, value: string) {
      map.set(String(key), String(value));
    },
    removeItem(key: string) {
      map.delete(String(key));
    },
    clear() {
      map.clear();
    },
  };
}
export function installWebStorage(
  target: Record<string, unknown> = globalThis as unknown as Record<string, unknown>,
  windowLike?: { localStorage?: StorageLike; sessionStorage?: StorageLike } | null
): { localStorage: StorageLike; sessionStorage: StorageLike; source: "jsdom" | "fallback" } {
  const win =
    windowLike === undefined
      ? typeof window !== "undefined"
        ? (window as unknown as { localStorage?: StorageLike; sessionStorage?: StorageLike })
        : null
      : windowLike;
  const readWin = (name: "localStorage" | "sessionStorage"): StorageLike | null => {
    try {
      const value = win?.[name];
      if (value && typeof value.setItem === "function" && typeof value.clear === "function") {
        const probe = "__groove_storage_probe__";
        value.setItem(probe, "1");
        value.removeItem(probe);
        return value;
      }
    } catch {
      /* opaque origin, or a Node global that throws without a storage file */
    }
    return null;
  };
  const local = readWin("localStorage");
  const session = readWin("sessionStorage");
  const source: "jsdom" | "fallback" = local ? "jsdom" : "fallback";
  const localImpl = local ?? createStorageFallback();
  const sessionImpl = session ?? createStorageFallback();
  const define = (name: string, value: unknown) => {
    try {
      Object.defineProperty(target, name, { value, configurable: true, writable: true });
    } catch {
      target[name] = value;
    }
  };
  define("localStorage", localImpl);
  define("sessionStorage", sessionImpl);
  return { localStorage: localImpl, sessionStorage: sessionImpl, source };
}
