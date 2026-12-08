import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor, cleanup } from "@testing-library/react";
import { LanguageProvider } from "../i18n/LanguageContext";
import { MobileClipPlayer } from "../mobile/MobileClipPlayer";
const CLIP = "https://r2mirror.groove.wangda.today/clips/chicago-house.mp3";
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
const playMock = vi.fn(async () => undefined);
beforeEach(() => {
  cleanup();
  playMock.mockClear();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ bars: 8, clips: [] }) })));
  HTMLMediaElement.prototype.play = playMock as unknown as HTMLMediaElement["play"];
  HTMLMediaElement.prototype.pause = vi.fn() as unknown as HTMLMediaElement["pause"];
});
const renderPlayer = () =>
  render(
    <LanguageProvider>
      <MobileClipPlayer genreId="chicago-house" />
    </LanguageProvider>,
  );
describe("the phone clip player", () => {
  it("⭐ starts by itself when the module's transport is the clip", async () => {
    const { container } = render(
      <LanguageProvider>
        <MobileClipPlayer genreId="chicago-house" autoPlay />
      </LanguageProvider>,
    );
    await waitFor(() => expect(container.querySelector("[data-testid='mobile-clip-player'] audio")).toBeTruthy(), { timeout: 6000 });
    await waitFor(() => expect(playMock).toHaveBeenCalled(), { timeout: 6000 });
  });
  it("⭐ points its audio element at the genre's rendered clip", async () => {
    const { container } = renderPlayer();
    await waitFor(() => expect(container.querySelector("[data-testid='mobile-clip-play']")).toBeTruthy(), { timeout: 6000 });
    const audio = container.querySelector("[data-testid='mobile-clip-player'] audio");
    expect(audio?.getAttribute("src")).toBe(CLIP);
  });
  it("⭐ and its own play button is what starts that element", async () => {
    const { container } = renderPlayer();
    await waitFor(() => expect(container.querySelector("[data-testid='mobile-clip-play']")).toBeTruthy(), { timeout: 6000 });
    (container.querySelector("[data-testid='mobile-clip-play']") as HTMLElement).click();
    await waitFor(() => expect(playMock).toHaveBeenCalled(), { timeout: 6000 });
  });
});
