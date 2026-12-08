import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { GenreCover, genreCoverForSkin } from "../components/GenreCover";
import { SKIN_CHANGED_EVENT, SKIN_STORAGE_KEY } from "../features/settings/skinPrefs";
describe("a genre's cover follows the active skin", () => {
  beforeEach(() => {
    localStorage.clear();
  });
  it("asks for the thumbnail first, because a tile is 56 px", () => {
    expect(genreCoverForSkin("deep-house", "comic")).toBe("/covers/_thumbs/comic/deep-house.jpg");
    expect(genreCoverForSkin("deep-house", "pixel")).toBe("/covers/_thumbs/pixel/deep-house.jpg");
    expect(genreCoverForSkin("deep-house", "comic", false)).toBe("/covers/comic/deep-house.jpg");
  });
  it("asks for the skin's own image first when the full image is wanted", () => {
    expect(genreCoverForSkin("deep-house", "comic", false)).toBe("/covers/comic/deep-house.jpg");
    expect(genreCoverForSkin("deep-house", "pixel", false)).toBe("/covers/pixel/deep-house.jpg");
    expect(genreCoverForSkin("deep-house", undefined, false)).toBe("/covers/deep-house.jpg");
  });
  it("renders the active skin's image", () => {
    localStorage.setItem(SKIN_STORAGE_KEY, "soviet");
    render(<GenreCover genreId="deep-house" testId="cover" />);
    expect(screen.getByTestId("cover").getAttribute("src")).toBe("/covers/_thumbs/soviet/deep-house.jpg");
  });
  it("falls back to the shared image when the skin has none, then to nothing", async () => {
    localStorage.setItem(SKIN_STORAGE_KEY, "minimal");
    render(<GenreCover genreId="deep-house" testId="cover" />);
    const image = screen.getByTestId("cover");
    expect(image.getAttribute("src")).toBe("/covers/_thumbs/minimal/deep-house.jpg");
    const seen: string[] = [];
    for (let step = 0; step < 4; step += 1) {
      const current = screen.queryByTestId("cover");
      if (!current) break;
      seen.push(current.getAttribute("src") ?? "");
      fireEvent.error(current);
      await waitFor(() => {
        const next = screen.queryByTestId("cover");
        expect(next === null || (next.getAttribute("src") ?? "") !== seen[seen.length - 1]).toBe(true);
      });
    }
    expect(seen[0]).toBe("/covers/_thumbs/minimal/deep-house.jpg");
    expect(seen).toContain("/covers/_thumbs/deep-house.jpg");
    expect(screen.queryByTestId("cover")).toBeNull();
  });
  it("tries the new skin's image after a skin change, rather than remembering the old failure", async () => {
    localStorage.setItem(SKIN_STORAGE_KEY, "comic");
    render(<GenreCover genreId="deep-house" testId="cover" />);
    fireEvent.error(screen.getByTestId("cover"));
    await waitFor(() =>
      expect(screen.getByTestId("cover").getAttribute("src")).toBe("/covers/_thumbs/deep-house.jpg")
    );
    localStorage.setItem(SKIN_STORAGE_KEY, "pixel");
    window.dispatchEvent(new Event(SKIN_CHANGED_EVENT));
    await waitFor(() =>
      expect(screen.getByTestId("cover").getAttribute("src")).toBe("/covers/_thumbs/pixel/deep-house.jpg")
    );
  });
});
