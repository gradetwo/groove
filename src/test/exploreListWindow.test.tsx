import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { ExploreListView, EXPLORE_FIRST_CHUNK } from "../views/ExploreListView";
import { ALL_GENRES } from "../data/genres";
import { LanguageProvider } from "../i18n/LanguageContext";
const renderList = (props: Partial<React.ComponentProps<typeof ExploreListView>> = {}) =>
  render(
    <LanguageProvider>
      <ExploreListView onSelectGenre={() => {}} onOpenStudio={() => {}} {...props} />
    </LanguageProvider>
  );
const cards = (container: HTMLElement): number => container.querySelectorAll('[role="listitem"]').length;
const coverIds = (container: HTMLElement): string[] =>
  [...container.querySelectorAll('[data-testid^="explore-cover-"]')].map((el) => el.getAttribute("data-testid") ?? "");
describe("the Explore list's DOM budget", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  it("⭐ renders one chunk of cards initially, not all 159", () => {
    expect(ALL_GENRES.length).toBe(159);
    const { container } = renderList();
    const initial = cards(container);
    expect(initial, `first paint rendered ${initial} cards`).toBeLessThanOrEqual(EXPLORE_FIRST_CHUNK);
    expect(initial).toBe(EXPLORE_FIRST_CHUNK);
    const nodes = container.querySelectorAll("*").length;
    expect(nodes, `first paint rendered ${nodes} DOM nodes`).toBeLessThan(2_500);
  });
  it("⭐ keeps the group headers describing the full 159", () => {
    renderList();
    const byCategory = new Map<string, number>();
    for (const genre of ALL_GENRES) byCategory.set(genre.category, (byCategory.get(genre.category) ?? 0) + 1);
    let counted = 0;
    for (const [category, count] of byCategory) {
      const badge = screen.getByTestId(`explore-group-count-${category}`);
      expect(badge.textContent, `${category} header`).toBe(String(count));
      counted += Number(badge.textContent);
    }
    expect(counted).toBe(ALL_GENRES.length);
    expect(cards(document.body)).toBe(EXPLORE_FIRST_CHUNK);
  });
  it("⭐ keyboard navigation reaches a card past the window and it then renders", () => {
    const { container } = renderList();
    const initialIds = coverIds(container);
    expect(initialIds.length).toBe(EXPLORE_FIRST_CHUNK);
    const region = container.firstElementChild as HTMLElement;
    for (let i = 0; i < EXPLORE_FIRST_CHUNK; i += 1) {
      fireEvent.keyDown(region, { key: "ArrowDown" });
    }
    const added = coverIds(container).filter((id) => !initialIds.includes(id));
    expect(added.length, "the focused card did not join the window").toBe(1);
    expect(cards(container)).toBe(EXPLORE_FIRST_CHUNK + 1);
    const focused = container.querySelector('[role="listitem"].ring-2');
    expect(focused, "no card carries the focus ring").toBeTruthy();
    expect(focused!.querySelector('[data-testid^="explore-cover-"]')!.getAttribute("data-testid")).toBe(added[0]);
  });
  it("⭐ a filter change restarts the window instead of holding a stale card count", () => {
    const { container } = renderList();
    act(() => {
      vi.advanceTimersByTime(32);
    });
    act(() => {
      vi.advanceTimersByTime(32);
    });
    expect(cards(container)).toBe(EXPLORE_FIRST_CHUNK * 4);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "e" } });
    expect(cards(container)).toBe(EXPLORE_FIRST_CHUNK);
  });
  it("⭐ the idle passes finish the list, so nothing is left out", () => {
    const { container } = renderList();
    expect(cards(container)).toBe(EXPLORE_FIRST_CHUNK);
    for (const expected of [EXPLORE_FIRST_CHUNK * 2, EXPLORE_FIRST_CHUNK * 4, ALL_GENRES.length]) {
      act(() => {
        vi.advanceTimersByTime(32);
      });
      expect(cards(container)).toBe(expected);
    }
    expect(new Set(coverIds(container)).size).toBe(ALL_GENRES.length);
  });
});
