import { describe, expect, it } from "vitest";
import { countGenreChunks, PROFILES, profileTargetUrl, run, summarizeRun } from "../../scripts/measure_live_perf.mjs";
const DESKTOP = PROFILES.find((profile) => !profile.mobile)!;
const MOBILE = PROFILES.find((profile) => profile.mobile)!;
const METRIC_KEYS = ["fcp", "lcp", "cls", "dcl", "load", "wallMs", "totalTransferredKb", "jsKb", "cssKb", "imageKb", "resources"];
interface FakePageOptions { evaluateError?: Error; }
class FakePage {
  readonly navigations: string[] = [];
  constructor(private readonly expectedPath: string, private readonly options: FakePageOptions = {}) {}
  on(): void {}
  async goto(url: string): Promise<null> {
    this.navigations.push(url);
    return null;
  }
  async waitForLoadState(): Promise<void> {}
  url(): string {
    return `http://127.0.0.1:9${this.expectedPath}`;
  }
  async evaluate(): Promise<unknown> {
    if (this.options.evaluateError) throw this.options.evaluateError;
    return { fcp: 1200, lcp: 2400, cls: 0.01, domContentLoaded: 1100, loadEvent: 2200, resourceCount: 31, transferredBytes: 2 * 1024 * 1024, sizeByUrl: {} };
  }
  async close(): Promise<void> {}
}
class FakeBrowser {
  readonly pages: FakePage[] = [];
  private opened = 0;
  constructor(private readonly failing: "none" | "mobile" | "all" = "none") {}
  async newContext(): Promise<unknown> {
    const profile = PROFILES[this.opened++]!;
    const shouldFail = this.failing === "all" || (this.failing === "mobile" && profile.mobile);
    const page = new FakePage(profile.path, shouldFail ? { evaluateError: new Error("Execution context was destroyed, most likely because of a navigation.") } : {});
    this.pages.push(page);
    return {
      newPage: async () => page,
      newCDPSession: async () => ({ send: async () => {} }),
      close: async () => {},
    };
  }
}
describe("every profile measures the surface it names", () => {
  it("sends the mobile profile to the phone shell rather than to the desktop root", () => {
    expect(profileTargetUrl("http://127.0.0.1:1234", MOBILE)).toBe("http://127.0.0.1:1234/m");
    expect(profileTargetUrl("http://127.0.0.1:1234", DESKTOP)).toBe("http://127.0.0.1:1234/");
  });
  it("names a path for every profile, so a new one cannot inherit 'wherever the app lands'", () => {
    for (const profile of PROFILES) {
      expect(profile.path, `${profile.name} declares no path`).toMatch(/^\//);
    }
  });
  it("counts genre code chunks, and does not count the clip manifest the phone shell reads", () => {
    expect(countGenreChunks(["http://x/assets/genre-house-Ca6kEOtc.js"])).toEqual(["genre-house-Ca6kEOtc.js"]);
    expect(countGenreChunks(["http://x/genre-clips.json"])).toEqual([]);
    expect(countGenreChunks(["http://x/assets/genre-house.js", "http://x/genre-clips.json", "http://x/assets/vendor-react.js"])).toEqual(["genre-house.js"]);
  });
  it("measures two different pages, and reports a result for both", async () => {
    const browser = new FakeBrowser();
    const { results, failures, summary } = await run({ browser: browser as never, base: "http://127.0.0.1:1234" });
    expect(failures).toEqual([]);
    expect(results.map((result) => result.profile)).toEqual(PROFILES.map((profile) => profile.name));
    expect(browser.pages.map((page) => page.navigations)).toEqual([["http://127.0.0.1:1234/"], ["http://127.0.0.1:1234/m"]]);
    for (const result of results) {
      for (const key of METRIC_KEYS) {
        expect(result, `${result.profile} is missing ${key}`).toHaveProperty(key);
      }
      expect(result.genreChunksOnLoad).toBe(0);
    }
    expect(summary.ok).toBe(true);
  });
});
describe("a profile that failed fails the run", () => {
  it("records the failure and turns the verdict red instead of printing FAILED and exiting 0", async () => {
    const { results, failures, summary } = await run({ browser: new FakeBrowser("mobile") as never, base: "http://127.0.0.1:9" });
    expect(failures.map((failure) => failure.profile)).toEqual([MOBILE.name]);
    expect(failures[0]!.error).toContain("Execution context was destroyed");
    expect(results.map((result) => result.profile)).toEqual([DESKTOP.name]);
    expect(summary.ok).toBe(false);
    expect(summary.problems.join("\n")).toContain(MOBILE.name);
  });
  it("fails the run rather than the profile when no page can be driven at all", async () => {
    const { results, failures, summary } = await run({ browser: new FakeBrowser("all") as never, base: "http://127.0.0.1:9" });
    expect(results).toEqual([]);
    expect(failures).toHaveLength(2);
    expect(summary.ok).toBe(false);
  });
  it("turns the A-01 genre-chunk judgement red the way it always did", () => {
    const measured = [DESKTOP, MOBILE].map((profile) => ({
      profile: profile.name,
      path: profile.path,
      landedPath: profile.path,
      genreChunksOnLoad: 2,
      genreChunkNames: ["genre-house.js", "genre-techno.js"],
      fcp: 1000,
      fcpFallback: false,
      lcp: 2000,
      cls: 0,
      dcl: 900,
      load: 1800,
      wallMs: 2500,
      totalTransferredKb: 1,
      jsKb: 1,
      cssKb: 0,
      imageKb: 0,
      resources: 1,
    }));
    const summary = summarizeRun(measured, [], 1);
    expect(summary.ok).toBe(false);
    expect(summary.problems.join("\n")).toContain("A-01 regression");
  });
  it("does not call an empty run complete", () => {
    expect(summarizeRun([], [], 1).ok).toBe(false);
  });
});
