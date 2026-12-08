import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor, act } from "@testing-library/react";
import { LanguageProvider } from "../i18n/LanguageContext";
import { ClipPrefetch, MobileClipPlayer } from "../mobile/MobileClipPlayer";
const CLIP_URL = "https://r2mirror.groove.wangda.today/clips/chicago-house.mp3";
const hoisted = vi.hoisted(() => ({
  clip: {
    genreId: "chicago-house",
    url: "https://r2mirror.groove.wangda.today/clips/chicago-house.mp3",
    seconds: 16.6,
    bytes: 400030,
    engineVersion: "2.36.3",
    recordedLanes: 6,
    warnings: [],
  },
}));
vi.mock("../data/genreClips", () => ({
  readClipManifest: () => ({ bars: 8, clips: [] }),
  clipForGenre: () => hoisted.clip,
  staleClips: () => [],
}));
const okResponse = () => ({ ok: true, blob: async () => new Blob(["x"]) }) as unknown as Response;
const realCreateObjectURL = URL.createObjectURL;
const realRevokeObjectURL = URL.revokeObjectURL;
function stubObjectUrls() {
  const createObjectURL = vi.fn(() => `blob:mock-${createObjectURL.mock.calls.length}`);
  const revokeObjectURL = vi.fn();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: createObjectURL });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: revokeObjectURL });
  return { createObjectURL, revokeObjectURL };
}
let networkState = 0;
const setNetworkState = (value: number) => {
  networkState = value;
};
beforeEach(() => {
  setNetworkState(0);
  Object.defineProperty(HTMLMediaElement.prototype, "networkState", {
    configurable: true,
    get: () => networkState,
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: realCreateObjectURL });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: realRevokeObjectURL });
  delete (HTMLMediaElement.prototype as unknown as Record<string, unknown>).networkState;
});
describe("the phone clip cache", () => {
  it("⭐ dedupes in-flight requests: two concurrent loads of one URL fetch once", async () => {
    const fetchSpy = vi.fn(async () => ({ ok: true, blob: async () => new Blob(["x"]) }) as unknown as Response);
    vi.stubGlobal("fetch", fetchSpy);
    const { createObjectURL, revokeObjectURL } = stubObjectUrls();
    createObjectURL.mockReturnValue("blob:mock");
    void revokeObjectURL;
    const cache = new ClipPrefetch();
    const [a, b] = await Promise.all([cache.load("https://r2/clip.mp3"), cache.load("https://r2/clip.mp3")]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(a).toBe("blob:mock");
    expect(b).toBe(a);
    vi.unstubAllGlobals();
  });
  it("⭐ a second load of a cached URL issues no further fetch", async () => {
    const fetchSpy = vi.fn(async () => ({ ok: true, blob: async () => new Blob(["x"]) }) as unknown as Response);
    vi.stubGlobal("fetch", fetchSpy);
    const { createObjectURL, revokeObjectURL } = stubObjectUrls();
    createObjectURL.mockReturnValue("blob:mock");
    void revokeObjectURL;
    const cache = new ClipPrefetch();
    await cache.load("https://r2/clip.mp3");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(cache.cached("https://r2/clip.mp3")).toBe("blob:mock");
    await cache.load("https://r2/clip.mp3");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
  it("⭐ does not prefetch a URL the element is already loading — the element's request is the download", async () => {
    const fetchSpy = vi.fn(async () => okResponse());
    vi.stubGlobal("fetch", fetchSpy);
    const { createObjectURL } = stubObjectUrls();
    const audio = document.createElement("audio");
    audio.src = CLIP_URL;
    setNetworkState(HTMLMediaElement.NETWORK_LOADING);
    const cache = new ClipPrefetch();
    const objectUrl = await cache.load(CLIP_URL, { element: audio, url: CLIP_URL });
    expect(fetchSpy, "no prefetch fetch is issued at all").not.toHaveBeenCalled();
    expect(objectUrl, "there is nothing for the prefetch to hand back").toBeUndefined();
    expect(createObjectURL, "and no blob is minted").not.toHaveBeenCalled();
  });
  it("⭐ still prefetches the same URL when the element is idle — the skip is not a blanket refusal", async () => {
    const fetchSpy = vi.fn(async () => okResponse());
    vi.stubGlobal("fetch", fetchSpy);
    stubObjectUrls();
    const audio = document.createElement("audio");
    audio.src = CLIP_URL;
    setNetworkState(HTMLMediaElement.NETWORK_IDLE);
    const cache = new ClipPrefetch();
    await cache.load(CLIP_URL, { element: audio, url: CLIP_URL });
    expect(fetchSpy, "an idle element has not started paying for the bytes").toHaveBeenCalledTimes(1);
  });
  it("⭐ a different URL on the element does not suppress the prefetch for this one", async () => {
    const fetchSpy = vi.fn(async () => okResponse());
    vi.stubGlobal("fetch", fetchSpy);
    stubObjectUrls();
    const audio = document.createElement("audio");
    audio.src = "https://r2mirror.groove.wangda.today/clips/bebop.mp3";
    setNetworkState(HTMLMediaElement.NETWORK_LOADING);
    const cache = new ClipPrefetch();
    await cache.load(CLIP_URL, { element: audio, url: CLIP_URL });
    expect(fetchSpy, "another clip's load is not this clip's download").toHaveBeenCalledTimes(1);
  });
  it("⭐ releases a blob the element has no use for, and keeps the cache when it does", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => okResponse()));
    const { createObjectURL, revokeObjectURL } = stubObjectUrls();
    const cache = new ClipPrefetch();
    await cache.load(CLIP_URL);
    cache.release(CLIP_URL);
    expect(revokeObjectURL, "released rather than pinned").toHaveBeenCalledWith("blob:mock-1");
    expect(cache.cached(CLIP_URL), "and forgotten").toBeUndefined();
    await cache.load(CLIP_URL);
    expect(cache.cached(CLIP_URL)).toBe("blob:mock-2");
    expect(createObjectURL).toHaveBeenCalledTimes(2);
    cache.release(CLIP_URL, "blob:mock-2");
    expect(revokeObjectURL, "only the unused blob was revoked").toHaveBeenCalledTimes(1);
    expect(cache.cached(CLIP_URL)).toBe("blob:mock-2");
  });
  it("⭐ revoking on unmount cannot miss a fetch that is still in flight", async () => {
    let resolveFetch: ((value: Response) => void) | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            resolveFetch = resolve;
          })
      )
    );
    const { createObjectURL, revokeObjectURL } = stubObjectUrls();
    const cache = new ClipPrefetch();
    const inFlight = cache.load(CLIP_URL);
    cache.dispose();
    resolveFetch?.(okResponse());
    await inFlight;
    expect(createObjectURL, "the blob is not pinned past the component that asked for it").toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-1");
    expect(cache.cached(CLIP_URL)).toBeUndefined();
  });
});
