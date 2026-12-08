import { GrooveProject, GrooveProjectArrangement, GrooveProjectPackage, ProjectSnapshotSummary, ProjectSortField, ProjectSortOrder } from "../../types/project";
import { Genre, SequencerPattern } from "../../types/genre";
import { DEFAULT_FX_STATE } from "../../audio/EffectsRack";
import { DrumKitType } from "../../audio/AudioEngine";
import { APP_VERSION } from "../../version";
import { clonePattern } from "./useSequencerStore";
import { patternFromGenre } from "../../data/genreMix";
import type { ClipSlot } from "../../types/song";
import type { ArrangementV2, NoteEvent, Take, TakeRegion, TrackKindV2, TrackV2 } from "../../types/arrangementV2";
import { requireTrackKind } from "../../data/arrangementEdits";
export const GROOVE_DB_NAME = "groove_projects_db";
const GROOVE_DB_VERSION = 1;
export const GROOVE_DB_PRESET_STORE_VERSION = 3;
export const GROOVE_STORE_NAME = "projects";
export const GROOVE_ARRANGEMENT_STORE_NAME = "arrangements_v2";
export const GROOVE_PRESET_STORE_NAME = "user_presets_v1";
export const ACTIVE_PROJECT_STORAGE_KEY = "groove_active_project_id";
export const ACTIVE_ARRANGEMENT_STORAGE_KEY = "groove_active_arrangement_v2";
export const LEGACY_STORAGE_KEY = "groove_project_v1";
export const LEGACY_MIGRATED_FLAG = "groove_legacy_migrated_v1";
type GrooveEditorKind = "studio" | "arrangement-v2";
export interface ArrangementProjectRecord {
  id: string;
  name: string;
  editor: "arrangement-v2";
  arrangement: ArrangementV2;
  createdAt: number;
  updatedAt: number;
}
export interface ArrangementProjectPointer { id: string; name: string; }
const memoryStore = new Map<string, GrooveProject>();
export interface ProjectsStorageStatus { mode: "indexeddb" | "memory"; lastError: string | null; }
const storageStatus: ProjectsStorageStatus = { mode: "indexeddb", lastError: null };
export function getProjectsStorageStatus(): ProjectsStorageStatus {
  return { ...storageStatus };
}
function markDegraded(err: unknown): void {
  storageStatus.mode = "memory";
  storageStatus.lastError = err instanceof Error ? err.message : String(err);
}
function isIndexedDbUnavailable(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /IndexedDB is not supported|indexedDB is unavailable|not supported in this environment/i.test(message);
}
export function runStoreTx<T>(
  db: IDBDatabase,
  storeName: string,
  mode: IDBTransactionMode,
  operation: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let tx: IDBTransaction;
    try {
      tx = db.transaction(storeName, mode);
    } catch (err) {
      reject(err);
      return;
    }
    let result: T;
    let requestFailed = false;
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error || new Error("IndexedDB transaction failed"));
    tx.onabort = () => reject(tx.error || new Error("IndexedDB transaction aborted"));
    try {
      const req = operation(tx.objectStore(storeName));
      req.onsuccess = () => {
        result = req.result as T;
      };
      req.onerror = () => {
        requestFailed = true;
        reject(req.error || new Error("IndexedDB request failed"));
      };
    } catch (err) {
      requestFailed = true;
      try {
        tx.abort();
      } catch {
        /* already aborting */
      }
      if (!requestFailed) reject(err);
      else reject(err);
    }
  });
}
function runTx<T>(db: IDBDatabase, mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return runStoreTx(db, GROOVE_STORE_NAME, mode, operation);
}
export function generateProjectId(): string {
  const timestamp = Date.now().toString(36);
  const randomStr = Math.random().toString(36).substring(2, 8);
  return `proj_${timestamp}_${randomStr}`;
}
export function calculateSnapshotSummary(patterns: { A: SequencerPattern; B: SequencerPattern }, activeSlot: ClipSlot): ProjectSnapshotSummary {
  const activePattern =
    (activeSlot === "A" || activeSlot === "B" ? patterns[activeSlot] : undefined) || patterns.A;
  const tracks = activePattern?.tracks || [];
  let activeSteps = 0;
  for (const track of tracks) {
    if (track.steps) {
      for (const step of track.steps) {
        if (step > 0) activeSteps++;
      }
    }
  }
  return { trackCount: tracks.length, activeSteps, scale: activePattern?.scale || undefined };
}
let cachedDbFactory: IDBFactory | null = null;
let cachedDbOpening: Promise<IDBDatabase> | null = null;
let cachedDbOpen: IDBDatabase | null = null;
function currentIndexedDb(): IDBFactory | null {
  if (typeof window !== "undefined") return window.indexedDB ?? null;
  return typeof indexedDB !== "undefined" ? indexedDB : null;
}
function dbIsUsable(db: IDBDatabase): boolean {
  try {
    void db.objectStoreNames.length;
    return true;
  } catch {
    return false;
  }
}
function forgetCachedDb(): void {
  cachedDbFactory = null;
  cachedDbOpening = null;
  cachedDbOpen = null;
}
function peekProjectsDb(): IDBDatabase | null {
  const idb = currentIndexedDb();
  if (idb === null || cachedDbFactory !== idb) return null;
  return cachedDbOpen !== null && dbIsUsable(cachedDbOpen) ? cachedDbOpen : null;
}
export function openProjectsDb(): Promise<IDBDatabase> {
  const idb = currentIndexedDb();
  if (idb === null) {
    return Promise.reject(new Error("IndexedDB is not supported in this environment"));
  }
  if (cachedDbFactory === idb) {
    if (cachedDbOpen !== null && dbIsUsable(cachedDbOpen)) return Promise.resolve(cachedDbOpen);
    if (cachedDbOpening !== null) return cachedDbOpening;
  } else {
    forgetCachedDb();
  }
  cachedDbFactory = idb;
  const opening = openProjectsDbOnce(idb);
  cachedDbOpening = opening;
  opening.then(
    (db) => {
      if (cachedDbOpening === opening) cachedDbOpen = db;
    },
    () => {
      if (cachedDbOpening === opening) forgetCachedDb();
    }
  );
  return opening;
}
function openProjectsDbOnce(idb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = (version: number) => {
      const request = idb.open(GROOVE_DB_NAME, version);
      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(GROOVE_STORE_NAME)) {
          const store = db.createObjectStore(GROOVE_STORE_NAME, { keyPath: "id" });
          store.createIndex("updatedAt", "updatedAt", { unique: false });
          store.createIndex("genreId", "genreId", { unique: false });
          store.createIndex("isFavorite", "isFavorite", { unique: false });
          store.createIndex("name", "name", { unique: false });
        }
        if (!db.objectStoreNames.contains(GROOVE_ARRANGEMENT_STORE_NAME)) {
          const arrangements = db.createObjectStore(GROOVE_ARRANGEMENT_STORE_NAME, { keyPath: "id" });
          arrangements.createIndex("updatedAt", "updatedAt", { unique: false });
          arrangements.createIndex("name", "name", { unique: false });
        }
        if (!db.objectStoreNames.contains(GROOVE_PRESET_STORE_NAME)) {
          const presets = db.createObjectStore(GROOVE_PRESET_STORE_NAME, { keyPath: "id" });
          presets.createIndex("savedAt", "savedAt", { unique: false });
        }
      };
      request.onblocked = () => {
        reject(new Error("IndexedDB upgrade blocked by another open tab"));
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          storageStatus.lastError = "Database closed to allow an upgrade in another tab";
          if (cachedDbOpen === db) forgetCachedDb();
        };
        db.onclose = () => {
          if (cachedDbOpen === db) forgetCachedDb();
        };
        resolve(db);
      };
      request.onerror = () => {
        reject(request.error || new Error("Failed to open IndexedDB"));
      };
    };
    try {
      const databases = idb.databases?.bind(idb);
      if (!databases) {
        open(GROOVE_DB_PRESET_STORE_VERSION);
        return;
      }
      void databases()
        .then((entries) => {
          const existing = entries.find((entry) => entry.name === GROOVE_DB_NAME)?.version ?? 0;
          open(Math.max(GROOVE_DB_PRESET_STORE_VERSION, existing));
        })
        .catch(() => {
          open(GROOVE_DB_PRESET_STORE_VERSION);
        });
    } catch (err) {
      reject(err);
    }
  });
}
export async function getAllProjects(
  sortField: ProjectSortField = "updatedAt",
  sortOrder: ProjectSortOrder = "desc"
): Promise<GrooveProject[]> {
  try {
    const db = await openProjectsDb();
    const projects = await new Promise<GrooveProject[]>((resolve, reject) => {
      const tx = db.transaction(GROOVE_STORE_NAME, "readonly");
      const store = tx.objectStore(GROOVE_STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    return sortProjects(projects, sortField, sortOrder);
  } catch (err) {
    if (!isIndexedDbUnavailable(err)) {
      markDegraded(err);
      throw err instanceof Error ? err : new Error(String(err));
    }
    markDegraded(err);
    const projects = Array.from(memoryStore.values());
    return sortProjects(projects, sortField, sortOrder);
  }
}
function sortProjects(
  projects: GrooveProject[],
  sortField: ProjectSortField,
  sortOrder: ProjectSortOrder
): GrooveProject[] {
  return [...projects].sort((a, b) => {
    let comparison = 0;
    if (sortField === "updatedAt") {
      comparison = (a.updatedAt || 0) - (b.updatedAt || 0);
    } else if (sortField === "bpm") {
      comparison = (a.bpm || 0) - (b.bpm || 0);
    } else if (sortField === "name") {
      comparison = (a.name || "").localeCompare(b.name || "");
    } else if (sortField === "genreName") {
      comparison = (a.genreName || "").localeCompare(b.genreName || "");
    }
    return sortOrder === "desc" ? -comparison : comparison;
  });
}
export async function getProject(id: string): Promise<GrooveProject | null> {
  try {
    const db = await openProjectsDb();
    const found = await runTx<GrooveProject | undefined>(db, "readonly", (store) => store.get(id));
    return found || null;
  } catch (err) {
    if (!isIndexedDbUnavailable(err)) {
      markDegraded(err);
      throw err instanceof Error ? err : new Error(String(err));
    }
    markDegraded(err);
    return memoryStore.get(id) || null;
  }
}
export async function saveProject(project: GrooveProject): Promise<GrooveProject> {
  const prepared: GrooveProject = { ...project, updatedAt: Date.now(), snapshotSummary: calculateSnapshotSummary(project.patterns, project.activeSlot) };
  try {
    const db = await openProjectsDb();
    await runTx(db, "readwrite", (store) => store.put(prepared));
    memoryStore.set(prepared.id, prepared);
    return prepared;
  } catch (err) {
    if (!isIndexedDbUnavailable(err)) {
      markDegraded(err);
      throw err instanceof Error ? err : new Error(String(err));
    }
    markDegraded(err);
    memoryStore.set(prepared.id, prepared);
    return prepared;
  }
}
export async function deleteProject(id: string): Promise<void> {
  try {
    const db = await openProjectsDb();
    await runTx(db, "readwrite", (store) => store.delete(id));
  } catch (err) {
    if (!isIndexedDbUnavailable(err)) {
      markDegraded(err);
      throw err instanceof Error ? err : new Error(String(err));
    }
    markDegraded(err);
  }
  memoryStore.delete(id);
  if (getActiveProjectId() === id) {
    setActiveProjectId(null);
  }
}
export async function duplicateProject(id: string, customName?: string): Promise<GrooveProject> {
  const source = await getProject(id);
  if (!source) {
    throw new Error(`Project ${id} not found`);
  }
  const now = Date.now();
  const duplicated: GrooveProject = {
    ...source,
    id: generateProjectId(),
    name: customName || `${source.name} (Copy)`,
    createdAt: now,
    updatedAt: now,
    isFavorite: false,
    patterns: { A: clonePattern(source.patterns.A), B: clonePattern(source.patterns.B) },
    effectsRack: { ...source.effectsRack },
  };
  return await saveProject(duplicated);
}
export async function toggleProjectFavorite(id: string): Promise<GrooveProject> {
  const proj = await getProject(id);
  if (!proj) {
    throw new Error(`Project ${id} not found`);
  }
  proj.isFavorite = !proj.isFavorite;
  return await saveProject(proj);
}
export async function renameProject(id: string, newName: string): Promise<GrooveProject> {
  const proj = await getProject(id);
  if (!proj) {
    throw new Error(`Project ${id} not found`);
  }
  proj.name = newName.trim() || proj.name;
  return await saveProject(proj);
}
export async function updateProjectTags(id: string, tags: string[]): Promise<GrooveProject> {
  const proj = await getProject(id);
  if (!proj) {
    throw new Error(`Project ${id} not found`);
  }
  proj.tags = Array.from(new Set(tags.map((t) => t.trim()).filter(Boolean)));
  return await saveProject(proj);
}
export async function getProjectCount(): Promise<number> {
  try {
    const db = await openProjectsDb();
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(GROOVE_STORE_NAME, "readonly");
      const store = tx.objectStore(GROOVE_STORE_NAME);
      const req = store.count();
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return memoryStore.size;
  }
}
export function getActiveProjectId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(ACTIVE_PROJECT_STORAGE_KEY);
  } catch {
    return null;
  }
}
export function setActiveProjectId(id: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (id) {
      window.localStorage.setItem(ACTIVE_PROJECT_STORAGE_KEY, id);
    } else {
      window.localStorage.removeItem(ACTIVE_PROJECT_STORAGE_KEY);
    }
  } catch {
    // ignore localStorage errors
  }
}
export function createBlankProject(
  genre: Genre,
  name?: string,
  drumKit: DrumKitType = "808"
): GrooveProject {
  const patternA = patternFromGenre(genre);
  const patternB = patternFromGenre(genre);
  const now = Date.now();
  const stepCount = patternA.tracks[0]?.steps?.length || 16;
  const project: GrooveProject = {
    id: generateProjectId(),
    name: name || `${genre.name} Groove`,
    genreId: genre.id,
    genreName: genre.name,
    bpm: genre.default_bpm || 120,
    swing: patternA.swing || 0,
    timeSignature: genre.time_signature || "4/4",
    resolution: "1/16",
    stepCount,
    patterns: { A: patternA, B: patternB },
    activeSlot: "A",
    songMode: false,
    songChain: ["A", "B"],
    loopRange: null,
    effectsRack: { ...DEFAULT_FX_STATE },
    drumKit,
    isMetronome: false,
    isCountIn: false,
    tags: [genre.name, "Draft"],
    isFavorite: false,
    createdAt: now,
    updatedAt: now,
  };
  project.snapshotSummary = calculateSnapshotSummary(project.patterns, project.activeSlot);
  return project;
}
export function validateGroovePackage(data: unknown): GrooveProjectPackage {
  if (!data || typeof data !== "object") {
    throw new Error("Invalid .groove package: payload must be a JSON object");
  }
  const pkg = data as Record<string, any>;
  if (pkg.format === "groove-arrangement") {
    throw new Error(
      'this is an arrangement package (format "groove-arrangement"), not a project package — open it with the arrangement view\'s Import, which reads it through validateArrangementPackage'
    );
  }
  if (pkg.format !== "groove-project") {
    throw new Error("Invalid .groove package: format identifier missing or incorrect");
  }
  if (typeof pkg.version !== "number") {
    throw new Error("Invalid .groove package: missing version");
  }
  const p = pkg.project;
  if (!p || typeof p !== "object") {
    throw new Error("Invalid .groove package: missing project data");
  }
  if (!p.genreId || !p.patterns || !p.patterns.A) {
    throw new Error("Invalid .groove package: required patterns or genreId missing");
  }
  if (pkg.arrangement !== undefined) {
    const arrangement = pkg.arrangement as Record<string, unknown>;
    if (!arrangement || typeof arrangement !== "object") {
      throw new Error("Invalid .groove package: arrangement must be an object");
    }
    if (!arrangement.clips || typeof arrangement.clips !== "object") {
      throw new Error("Invalid .groove package: arrangement is missing its clips");
    }
    if (!Array.isArray(arrangement.sections)) {
      throw new Error("Invalid .groove package: arrangement is missing its sections");
    }
    if (Object.keys(arrangement.clips as Record<string, unknown>).length === 0) {
      throw new Error("Invalid .groove package: arrangement carries no clips");
    }
  }
  return pkg as GrooveProjectPackage;
}
export function exportProjectPackage(
  project: GrooveProject,
  appVersion: string = APP_VERSION,
  arrangement?: GrooveProjectArrangement
): GrooveProjectPackage {
  return {
    format: "groove-project",
    version: arrangement ? 2 : 1,
    exportedAt: Date.now(),
    appVersion,
    ...(arrangement ? { arrangement } : {}),
    project: { ...project, patterns: { A: clonePattern(project.patterns.A), B: clonePattern(project.patterns.B) }, effectsRack: { ...project.effectsRack } },
  };
}
export function exportProjectToGrooveFile(project: GrooveProject, appVersion: string = APP_VERSION): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const pkg = exportProjectPackage(project, appVersion);
  const json = JSON.stringify(pkg, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const safeTitle = project.name .trim() .toLowerCase() .replace(/[^a-z0-9_\-\u4e00-\u9fa5]/gi, "_") .replace(/_+/g, "_") .substring(0, 40) || "project";
  const a = document.createElement("a");
  a.href = url;
  a.download = `${safeTitle}.groove`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export async function importGrooveFile(file: File): Promise<GrooveProject> {
  const text = await file.text();
  const parsed = JSON.parse(text);
  const pkg = validateGroovePackage(parsed);
  const imported = pkg.project;
  const now = Date.now();
  const project: GrooveProject = {
    ...imported,
    id: generateProjectId(),
    name: imported.name ? `${imported.name} (Imported)` : file.name.replace(/\.groove$/i, ""),
    createdAt: imported.createdAt || now,
    updatedAt: now,
    tags: Array.isArray(imported.tags) ? imported.tags : ["Imported"],
    isFavorite: false,
    effectsRack: imported.effectsRack || { ...DEFAULT_FX_STATE },
    drumKit: imported.drumKit || "808",
  };
  project.snapshotSummary = calculateSnapshotSummary(project.patterns, project.activeSlot || "A");
  return await saveProject(project);
}
export async function migrateLegacyLocalStorage(): Promise<GrooveProject | null> {
  if (typeof window === "undefined") return null;
  try {
    const isMigrated = window.localStorage.getItem(LEGACY_MIGRATED_FLAG);
    if (isMigrated) return null;
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(LEGACY_MIGRATED_FLAG, "true");
      return null;
    }
    const legacy = JSON.parse(raw);
    if (!legacy || !legacy.patterns || !legacy.patterns.A) {
      window.localStorage.setItem(LEGACY_MIGRATED_FLAG, "true");
      return null;
    }
    const now = Date.now();
    const migratedProject: GrooveProject = {
      id: generateProjectId(),
      name: "Default Project (Restored)",
      genreId: legacy.genreId || "chicago-house",
      genreName: legacy.genreId ? legacy.genreId.replace(/-/g, " ").toUpperCase() : "Custom",
      bpm: legacy.bpm || 120,
      swing: legacy.swing || 0,
      timeSignature: legacy.timeSignature || "4/4",
      resolution: legacy.resolution || "1/16",
      stepCount: legacy.stepCount || 16,
      patterns: { A: clonePattern(legacy.patterns.A), B: clonePattern(legacy.patterns.B || legacy.patterns.A) },
      activeSlot: legacy.activeSlot || "A",
      songMode: Boolean(legacy.songMode),
      songChain: legacy.songChain || ["A", "B"],
      loopRange: legacy.loopRange || null,
      effectsRack: { ...DEFAULT_FX_STATE },
      drumKit: "808",
      isMetronome: Boolean(legacy.isMetronome),
      isCountIn: Boolean(legacy.isCountIn),
      tags: ["Restored"],
      isFavorite: false,
      createdAt: legacy.updatedAt || now,
      updatedAt: now,
    };
    migratedProject.snapshotSummary = calculateSnapshotSummary(migratedProject.patterns, migratedProject.activeSlot);
    await saveProject(migratedProject);
    window.localStorage.setItem(LEGACY_MIGRATED_FLAG, "true");
    setActiveProjectId(migratedProject.id);
    return migratedProject;
  } catch (err) {
    console.warn("[projectDb] Failed to migrate legacy project:", err);
    return null;
  }
}
const arrangementMemoryStore = new Map<string, ArrangementProjectRecord>();
let lastArrangementId: string | null = null;
let arrangementWriteChain: Promise<void> = Promise.resolve();
export const ARRANGEMENT_SAVE_MAX_BYTES = 8 * 1024 * 1024;
function missingField(what: string): never {
  throw new Error(`An arrangement project could not be read: ${what}`);
}
function requirePersistedObject(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) missingField(`${what} is missing or is not an object`);
  return value as Record<string, unknown>;
}
function requirePersistedString(value: unknown, what: string): string {
  if (typeof value !== "string" || value.length === 0) missingField(`${what} is missing or is not a string`);
  return value;
}
function requirePersistedNumber(value: unknown, what: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) missingField(`${what} is missing or is not a number`);
  return value;
}
function optionalPersistedNumber(value: unknown, what: string): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) missingField(`${what} is not a number`);
  return value;
}
function optionalPersistedString(value: unknown, what: string): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") missingField(`${what} is not a string`);
  return value;
}
function optionalPersistedBoolean(value: unknown, what: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") missingField(`${what} is not a boolean`);
  return value;
}
function readPersistedTrackKind(value: unknown, trackName: string): TrackKindV2 {
  if (typeof value !== "string") missingField(`the track "${trackName}" has no kind`);
  return requireTrackKind(value, trackName);
}
function readPersistedNote(value: unknown, what: string): NoteEvent {
  const note = requirePersistedObject(value, what);
  const read: NoteEvent = {
    pitch: requirePersistedNumber(note.pitch, `${what}'s pitch`),
    startBeats: requirePersistedNumber(note.startBeats, `${what}'s start`),
    lengthBeats: requirePersistedNumber(note.lengthBeats, `${what}'s length`),
    velocity: requirePersistedNumber(note.velocity, `${what}'s velocity`),
  };
  const syllable = optionalPersistedString(note.syllable, `${what}'s syllable`);
  return syllable === undefined ? read : { ...read, syllable };
}
function readPersistedTake(value: unknown, what: string): Take {
  const take = requirePersistedObject(value, what);
  const source = take.source;
  if (source !== "audio" && source !== "midi") missingField(`${what}'s source is neither audio nor midi`);
  const read: Take = {
    id: requirePersistedString(take.id, `${what}'s id`),
    recordedAt: requirePersistedNumber(take.recordedAt, `${what}'s recordedAt`),
    source,
  };
  const label = optionalPersistedString(take.label, `${what}'s label`);
  return label === undefined ? read : { ...read, label };
}
function readPersistedTakeRegion(value: unknown, what: string): TakeRegion {
  const region = requirePersistedObject(value, what);
  return {
    startBar: requirePersistedNumber(region.startBar, `${what}'s start bar`),
    endBar: requirePersistedNumber(region.endBar, `${what}'s end bar`),
    takeId: requirePersistedString(region.takeId, `${what}'s take id`),
  };
}
function requirePersistedArray(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) missingField(`${what} is missing or is not a list`);
  return value;
}
function readPersistedTrack(value: unknown, index: number): TrackV2 {
  const track = requirePersistedObject(value, `track ${index}`);
  const name = requirePersistedString(track.name, `track ${index}'s name`);
  const kind = readPersistedTrackKind(track.kind, name);
  const read: TrackV2 = {
    id: requirePersistedString(track.id, `track ${index}'s id`),
    kind,
    name,
  };
  const color = optionalPersistedString(track.color, `track "${name}"'s colour`);
  if (color !== undefined) read.color = color;
  const collapsed = optionalPersistedBoolean(track.collapsed, `track "${name}"'s collapsed flag`);
  if (collapsed !== undefined) read.collapsed = collapsed;
  const muted = optionalPersistedBoolean(track.muted, `track "${name}"'s mute flag`);
  if (muted !== undefined) read.muted = muted;
  const soloed = optionalPersistedBoolean(track.soloed, `track "${name}"'s solo flag`);
  if (soloed !== undefined) read.soloed = soloed;
  const armed = optionalPersistedBoolean(track.armed, `track "${name}"'s arm flag`);
  if (armed !== undefined) read.armed = armed;
  const gainDb = optionalPersistedNumber(track.gainDb, `track "${name}"'s gain`);
  if (gainDb !== undefined) read.gainDb = gainDb;
  const pan = optionalPersistedNumber(track.pan, `track "${name}"'s pan`);
  if (pan !== undefined) read.pan = pan;
  const parentId = optionalPersistedString(track.parentId, `track "${name}"'s parent`);
  if (parentId !== undefined) read.parentId = parentId;
  const fromTrackId = optionalPersistedString(track.fromTrackId, `track "${name}"'s source track`);
  if (fromTrackId !== undefined) read.fromTrackId = fromTrackId;
  const fromLaneId = optionalPersistedString(track.fromLaneId, `track "${name}"'s source lane`);
  if (fromLaneId !== undefined) read.fromLaneId = fromLaneId;
  const instrument = optionalPersistedString(track.instrument, `track "${name}"'s instrument`);
  if (instrument !== undefined) read.instrument = instrument;
  if (track.sample !== undefined) {
    const sample = requirePersistedObject(track.sample, `track "${name}"'s sample`);
    read.sample = { assetId: requirePersistedString(sample.assetId, `track "${name}"'s sample asset`) };
  }
  if (track.takes !== undefined) {
    read.takes = requirePersistedArray(track.takes, `track "${name}"'s takes`).map((take, at) => readPersistedTake(take, `take ${at} of track "${name}"`));
  }
  const selectedTakeId = optionalPersistedString(track.selectedTakeId, `track "${name}"'s selected take`);
  if (selectedTakeId !== undefined) read.selectedTakeId = selectedTakeId;
  if (track.takeRegions !== undefined) {
    read.takeRegions = requirePersistedArray(track.takeRegions, `track "${name}"'s take regions`).map((region, at) =>
      readPersistedTakeRegion(region, `take region ${at} of track "${name}"`)
    );
  }
  if (track.region !== undefined) {
    const region = requirePersistedObject(track.region, `track "${name}"'s region`);
    read.region = {
      startBar: requirePersistedNumber(region.startBar, `track "${name}"'s region start`),
      endBar: requirePersistedNumber(region.endBar, `track "${name}"'s region end`),
    };
  }
  return read;
}
export function validateArrangementV2(value: unknown): ArrangementV2 {
  const source = requirePersistedObject(value, "the arrangement");
  const tracks = requirePersistedArray(source.tracks, "the track list").map((track, index) => readPersistedTrack(track, index));
  const notesByTrack: Record<string, NoteEvent[]> = {};
  const notesSource = requirePersistedObject(source.notesByTrack, "the notes");
  for (const [trackId, notes] of Object.entries(notesSource)) {
    notesByTrack[trackId] = requirePersistedArray(notes, `the notes of track "${trackId}"`).map((note, at) => readPersistedNote(note, `note ${at} of track "${trackId}"`));
  }
  const read: ArrangementV2 = {
    songId: requirePersistedString(source.songId, "the song id"),
    tracks,
    notesByTrack,
    sourceSlots: requirePersistedArray(source.sourceSlots, "the source slots").map((slot, at) => requirePersistedString(slot, `source slot ${at}`)),
  };
  const bars = optionalPersistedNumber(source.bars, "the bar count");
  if (bars !== undefined) read.bars = bars;
  const bpm = optionalPersistedNumber(source.bpm, "the tempo");
  if (bpm !== undefined) read.bpm = bpm;
  const timeSignature = optionalPersistedString(source.timeSignature, "the time signature");
  if (timeSignature !== undefined) read.timeSignature = timeSignature;
  if (source.tempoTrack !== undefined) {
    read.tempoTrack = requirePersistedArray(source.tempoTrack, "the tempo track").map((point, at) => {
      const readPoint = requirePersistedObject(point, `tempo point ${at}`);
      const curve = readPoint.curve;
      if (curve !== undefined && curve !== "jump" && curve !== "linear") missingField(`tempo point ${at}'s curve is neither jump nor linear`);
      return {
        atBar: requirePersistedNumber(readPoint.atBar, `tempo point ${at}'s bar`),
        bpm: requirePersistedNumber(readPoint.bpm, `tempo point ${at}'s tempo`),
        ...(curve === undefined ? {} : { curve }),
      };
    });
  }
  return read;
}
export function validateArrangementProjectRecord(value: unknown): ArrangementProjectRecord {
  const source = requirePersistedObject(value, "the saved project");
  if (source.editor !== "arrangement-v2") missingField(`the saved project's editor is not arrangement-v2 (it says ${JSON.stringify(source.editor)})`);
  const arrangement = validateArrangementV2(source.arrangement);
  const name = typeof source.name === "string" && source.name.trim().length > 0 ? source.name : "Untitled Project";
  return {
    id: requirePersistedString(source.id, "the saved project's id"),
    name,
    editor: "arrangement-v2",
    arrangement,
    createdAt: requirePersistedNumber(source.createdAt, "the saved project's creation time"),
    updatedAt: requirePersistedNumber(source.updatedAt, "the saved project's update time"),
  };
}
export function getSavedArrangementProject(): ArrangementProjectPointer | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_ARRANGEMENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const pointer = parsed as Record<string, unknown>;
    const id = pointer.id;
    const name = pointer.name;
    if (typeof id !== "string" || id.length === 0) return null;
    if (typeof name !== "string" || name.length === 0) return null;
    return { id, name };
  } catch {
    return null;
  }
}
export function setSavedArrangementProject(pointer: ArrangementProjectPointer): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ACTIVE_ARRANGEMENT_STORAGE_KEY, JSON.stringify({ id: pointer.id, name: pointer.name }));
  } catch {
    // A refused pointer write is not a refused save: the arrangement itself is still written below.
  }
}
export function clearSavedArrangementProject(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ACTIVE_ARRANGEMENT_STORAGE_KEY);
  } catch {
    /* ignore localStorage errors */
  }
}
export async function saveArrangementProject(input: { id?: string; name: string; arrangement: ArrangementV2; createdAt?: number; fresh?: boolean; repoint?: boolean; }): Promise<ArrangementProjectRecord> {
  const now = Date.now();
  const existingId = input.id ?? (input.fresh === true ? null : getSavedArrangementProject()?.id ?? null);
  const record: ArrangementProjectRecord = {
    id: existingId ?? generateProjectId(),
    name: input.name.trim() || "Untitled Project",
    editor: "arrangement-v2",
    arrangement: input.arrangement,
    createdAt: input.createdAt ?? now,
    updatedAt: now,
  };
  const serialised = JSON.stringify(record);
  if (serialised.length > ARRANGEMENT_SAVE_MAX_BYTES) {
    throw new Error(
      `This arrangement is ${Math.round(serialised.length / 1024)} kB, past the ${Math.round(ARRANGEMENT_SAVE_MAX_BYTES / 1024)} kB this build will store; it was not saved.`
    );
  }
  lastArrangementId = record.id;
  if (input.repoint !== false) {
    setSavedArrangementProject({ id: record.id, name: record.name });
  }
  setArrangementSaveStatus({ status: "saving", savedAt: arrangementSaveStatus.savedAt });
  const putRecord = (db: IDBDatabase) =>
    runStoreTx(db, GROOVE_ARRANGEMENT_STORE_NAME, "readwrite", (store) => store.put(record));
  const alreadyOpen = peekProjectsDb();
  const write =
    alreadyOpen !== null
      ? putRecord(alreadyOpen)
      :
        arrangementWriteChain.then(() => openProjectsDb().then(putRecord));
  arrangementWriteChain = write.then(
    () => undefined,
    () => undefined
  );
  try {
    await write;
    setArrangementSaveStatus({ status: "saved", savedAt: Date.now() });
  } catch (err) {
    setArrangementSaveStatus({ status: "failed", savedAt: arrangementSaveStatus.savedAt });
    if (!isIndexedDbUnavailable(err)) {
      markDegraded(err);
      throw err instanceof Error ? err : new Error(String(err));
    }
    markDegraded(err);
  }
  arrangementMemoryStore.set(record.id, record);
  return record;
}
export async function getArrangementProject(id: string): Promise<ArrangementProjectRecord | null> {
  try {
    const db = await openProjectsDb();
    const found = await runStoreTx<unknown>(db, GROOVE_ARRANGEMENT_STORE_NAME, "readonly", (store) => store.get(id));
    if (found === undefined) return null;
    return validateArrangementProjectRecord(found);
  } catch (err) {
    if (!isIndexedDbUnavailable(err)) {
      markDegraded(err);
      throw err instanceof Error ? err : new Error(String(err));
    }
    markDegraded(err);
    const mirrored = arrangementMemoryStore.get(id);
    return mirrored === undefined ? null : validateArrangementProjectRecord(mirrored);
  }
}
export async function deleteArrangementProject(id: string): Promise<void> {
  const write = arrangementWriteChain.then(async () => {
    try {
      const db = await openProjectsDb();
      await runStoreTx(db, GROOVE_ARRANGEMENT_STORE_NAME, "readwrite", (store) => store.delete(id));
    } catch (err) {
      if (!isIndexedDbUnavailable(err)) {
        markDegraded(err);
        throw err instanceof Error ? err : new Error(String(err));
      }
      markDegraded(err);
    }
  });
  arrangementWriteChain = write.then(
    () => undefined,
    () => undefined
  );
  await write;
  arrangementMemoryStore.delete(id);
  if (lastArrangementId === id) lastArrangementId = null;
  if (getSavedArrangementProject()?.id === id) clearSavedArrangementProject();
}
export async function getAllArrangementProjects(): Promise<ArrangementProjectRecord[]> {
  const fromStore = async (): Promise<unknown[]> => {
    const db = await openProjectsDb();
    return await new Promise<unknown[]>((resolve, reject) => {
      const tx = db.transaction(GROOVE_ARRANGEMENT_STORE_NAME, "readonly");
      const req = tx.objectStore(GROOVE_ARRANGEMENT_STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as unknown[]) || []);
      req.onerror = () => reject(req.error);
    });
  };
  let records: unknown[];
  try {
    records = await fromStore();
  } catch (err) {
    if (!isIndexedDbUnavailable(err)) {
      markDegraded(err);
      throw err instanceof Error ? err : new Error(String(err));
    }
    markDegraded(err);
    records = Array.from(arrangementMemoryStore.values());
  }
  return records.map(validateArrangementProjectRecord).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
