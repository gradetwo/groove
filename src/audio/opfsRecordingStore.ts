import type { RecordingStore } from "./recordingStore";
export interface DirectoryHandleLike {
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandleLike>;
  removeEntry(name: string): Promise<void>;
  keys(): AsyncIterable<string>;
}
export interface FileHandleLike {
  getFile(): Promise<{ arrayBuffer(): Promise<ArrayBuffer> }>;
  createWritable(): Promise<{ write(data: ArrayBuffer): Promise<void>; close(): Promise<void> }>;
}
const NAME = (reference: string) => `${reference}.take`;
export function createOpfsRecordingStore(root: DirectoryHandleLike): RecordingStore {
  let next = 1;
  return {
    async put(bytes) {
      const reference = `take-${next++}`;
      const handle = await root.getFileHandle(NAME(reference), { create: true });
      const writable = await handle.createWritable();
      await writable.write(bytes);
      await writable.close();
      return reference;
    },
    async get(reference) {
      try {
        const handle = await root.getFileHandle(NAME(reference));
        return await (await handle.getFile()).arrayBuffer();
      } catch {
        return undefined;
      }
    },
    async remove(reference) {
      await root.removeEntry(NAME(reference)).catch(() => undefined);
    },
    async list() {
      const references: string[] = [];
      for await (const name of root.keys()) {
        if (name.endsWith(".take")) references.push(name.slice(0, -".take".length));
      }
      return references;
    },
  };
}
