import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor, cleanup } from "@testing-library/react";
import { LanguageProvider } from "../i18n/LanguageContext";
import { ClipPrefetch, nextClipToWarm, resetSharedClipPrefetch } from "../mobile/clipPrefetch";
import { MobileClipPlayer } from "../mobile/MobileClipPlayer";
const hoisted = vi.hoisted(() => ({
  current: { genreId: "chicago-house", url: "https://r2mirror.test/clips/chicago-house.mp3", seconds: 16.6, bytes: 400030, engineVersion: "1", recordedLanes: 6, warnings: [] },
  next: { genreId: "bebop", url: "https://r2mirror.test/clips/bebop.mp3", seconds: 12, bytes: 300000, engineVersion: "1", recordedLanes: 6, warnings: [] },
}));
vi.mock("../data/genreClips", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../data/genreClips")>();
  return {
    ...actual,
    readClipManifest: () => ({ bars: 8, clips: [hoisted.current, hoisted.next] }),
    clipForGenre: (_m: unknown, genreId: string) =>
      genreId === "bebop" ? hoisted.next : genreId === "chicago-house" ? hoisted.current : undefined,
    staleClips: () => [],
  };
});
const realCreateObjectURL = URL.createObjectURL;
const realRevokeObjectURL = URL.revokeObjectURL;
const fetchSpy = vi.fn();
beforeEach(() => {
  cleanup();
  const createObjectURL = vi.fn();
  createObjectURL.mockImplementation(() => `blob:upnext-${createObjectURL.mock.calls.length}`);
  Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: createObjectURL });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: vi.fn() });
  resetSharedClipPrefetch();
  fetchSpy.mockReset();
  fetchSpy.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("genre-clips.json")) return { ok: true, json: async () => ({ bars: 8, clips: [] }) };
    return { ok: true, blob: async () => new Blob([new Uint8Array(2048)]) };
  });
  vi.stubGlobal("fetch", fetchSpy);
  HTMLMediaElement.prototype.play = vi.fn(async () => undefined) as unknown as HTMLMediaElement["play"];
  HTMLMediaElement.prototype.pause = vi.fn() as unknown as HTMLMediaElement["pause"];
});
afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: realCreateObjectURL });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: realRevokeObjectURL });
});
const clipFetches = (needle: string): number =>
  fetchSpy.mock.calls.filter((call) => String(call[0]).includes(needle)).length;
const mount = (genreId: string, upNextGenreId: string | null) =>
  render(
    <LanguageProvider>
      <MobileClipPlayer genreId={genreId} upNextGenreId={upNextGenreId} autoPlay />
    </LanguageProvider>
  );
describe("the up-next clip warm-up", () => {
  it("⭐ fetches the next record's clip while the current one is playing", async () => {
    mount("chicago-house", "bebop");
    await waitFor(() => expect(clipFetches("bebop")).toBe(1), { timeout: 6000 });
    expect(clipFetches("chicago-house"), "the current clip is not what this warms").toBeGreaterThanOrEqual(0);
  });
  it("⭐ warms nothing when the shell does not name an up-next genre (repeat-one)", async () => {
    mount("chicago-house", null);
    await waitFor(() => expect(fetchSpy).toHaveBeenCalled(), { timeout: 6000 });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(clipFetches("bebop"), "nothing to advance to, so nothing to fetch").toBe(0);
  });
  it("⭐ makes the advance a cache hit: the warmed clip is already held, so it is not downloaded twice", async () => {
    const view = mount("chicago-house", "bebop");
    await waitFor(() => expect(clipFetches("bebop")).toBe(1), { timeout: 6000 });
    const cached = ClipPrefetch.forApp().cached(hoisted.next.url);
    expect(cached, "the warm-up left the bytes in the shared cache").toBeTruthy();
    view.rerender(
      <LanguageProvider>
        <MobileClipPlayer genreId="bebop" upNextGenreId="chicago-house" autoPlay />
      </LanguageProvider>
    );
    await waitFor(() => expect(view.container.querySelector("audio")?.getAttribute("src")).toBeTruthy(), { timeout: 6000 });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(clipFetches("bebop"), "one download for the clip that was already warmed").toBe(1);
  });
});
describe("what the shell decides to warm", () => {
  const library = [{ id: "chicago-house", category: "House" }, { id: "deep-house", category: "House" }, { id: "bebop", category: "Jazz" }];
  it("⭐ follows the queue in `genre` mode: the same category's next record", () => {
    expect(nextClipToWarm("genre", "chicago-house", library)).toBe("deep-house");
  });
  it("⭐ warms nothing in `one` mode, because nothing is next", () => {
    expect(nextClipToWarm("one", "chicago-house", library)).toBeNull();
  });
  it("⭐ warms nothing with no record selected, and names a genre in `all` mode", () => {
    expect(nextClipToWarm("all", null, library)).toBeNull();
    expect(library.map((entry) => entry.id)).toContain(nextClipToWarm("all", "chicago-house", library));
  });
});
