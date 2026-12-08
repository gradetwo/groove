import { describe, it, expect, afterEach } from "vitest";
import { invalidateGenreCache, loadGenre, setCustomGenreResolver } from "../data/index/loader";
import type { Genre } from "../types/genre";
import type { SequencerPattern } from "../types/genre";
const customGenre = (id: string): Genre =>
  ({ id, name: "My Custom Genre", category: "electronic", sequencer_pattern: {} as SequencerPattern }) as unknown as Genre;
afterEach(() => {
  setCustomGenreResolver(null);
  invalidateGenreCache();
});
describe("custom-genre resolution", () => {
  it("returns nothing for a custom id when nothing has answered the question", async () => {
    setCustomGenreResolver(null);
    await expect(loadGenre("custom-nonexistent-id")).resolves.toBeNull();
  });
  it("resolves a custom id once the app has installed a resolver", async () => {
    setCustomGenreResolver(async (id) => (id === "custom-abc" ? customGenre(id) : null));
    const genre = await loadGenre("custom-abc");
    expect(genre?.id).toBe("custom-abc");
    expect(genre?.name).toBe("My Custom Genre");
  });
  it("never asks the resolver about a built-in genre, which is what keeps the common path free", async () => {
    let asked: string[] = [];
    setCustomGenreResolver(async (id) => {
      asked.push(id);
      return null;
    });
    const genre = await loadGenre("detroit-techno");
    expect(genre, "a built-in genre must still load").toBeTruthy();
    expect(asked).not.toContain("detroit-techno");
  });
  it("re-resolves an edited custom genre instead of serving the cached copy", async () => {
    let version = "before";
    setCustomGenreResolver(async (id) =>
      id === "custom-edit" ? { ...customGenre(id), name: version } as Genre : null
    );
    expect((await loadGenre("custom-edit"))?.name).toBe("before");
    version = "after";
    expect((await loadGenre("custom-edit"))?.name).toBe("before");
    invalidateGenreCache("custom-edit");
    expect((await loadGenre("custom-edit"))?.name).toBe("after");
  });
  it("survives a resolver that throws, rather than failing every genre load", async () => {
    setCustomGenreResolver(async () => {
      throw new Error("IndexedDB blocked");
    });
    await expect(loadGenre("custom-abc")).resolves.toBeNull();
    await expect(loadGenre("detroit-techno")).resolves.toBeTruthy();
  });
});
