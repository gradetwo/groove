import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent, act, createEvent } from "@testing-library/react";
import { ShortcutsModal } from "../components/ShortcutsModal";
import { useAppShortcuts } from "../hooks/useAppShortcuts";
import { LanguageProvider } from "../i18n/LanguageContext";
function TestShortcutsComponent({ onNavigateTab }: { onNavigateTab: (tab: any) => void }) {
  const { shortcutsOpen, setShortcutsOpen } = useAppShortcuts({ onNavigateTab, isZh: true });
  return React.createElement(
    "div",
    null,
    React.createElement("button", { onClick: () => setShortcutsOpen(true) }, "Open Shortcuts"),
    React.createElement(ShortcutsModal, {
      isOpen: shortcutsOpen,
      onClose: () => setShortcutsOpen(false),
    })
  );
}
describe("Keyboard Shortcuts & Modal (P2-20)", () => {
  it("renders shortcuts modal when opened and lists key navigation guides", () => {
    const handleNavigate = vi.fn();
    render(React.createElement(LanguageProvider, null, React.createElement(TestShortcutsComponent, { onNavigateTab: handleNavigate })));
    expect(screen.queryByText("键盘快捷键指南")).toBeNull();
    fireEvent.click(screen.getByText("Open Shortcuts"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByText("键盘快捷键指南") || screen.queryByText("Keyboard Shortcuts Guide")).toBeTruthy();
    expect(screen.queryByText("跳转至 工作台") || screen.queryByText("Go to Studio")).toBeTruthy();
  });
  it("handles ? key to toggle shortcuts modal", () => {
    const handleNavigate = vi.fn();
    render(React.createElement(LanguageProvider, null, React.createElement(TestShortcutsComponent, { onNavigateTab: handleNavigate })));
    fireEvent.keyDown(window, { key: "?" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(window, { key: "?" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("does not advertise the sequencer's keys outside the studio (U: scoped shortcut help)", () => {
    render(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(ShortcutsModal, { isOpen: true, onClose: () => {} })
      )
    );
    expect(screen.queryByText("跳转至 工作台") || screen.queryByText("Go to Studio")).toBeTruthy();
    expect(screen.queryByText(/撤销步进修改|Undo pattern change/)).toBeNull();
    expect(screen.queryByText(/重做步进修改|Redo pattern change/)).toBeNull();
    expect(screen.getByTestId("shortcut-studio-scope-note")).toBeTruthy();
  });
  it("shows the sequencer's keys where that listener is mounted, undo and redo included", () => {
    render(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(ShortcutsModal, { isOpen: true, onClose: () => {}, scope: "studio" })
      )
    );
    expect(screen.queryByText(/撤销步进修改|Undo pattern change/)).toBeTruthy();
    expect(screen.queryByText(/重做步进修改|Redo pattern change/)).toBeTruthy();
    expect(screen.queryByTestId("shortcut-studio-scope-note")).toBeNull();
  });
  it("⭐ shows the arrangement's undo/redo where that listener is mounted, and nowhere else", () => {
    const { unmount } = render(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(ShortcutsModal, { isOpen: true, onClose: () => {}, scope: "arrangement" })
      )
    );
    expect(screen.queryByText(/撤销编排修改|Undo arrangement edit/)).toBeTruthy();
    expect(screen.queryByText(/^重做编排修改$|^Redo arrangement edit$/)).toBeTruthy();
    expect(screen.queryByText(/同义键|\(alias\)/)).toBeTruthy();
    expect(screen.queryByTestId("shortcut-arrangement-scope-note")).toBeNull();
    expect(screen.queryByText(/撤销步进修改|Undo pattern change/)).toBeNull();
    expect(screen.getByTestId("shortcut-studio-scope-note")).toBeTruthy();
    unmount();
    render(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(ShortcutsModal, { isOpen: true, onClose: () => {} })
      )
    );
    expect(screen.queryByText(/撤销编排修改|Undo arrangement edit/)).toBeNull();
    expect(screen.getByTestId("shortcut-arrangement-scope-note")).toBeTruthy();
  });
  it("handles g followed by s/c/g/t/v/m/q for fast navigation", () => {
    const handleNavigate = vi.fn();
    render(React.createElement(LanguageProvider, null, React.createElement(TestShortcutsComponent, { onNavigateTab: handleNavigate })));
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "s" });
    expect(handleNavigate).toHaveBeenCalledWith("studio");
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "g" });
    expect(handleNavigate).toHaveBeenCalledWith("galaxy");
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "c" });
    expect(handleNavigate).toHaveBeenCalledWith("chords");
  });
  it("ignores global shortcuts while a modal dialog is open (U-09)", () => {
    const handleNavigate = vi.fn();
    render(
      React.createElement(
        LanguageProvider,
        null,
        React.createElement(
          "div",
          null,
          React.createElement(TestShortcutsComponent, { onNavigateTab: handleNavigate }),
          React.createElement("div", { role: "dialog", "aria-modal": "true", "aria-label": "Some other dialog" })
        )
      )
    );
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "s" });
    expect(handleNavigate).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "?" });
    expect(screen.queryByText("键盘快捷键指南")).toBeNull();
  });
  it("ignores shortcuts when the event was already handled (U-09)", () => {
    const handleNavigate = vi.fn();
    render(React.createElement(LanguageProvider, null, React.createElement(TestShortcutsComponent, { onNavigateTab: handleNavigate })));
    const handled = createEvent.keyDown(window, { key: "?" });
    handled.preventDefault();
    fireEvent(window, handled);
    expect(screen.queryByText("键盘快捷键指南")).toBeNull();
    expect(handleNavigate).not.toHaveBeenCalled();
  });
});