export async function getLastArrangementProject(): Promise<ArrangementProjectRecord | null> {
  const pointer = getSavedArrangementProject();
  if (pointer) {
    const pointed = await getArrangementProject(pointer.id);
    if (pointed) return pointed;
  }
  const all = await getAllArrangementProjects();
  return all[0] ?? null;
}
export function isArrangementProjectId(id: string | null): boolean {
  if (!id) return false;
  if (lastArrangementId === id) return true;
  if (arrangementMemoryStore.has(id)) return true;
  return getSavedArrangementProject()?.id === id;
}
export async function getArrangementProjectCount(): Promise<number> {
  try {
    const db = await openProjectsDb();
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(GROOVE_ARRANGEMENT_STORE_NAME, "readonly");
      const req = tx.objectStore(GROOVE_ARRANGEMENT_STORE_NAME).count();
      req.onsuccess = () => resolve(req.result || 0);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return arrangementMemoryStore.size;
  }
}
export interface ArrangementSaveStatus { status: "idle" | "saving" | "saved" | "failed"; savedAt: number | null; }
let arrangementSaveStatus: ArrangementSaveStatus = { status: "idle", savedAt: null };
const arrangementSaveListeners = new Set<() => void>();
export function setArrangementSaveStatus(next: ArrangementSaveStatus): void {
  arrangementSaveStatus = next;
  for (const listener of arrangementSaveListeners) listener();
}
export function subscribeArrangementSaveStatus(listener: () => void): () => void {
  arrangementSaveListeners.add(listener);
  return () => {
    arrangementSaveListeners.delete(listener);
  };
}
export function getArrangementSaveStatusSnapshot(): ArrangementSaveStatus {
  return arrangementSaveStatus;
}
