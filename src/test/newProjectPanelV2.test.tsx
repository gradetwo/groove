import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NewProjectPanelV2 } from "../components/arrangement/NewProjectPanelV2";
import { TEMPLATES } from "../data/arrangementEdits";
import { GENRES_MAP } from "../data/genres";
import { LanguageProvider } from "../i18n/LanguageContext";
describe("the new-project panel", () => {
  it("shows every template plus blank, and reports the highlighted one", () => {
    const onCreate = vi.fn();
    render(<NewProjectPanelV2 onCreate={onCreate} />);
    for (const template of TEMPLATES) expect(screen.getByTestId(`template-${template.id}`)).toBeDefined();
    expect(screen.getByTestId("template-blank")).toBeDefined();
    fireEvent.click(screen.getByTestId("template-samplers"));
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(onCreate).toHaveBeenCalledWith("samplers", expect.anything(), expect.any(String), undefined);
  });
  it("carries the chosen kind into a blank project, and offers it only there", () => {
    const onCreate = vi.fn();
    render(<NewProjectPanelV2 onCreate={onCreate} />);
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    expect(screen.getByLabelText("First track kind")).toBeDefined();
    fireEvent.change(screen.getByLabelText("First track kind"), { target: { value: "sampler" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(onCreate).toHaveBeenCalledWith(undefined, "sampler", expect.any(String), undefined);
  });
  it("hides the blank-only choice when a template is selected, because templates bring their own tracks", () => {
    render(<NewProjectPanelV2 onCreate={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    fireEvent.click(screen.getByTestId("template-drums-bass"));
    expect(screen.queryByLabelText("First track kind")).toBeNull();
  });
  it("offers Synth as the blank track's kind, and no longer offers the misleading word", () => {
    render(<NewProjectPanelV2 onCreate={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Details" }));
    const select = screen.getByLabelText("First track kind") as HTMLSelectElement;
    const labels = [...select.options].map((option) => option.textContent);
    const values = [...select.options].map((option) => option.value);
    expect(labels).toContain("合成器");
    expect(labels).not.toContain("乐器");
    expect(values).toContain("synth");
    expect(values).not.toContain("instrument");
  });
  it("⭐ filters the genre list, and says how many of the library are showing", () => {
    render(<NewProjectPanelV2 onCreate={vi.fn()} />);
    expect(screen.getByTestId("genre-filter-count").textContent).toContain(String(Object.keys(GENRES_MAP).length));
    fireEvent.change(screen.getByTestId("genre-filter"), { target: { value: "chicago" } });
    expect(screen.getByTestId("genre-chicago-house")).toBeDefined();
    expect(screen.queryByTestId("genre-deep-house")).toBeNull();
    expect(screen.getByTestId("genre-filter-count").textContent?.startsWith(`${Object.keys(GENRES_MAP).length} /`)).toBe(false);
    fireEvent.change(screen.getByTestId("genre-filter"), { target: { value: "dnb" } });
    expect(screen.queryByTestId("genre-chicago-house")).toBeNull();
    expect(screen.getByTestId("genre-filter-count").textContent).not.toContain("0 /");
  });
  it("⭐ offers a genre, so a project can start from the music rather than only from a template", () => {
    const onCreate = vi.fn();
    render(<NewProjectPanelV2 onCreate={onCreate} />);
    const [first, second] = Object.values(GENRES_MAP);
    for (const genre of [first, second]) {
      expect(screen.getByTestId(`genre-${genre.id}`)).toBeDefined();
    }
    fireEvent.click(screen.getByTestId(`genre-${first.id}`));
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(onCreate.mock.calls.at(-1)?.[3]).toBe(first.id);
  });
  it("reads its sentence from the dictionary, in whichever language is on", () => {
    window.localStorage.setItem("groove_language", "zh");
    render(
      <LanguageProvider>
        <NewProjectPanelV2 onCreate={vi.fn()} />
      </LanguageProvider>
    );
    const card = screen.getByTestId("template-samplers");
    expect(card.textContent).toContain("两条采样器轨道");
    expect(card.textContent).not.toContain("Two sampler tracks");
    window.localStorage.removeItem("groove_language");
  });
});
const renderNamed = (onCreate: (templateId: string | undefined, blankKind: string, name: string) => void) => {
  localStorage.setItem("groove_language", "en");
  return render(
    <LanguageProvider>
      <NewProjectPanelV2 onCreate={onCreate as never} />
    </LanguageProvider>
  );
};
describe("the project name", () => {
  it("⭐ is on the chooser, not folded into Details, because it is not a detail", () => {
    renderNamed(vi.fn());
    expect(screen.getByLabelText("Project name")).toBeDefined();
    expect(screen.getByPlaceholderText("Enter project name...")).toBeDefined();
  });
  it("⭐ starts filled in, so Create is never a press that does nothing", () => {
    const onCreate = vi.fn();
    renderNamed(onCreate);
    const field = screen.getByLabelText("Project name") as HTMLInputElement;
    expect(field.value.trim().length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(onCreate).toHaveBeenCalledWith(undefined, expect.anything(), field.value, undefined);
  });
  it("⭐ follows the card, and a name the person typed is never put back", () => {
    const onCreate = vi.fn();
    renderNamed(onCreate);
    const field = screen.getByLabelText("Project name") as HTMLInputElement;
    const blankDefault = field.value;
    fireEvent.click(screen.getByTestId("template-samplers"));
    const samplersDefault = field.value;
    expect(samplersDefault).not.toBe(blankDefault);
    fireEvent.change(field, { target: { value: "My Tune" } });
    fireEvent.click(screen.getByTestId("template-drums-bass"));
    expect(field.value).toBe("My Tune");
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(onCreate).toHaveBeenCalledWith("drums-bass", expect.anything(), "My Tune", undefined);
  });
  it("falls back to the dictionary's default rather than creating an unnamed project from an emptied field", () => {
    localStorage.setItem("groove_language", "zh");
    const onCreate = vi.fn();
    render(
      <LanguageProvider>
        <NewProjectPanelV2 onCreate={onCreate} />
      </LanguageProvider>
    );
    fireEvent.change(screen.getByLabelText("工程名"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(onCreate).toHaveBeenCalledWith(undefined, expect.anything(), "未命名工程", undefined);
  });
});
