import { openProjectsDb, runStoreTx, GROOVE_PRESET_STORE_NAME } from "../../features/sequencer/projectDb";
import type { UserPreset } from "../../data/userPresets";
export async function loadUserPresets(): Promise<UserPreset[]> {
  const db = await openProjectsDb();
  const rows = await runStoreTx<UserPreset[]>(db, GROOVE_PRESET_STORE_NAME, "readonly", (store) => store.getAll());
  return rows.slice().sort((a, b) => a.savedAt.localeCompare(b.savedAt));
}
export async function writeUserPresets(presets: readonly UserPreset[]): Promise<void> {
  const db = await openProjectsDb();
  await new Promise<void>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(GROOVE_PRESET_STORE_NAME, "readwrite");
    } catch (error) {
      reject(error);
      return;
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("the preset store transaction failed"));
    tx.onabort = () => reject(tx.error ?? new Error("the preset store transaction was aborted"));
    const store = tx.objectStore(GROOVE_PRESET_STORE_NAME);
    store.clear();
    for (const preset of presets) store.put(preset);
  });
}
export async function updateUserPresets(
  apply: (current: readonly UserPreset[]) => { presets: readonly UserPreset[] } | { problem: string }
): Promise<{ presets: UserPreset[]; problem?: string }> {
  const current = await loadUserPresets();
  const result = apply(current);
  if ("problem" in result) return { presets: current, problem: result.problem };
  await writeUserPresets(result.presets);
  return { presets: [...result.presets] };
}
