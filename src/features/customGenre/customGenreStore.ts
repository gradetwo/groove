import type { CustomGenre } from "../../types/customGenre";
export interface CustomGenreStore {
  list(): Promise<CustomGenre[]>;
  get(id: string): Promise<CustomGenre | null>;
  save(genre: CustomGenre): Promise<void>;
  remove(id: string): Promise<void>;
  duplicate(id: string): Promise<CustomGenre | null>;
}
export function withStoreTimestamp(genre: CustomGenre): CustomGenre {
  return { ...genre, updatedAt: Date.now() };
}
export function copyOfCustomGenre(original: CustomGenre): CustomGenre {
  const now = Date.now();
  const copyId = `custom-${original.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-copy-${now.toString().slice(-4)}`;
  return {
    ...JSON.parse(JSON.stringify(original)),
    id: copyId,
    name: `${original.name} (Copy)`,
    createdAt: now,
    updatedAt: now,
  };
}
export class InMemoryCustomGenreStore implements CustomGenreStore {
  private readonly genres = new Map<string, CustomGenre>();
  async list(): Promise<CustomGenre[]> {
    return [...this.genres.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  }
  async get(id: string): Promise<CustomGenre | null> {
    return this.genres.get(id) ?? null;
  }
  async save(genre: CustomGenre): Promise<void> {
    const stored = withStoreTimestamp(genre);
    this.genres.set(stored.id, stored);
  }
  async remove(id: string): Promise<void> {
    this.genres.delete(id);
  }
  async duplicate(id: string): Promise<CustomGenre | null> {
    const original = await this.get(id);
    if (!original) return null;
    const copy = copyOfCustomGenre(original);
    await this.save(copy);
    return copy;
  }
  clear(): void {
    this.genres.clear();
  }
}
