import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import React from "react";
import { Header } from "../components/Header";
import { LanguageProvider } from "../i18n/LanguageContext";
const renderHeader = (props: { projectName?: string } = {}) =>
  render(
    <LanguageProvider>
      <Header currentTab={"studio" as never} onSelectTab={vi.fn()} onOpenSearch={vi.fn()} onRandomGenre={vi.fn()} {...props} />
    </LanguageProvider>
  );
describe("the header's project name", () => {
  it("⭐ shows the open project's name, and the whole of it in the tooltip when the bar truncates it", () => {
    const name = "A Very Long Arrangement Name That Cannot Fit In The Bar";
    renderHeader({ projectName: name });
    const shown = screen.getByTestId("header-project-name");
    expect(shown.textContent).toBe(name);
    expect(shown.getAttribute("title")).toBe(name);
  });
  it("⭐ says nothing at all when no project is open, rather than naming one that does not exist", () => {
    renderHeader();
    expect(screen.queryByTestId("header-project-name")).toBeNull();
  });
  it("treats a blank name as no name, because a space in the bar is a claim with nothing behind it", () => {
    renderHeader({ projectName: "   " });
    expect(screen.queryByTestId("header-project-name")).toBeNull();
  });
});
