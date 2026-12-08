import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { Header } from "../components/Header";
import { LanguageProvider } from "../i18n/LanguageContext";
function renderHeader(onNewProject?: () => void) {
  return render(
    <LanguageProvider>
      <Header currentTab={"studio" as never} onSelectTab={vi.fn()} onOpenSearch={vi.fn()} onRandomGenre={vi.fn()} {...(onNewProject === undefined ? {} : { onNewProject })} />
    </LanguageProvider>
  );
}
const newProjectLink = (container: HTMLElement): HTMLElement => {
  const link = container.querySelector('a[href="/new"]');
  expect(link, "the New Project link must stay a real link").toBeTruthy();
  return link as HTMLElement;
};
describe("the header's New Project link", () => {
  it("⭐ asks the caller to route on a plain left click, instead of letting the document reload", () => {
    const onNewProject = vi.fn();
    const { container } = renderHeader(onNewProject);
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    newProjectLink(container).dispatchEvent(event);
    expect(onNewProject, "the plain click must be routed").toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented, "and the native navigation must be prevented").toBe(true);
  });
  it("⭐ leaves a modified or middle click to the browser, so a new tab still opens", () => {
    const onNewProject = vi.fn();
    const { container } = renderHeader(onNewProject);
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }]) {
      const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
      newProjectLink(container).dispatchEvent(event);
      expect(event.defaultPrevented, `a click with ${JSON.stringify(init)} must not be intercepted`).toBe(false);
    }
    expect(onNewProject).not.toHaveBeenCalled();
  });
  it("keeps the native link when the caller cannot route, so nothing is lost by not wiring it", () => {
    const { container } = renderHeader();
    const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
    newProjectLink(container).dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(screen.getByRole("link", { name: /./ })).toBeTruthy();
  });
});
