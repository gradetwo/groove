import { describe, expect, it } from "vitest";
import { createMemoryRecordingStore } from "../audio/recordingStore";
const bytes = (text: string) => new TextEncoder().encode(text).buffer;
describe("the recording store", () => {
  it("returns the same bytes it was given, under a reference the take can hold", async () => {
    const store = createMemoryRecordingStore();
    const reference = await store.put(bytes("a take"));
    expect(reference).toMatch(/^take-\d+$/);
    const back = await store.get(reference);
    expect(new TextDecoder().decode(back!)).toBe("a take");
  });
  it("keeps two identical recordings apart, because two takes are two takes", async () => {
    const store = createMemoryRecordingStore();
    const first = await store.put(bytes("same"));
    const second = await store.put(bytes("same"));
    expect(first).not.toBe(second);
    expect(await store.list()).toHaveLength(2);
  });
  it("answers undefined for a reference whose bytes are gone, rather than throwing", async () => {
    const store = createMemoryRecordingStore();
    const reference = await store.put(bytes("gone soon"));
    await store.remove(reference);
    await expect(store.get(reference)).resolves.toBeUndefined();
    expect(await store.list()).toEqual([]);
  });
  it("treats removing something absent as done, because the goal is the absence", async () => {
    const store = createMemoryRecordingStore();
    await expect(store.remove("never-existed")).resolves.toBeUndefined();
  });
});
