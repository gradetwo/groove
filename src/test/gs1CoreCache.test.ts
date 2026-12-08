import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createGs1Host, resetGs1CoreCache } from "../audio/gs1/Gs1Host";
describe("the GS-1 core fetch", () => {
  let restoreFetch: (() => void) | null = null;
  beforeEach(() => {
    resetGs1CoreCache();
  });
  afterEach(() => {
    resetGs1CoreCache();
    restoreFetch?.();
    restoreFetch = null;
  });
  function installCountingFetch() {
    const calls: string[] = [];
    const original = globalThis.fetch;
    const validWasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
    globalThis.fetch = (async (url: string) => {
      calls.push(String(url));
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => validWasm.slice().buffer,
      };
    }) as unknown as typeof fetch;
    restoreFetch = () => {
      globalThis.fetch = original;
    };
    return calls;
  }
  it("fetches the core once for repeated host builds", async () => {
    const calls = installCountingFetch();
    const context = {
      audioWorklet: { addModule: async () => {} },
      sampleRate: 44100,
    } as unknown as AudioContext;
    await createGs1Host({ context }).catch(() => {});
    await createGs1Host({ context }).catch(() => {});
    await createGs1Host({ context }).catch(() => {});
    const coreFetches = calls.filter((u) => u.endsWith(".wasm"));
    expect(coreFetches.length, `fetches: ${calls.join(", ")}`).toBe(1);
  });
  it("shares one in-flight fetch between concurrent callers", async () => {
    const calls = installCountingFetch();
    const context = {
      audioWorklet: { addModule: async () => {} },
      sampleRate: 44100,
    } as unknown as AudioContext;
    await Promise.all([
      createGs1Host({ context }).catch(() => {}),
      createGs1Host({ context }).catch(() => {}),
      createGs1Host({ context }).catch(() => {}),
    ]);
    expect(calls.filter((u) => u.endsWith(".wasm")).length).toBe(1);
  });
  it("does not cache a failure, so one transient error is not permanent", async () => {
    let attempt = 0;
    const original = globalThis.fetch;
    const validWasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
    globalThis.fetch = (async () => {
      attempt += 1;
      if (attempt === 1) throw new Error("transient network failure");
      return { ok: true, status: 200, arrayBuffer: async () => validWasm.slice().buffer };
    }) as unknown as typeof fetch;
    restoreFetch = () => {
      globalThis.fetch = original;
    };
    const context = {
      audioWorklet: { addModule: async () => {} },
      sampleRate: 44100,
    } as unknown as AudioContext;
    await createGs1Host({ context }).catch(() => {});
    await createGs1Host({ context }).catch(() => {});
    expect(attempt, "the failed fetch must be retried, not remembered").toBe(2);
  });
});
setGs1OfflineCapability("usable");
