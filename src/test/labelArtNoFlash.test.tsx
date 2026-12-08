import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useLabelArt } from "../hooks/useLabelArt";
const pending: Array<{ url: string; image: { onload: (() => void) | null; onerror: (() => void) | null } }> = [];
const realImage = globalThis.Image;
function installImageStub(): void {
  class StubImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    decoding = "";
    #src = "";
    set src(value: string) {
      this.#src = value;
      pending.push({ url: value, image: this as unknown as { onload: (() => void) | null; onerror: (() => void) | null } });
    }
    get src(): string {
      return this.#src;
    }
  }
  Object.defineProperty(globalThis, "Image", { configurable: true, writable: true, value: StubImage });
}
function resolve(url: string): void {
  const entry = pending.find((candidate) => candidate.url === url);
  if (!entry) throw new Error(`nothing is loading ${url}; pending: ${pending.map((p) => p.url).join(", ")}`);
  act(() => entry.image.onload?.());
}
function loadingFor(genreId: string): string {
  const entry = pending.find(
    (candidate) => candidate.url.startsWith("/covers/") && candidate.url.endsWith(`/${genreId}.jpg`)
  );
  if (!entry) throw new Error(`nothing is loading for ${genreId}; pending: ${pending.map((p) => p.url).join(", ")}`);
  return entry.url;
}
function failAllFor(genreId: string): void {
  let failedSomething = true;
  while (failedSomething) {
    failedSomething = false;
    for (const entry of pending.filter((candidate) => candidate.url.endsWith(`/${genreId}.jpg`))) {
      if (!entry.image.onerror) continue;
      const onerror = entry.image.onerror;
      entry.image.onerror = null;
      act(() => onerror());
      failedSomething = true;
    }
  }
}
beforeEach(() => {
  pending.length = 0;
  installImageStub();
});
afterEach(() => {
  Object.defineProperty(globalThis, "Image", { configurable: true, writable: true, value: realImage });
});
describe("the record's label while a cover loads", () => {
  it("⭐ keeps the previous artwork up until the new genre's cover has decoded", () => {
    const { result, rerender } = renderHook(({ genreId }) => useLabelArt(genreId), { initialProps: { genreId: "label-a-first" } });
    expect(result.current, "nothing has decoded yet").toBeNull();
    const first = loadingFor("label-a-first");
    resolve(first);
    expect(result.current?.key, "the first record's label is on the disc").toBe(first);
    rerender({ genreId: "label-a-second" });
    expect(result.current?.key, "the previous label stays up rather than clearing").toBe(first);
    const second = loadingFor("label-a-second");
    resolve(second);
    expect(result.current?.key, "and the new cover takes over once it has decoded").toBe(second);
  });
  it("⭐ a genre with no cover at all goes blank rather than keeping the last genre's artwork", () => {
    const { result, rerender } = renderHook(({ genreId }) => useLabelArt(genreId), { initialProps: { genreId: "label-b-first" } });
    resolve(loadingFor("label-b-first"));
    expect(result.current).not.toBeNull();
    rerender({ genreId: "label-b-nocover" });
    failAllFor("label-b-nocover");
    expect(result.current, "a wrong label is worse than plain paper").toBeNull();
  });
  it("⭐ a cover already decoded is handed back without a second load", () => {
    const { result, rerender } = renderHook(({ genreId }) => useLabelArt(genreId), { initialProps: { genreId: "label-c-first" } });
    const first = loadingFor("label-c-first");
    resolve(first);
    expect(result.current?.key).toBe(first);
    rerender({ genreId: "label-c-second" });
    const second = loadingFor("label-c-second");
    resolve(second);
    pending.length = 0;
    rerender({ genreId: "label-c-first" });
    expect(result.current?.key, "the cached picture is shown immediately").toBe(first);
    expect(pending, "and nothing is re-fetched").toHaveLength(0);
  });
});
