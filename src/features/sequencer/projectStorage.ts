import { SequencerPattern, Genre } from "../../types/genre";
import type { SongSection } from "../../types/song";
import type { ClipSlot } from "../../types/song";
export const PROJECT_STORAGE_KEY = "groove_project_v1";
export const STORAGE_VERSION = 1;
export interface PersistedProject {
  version: number;
  updatedAt: number;
  projectId?: string | null;
  genreId: string;
  bpm: number;
  swing: number;
  timeSignature: string;
  resolution: "1/8" | "1/16" | "1/32";
  stepCount: number;
  patterns: { A: SequencerPattern; B: SequencerPattern; };
  activeSlot: ClipSlot;
  songMode: boolean;
  songChain: (ClipSlot)[];
  sections?: SongSection[];
  loopRange: [number, number] | null;
  isMetronome: boolean;
  isCountIn: boolean;
}
let saveTimer: ReturnType<typeof setTimeout> | null = null;
export type SaveStatus = "idle" | "saving" | "saved" | "failed";
export interface SaveStatusSnapshot { status: SaveStatus; savedAt: number | null; }
let saveStatusSnapshot: SaveStatusSnapshot = { status: "idle", savedAt: null };
const saveStatusListeners = new Set<() => void>();
function setSaveStatus(status: SaveStatus): void {
  if (saveStatusSnapshot.status === status) return;
  saveStatusSnapshot = { status, savedAt: status === "saved" ? Date.now() : saveStatusSnapshot.savedAt };
  for (const listener of saveStatusListeners) listener();
}
function subscribeSaveStatus(listener: () => void): () => void {
  saveStatusListeners.add(listener);
  return () => {
    saveStatusListeners.delete(listener);
  };
}
function getSaveStatusSnapshot(): SaveStatusSnapshot {
  return saveStatusSnapshot;
}
function resetSaveStatus(): void {
  saveStatusSnapshot = { status: "idle", savedAt: null };
  for (const listener of saveStatusListeners) listener();
}
let pendingProject: Omit<PersistedProject, "version" | "updatedAt"> | null = null;
let flushRegistered = false;
export function debounceSaveProject(project: Omit<PersistedProject, "version" | "updatedAt">): void {
  if (typeof window === "undefined") return;
  if (saveTimer) clearTimeout(saveTimer);
  pendingProject = project;
  setSaveStatus("saving");
  if (!flushRegistered) {
    flushRegistered = true;
    window.addEventListener("pagehide", flushPendingProject);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") flushPendingProject();
      });
    }
  }
  saveTimer = setTimeout(() => {
    saveProjectImmediate(project);
    saveTimer = null;
    pendingProject = null;
  }, 500);
}
export function flushPendingProject(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (pendingProject) {
    saveProjectImmediate(pendingProject);
    pendingProject = null;
  }
}
import { getActiveProjectId, getProject, saveProject } from "./projectDb";
export * from "./projectDb";
export function saveProjectImmediate(project: Omit<PersistedProject, "version" | "updatedAt">): void {
  if (typeof window === "undefined") return;
  try {
    const activeId = getActiveProjectId();
    const payload: PersistedProject = { ...project, projectId: activeId, version: STORAGE_VERSION, updatedAt: Date.now() };
    window.localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(payload));
    setSaveStatus("saved");
    if (activeId) {
      getProject(activeId).then((existing) => {
        if (existing) {
          saveProject({
            ...existing,
            genreId: project.genreId,
            bpm: project.bpm,
            swing: project.swing,
            timeSignature: project.timeSignature,
            resolution: project.resolution,
            stepCount: project.stepCount,
            patterns: project.patterns,
            activeSlot: project.activeSlot,
            songMode: project.songMode,
            songChain: project.songChain,
            sections: project.sections,
            loopRange: project.loopRange,
            isMetronome: project.isMetronome,
            isCountIn: project.isCountIn,
            updatedAt: payload.updatedAt,
          }).catch(() => {});
        }
      }).catch(() => {});
    }
  } catch (e) {
    console.warn("[projectStorage] Failed to save project:", e);
    setSaveStatus("failed");
  }
}
export function loadSavedProject(): PersistedProject | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PROJECT_STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return null;
    if (data.version === 1) {
      if (!data.patterns || !data.patterns.A) return null;
      const activeId = getActiveProjectId();
      const snapshotId = data.projectId ?? null;
      if (activeId !== snapshotId) {
        return null;
      }
      return data as PersistedProject;
    }
    return null;
  } catch (e) {
    console.warn("[projectStorage] Failed to parse saved project:", e);
    return null;
  }
}
export function clearSavedProject(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PROJECT_STORAGE_KEY);
  } catch (e) {
    console.warn("[projectStorage] Failed to clear project:", e);
  }
}
function hasSavedProject(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.localStorage.getItem(PROJECT_STORAGE_KEY));
}
