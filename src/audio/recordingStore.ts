export interface RecordingStore {
  put(bytes: ArrayBuffer): Promise<string>;
  get(reference: string): Promise<ArrayBuffer | undefined>;
  remove(reference: string): Promise<void>;
  list(): Promise<string[]>;
}
export function createMemoryRecordingStore(): RecordingStore {
  const held = new Map<string, ArrayBuffer>();
  let next = 1;
  return {
    async put(bytes) {
      const reference = `take-${next++}`;
      held.set(reference, bytes);
      return reference;
    },
    async get(reference) {
      return held.get(reference);
    },
    async remove(reference) {
      held.delete(reference);
    },
    async list() {
      return [...held.keys()];
    },
  };
}
