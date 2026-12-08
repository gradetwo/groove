import { describe, expect, it } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import React from "react";
import { ArrangementViewV2 } from "../components/arrangement/ArrangementViewV2";
import { LanguageProvider } from "../i18n/LanguageContext";
const noCapture = () => new Promise<never>(() => undefined);
const headerRowCount = () => screen.queryAllByTestId(/^arrangement-header-row-/).length;
const churnOfFirstTrackAdd = async () => {
  render(
    <LanguageProvider>
      <ArrangementViewV2 songId="s" capture={noCapture} />
    </LanguageProvider>
  );
  fireEvent.click(screen.getByTestId("new-project-create"));
  let added = 0;
  const observer = new MutationObserver((records) => { for (const record of records) added += record.addedNodes.length; });
  observer.observe(document.body, { childList: true, subtree: true });
  fireEvent.click(screen.getByTestId("track-add-synth"));
  await waitFor(() => expect(headerRowCount()).toBe(2), { timeout: 20_000 });
  observer.disconnect();
  return { added, nodes: document.body.querySelectorAll("*").length };
};
const churnOfOneTrackAdd = async () => {
  render(
    <LanguageProvider>
      <ArrangementViewV2 songId="s" capture={noCapture} />
    </LanguageProvider>
  );
  fireEvent.click(screen.getByTestId("new-project-create"));
  fireEvent.click(screen.getByTestId("track-add-synth"));
  fireEvent.click(screen.getByTestId("track-add-synth"));
  fireEvent.click(screen.getByTestId("track-add-synth"));
  await waitFor(() => expect(screen.getByTestId("arrangement-track-picker").textContent).toMatch(/synth/), { timeout: 20_000 });
  let added = 0;
  let removed = 0;
  const observer = new MutationObserver((records) => {
    for (const record of records) {
      added += record.addedNodes.length;
      removed += record.removedNodes.length;
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  fireEvent.click(screen.getByTestId("track-add-synth"));
  await waitFor(() => expect(headerRowCount()).toBe(5), { timeout: 20_000 });
  observer.disconnect();
  return { added, removed };
};
const BODY_BUDGET_MS = 90_000;
describe("adding a track", () => {
  it("⭐ reports the first add as well, because that is the one that mounts the roll's grid", async () => {
    const first = await churnOfFirstTrackAdd();
    expect(first.added, `the first track add put ${first.added} nodes into the page`).toBeLessThan(3_000);
    expect(first.nodes, `${first.nodes} nodes on the page after one track`).toBeLessThan(12_000);
  }, BODY_BUDGET_MS);
  it("⭐ does not rebuild the DOM of the tracks already on screen", async () => {
    const { added, removed } = await churnOfOneTrackAdd();
    expect(added, `adding one track added ${added} nodes`).toBeLessThan(600);
    expect(removed, `adding one track removed ${removed} nodes`).toBeLessThan(600);
  }, BODY_BUDGET_MS);
});
