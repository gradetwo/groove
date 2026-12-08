import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { Modal } from "../ui/Modal";
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});
function openModal(props: Partial<React.ComponentProps<typeof Modal>> = {}) {
  const onClose = props.onClose ?? vi.fn();
  const utils = render(
    <Modal isOpen onClose={onClose} title={props.title ?? "Dialog"} {...props}>{props.children ?? null}</Modal>
  );
  act(() => {
    vi.advanceTimersByTime(60);
  });
  return { ...utils, onClose: onClose as ReturnType<typeof vi.fn> };
}
describe("Modal · two dialogs open at once", () => {
  it("lets only the topmost dialog handle Escape", () => {
    const lowerClose = vi.fn();
    const upperClose = vi.fn();
    render(
      <>
        <Modal isOpen onClose={lowerClose} title="Lower">
          <p>lower</p>
        </Modal>
        <Modal isOpen onClose={upperClose} title="Upper">
          <p>upper</p>
        </Modal>
      </>
    );
    act(() => {
      vi.advanceTimersByTime(60);
    });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(upperClose).toHaveBeenCalledTimes(1);
    expect(lowerClose).not.toHaveBeenCalled();
  });
  it("names each dialog with its own title id", () => {
    render(
      <>
        <Modal isOpen onClose={vi.fn()} title="Lower">
          <p>lower</p>
        </Modal>
        <Modal isOpen onClose={vi.fn()} title="Upper">
          <p>upper</p>
        </Modal>
      </>
    );
    const dialogs = screen.getAllByRole("dialog");
    expect(dialogs).toHaveLength(2);
    const labelledBy = dialogs.map((d) => d.getAttribute("aria-labelledby"));
    expect(labelledBy[0]).toBeTruthy();
    expect(labelledBy[1]).toBeTruthy();
    expect(labelledBy[0]).not.toBe(labelledBy[1]);
    dialogs.forEach((dialog) => {
      const id = dialog.getAttribute("aria-labelledby")!;
      const heading = document.getElementById(id);
      expect(heading).toBeTruthy();
      expect(dialog.contains(heading)).toBe(true);
    });
    expect(dialogs[0].getAttribute("aria-modal")).toBe("false");
    expect(dialogs[1].getAttribute("aria-modal")).toBe("true");
  });
});
describe("Modal · focus", () => {
  it("does not steal focus back when the host re-renders", () => {
    const view = render(
      <Modal isOpen onClose={() => {}} title="Dialog" showCloseButton={false}>
        <button type="button">first</button>
        <button type="button">second</button>
      </Modal>
    );
    act(() => {
      vi.advanceTimersByTime(60);
    });
    const [first, second] = screen.getAllByRole("button");
    expect(document.activeElement).toBe(first);
    second.focus();
    expect(document.activeElement).toBe(second);
    view.rerender(
      <Modal isOpen onClose={() => {}} title="Dialog" showCloseButton={false}>
        <button type="button">first</button>
        <button type="button">second</button>
      </Modal>
    );
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(document.activeElement).toBe(second);
  });
  it("restores focus to the element that was focused before it opened", () => {
    const trigger = document.createElement("button");
    trigger.textContent = "open";
    document.body.appendChild(trigger);
    trigger.focus();
    expect(document.activeElement).toBe(trigger);
    const { unmount } = render(
      <Modal isOpen onClose={vi.fn()} title="Dialog">
        <button type="button">inside</button>
      </Modal>
    );
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(document.activeElement).not.toBe(trigger);
    unmount();
    expect(document.activeElement).toBe(trigger);
  });
});
describe("Modal · single dialog keeps working", () => {
  it("closes on Escape and on a backdrop click", () => {
    const onClose = vi.fn();
    openModal({ onClose, title: "Solo" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    const dialog = screen.getByRole("dialog");
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
