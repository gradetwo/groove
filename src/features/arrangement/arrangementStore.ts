import { useCallback, useEffect, useRef, useState } from "react";
import type { ArrangementV2 } from "../../types/arrangementV2";
import type { GrooveProject } from "../../types/project";
import { deleteArrangementProject, getAllArrangementProjects, getArrangementProject, getLastArrangementProject, isArrangementProjectId, saveArrangementProject, setSavedArrangementProject } from "../sequencer/projectDb";
import type { ArrangementProjectRecord } from "../sequencer/projectDb";
function isStudioEditor(id: string | null): boolean {
  return !isArrangementProjectId(id);
}
function isStudioProject(project: GrooveProject | null | undefined): project is GrooveProject {
  return project !== null && project !== undefined && typeof project === "object" && project.patterns !== undefined && project.patterns.A !== undefined;
}
export interface ArrangementProjectState { id: string; name: string; arrangement: ArrangementV2; }
export function listArrangementProjects(): Promise<ArrangementProjectRecord[]> {
  return getAllArrangementProjects();
}
export function openArrangementProject(id: string): Promise<ArrangementProjectRecord | null> {
  return getArrangementProject(id);
}
export async function renameArrangementProject(id: string, name: string): Promise<ArrangementProjectRecord> {
  const existing = await getArrangementProject(id);
  if (existing === null) {
    throw new Error(`No arrangement project with id "${id}" is stored`);
  }
  return saveArrangementProject({ id: existing.id, name, arrangement: existing.arrangement, createdAt: existing.createdAt, repoint: false });
}
export function removeArrangementProject(id: string): Promise<void> {
  return deleteArrangementProject(id);
}
export interface UseArrangementV2ProjectResult {
  project: ArrangementProjectState | null;
  loading: boolean;
  create: (name: string, arrangement: ArrangementV2) => void;
  report: (arrangement: ArrangementV2) => void;
  rename: (name: string) => void;
  loadProblem: string | null;
}
export interface UseArrangementV2ProjectOptions { projectId?: string; repoint?: boolean; }
export function useArrangementV2Project(options: UseArrangementV2ProjectOptions = {}): UseArrangementV2ProjectResult {
  const { projectId, repoint = true } = options;
  const [project, setProject] = useState<ArrangementProjectState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadProblem, setLoadProblem] = useState<string | null>(null);
  const projectRef = useRef<ArrangementProjectState | null>(null);
  const writeInFlightRef = useRef(false);
  const queuedWriteRef = useRef<ArrangementProjectState | null>(null);
  projectRef.current = project;
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const stored = projectId === undefined ? await getLastArrangementProject() : await openArrangementProject(projectId);
        if (cancelled) return;
        if (stored !== null) {
          setProject({ id: stored.id, name: stored.name, arrangement: stored.arrangement });
          if (projectId !== undefined && repoint) {
            setSavedArrangementProject({ id: stored.id, name: stored.name });
          }
        }
      } catch (err) {
        if (!cancelled) setLoadProblem(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, repoint]);
  const write = useCallback((target: ArrangementProjectState, fresh = false) => {
    const start = (state: ArrangementProjectState, isFresh: boolean) => {
      writeInFlightRef.current = true;
      void saveArrangementProject({ ...(state.id === "" ? {} : { id: state.id }), ...(isFresh ? { fresh: true } : {}), name: state.name, arrangement: state.arrangement })
        .then((record) => {
          setProject((current) => (current === null || current.id === record.id ? current : { ...current, id: record.id }));
        })
        .catch((err: unknown) => {
          console.warn("[arrangementStore] The arrangement could not be saved:", err);
        })
        .finally(() => {
          writeInFlightRef.current = false;
          const queued = queuedWriteRef.current;
          queuedWriteRef.current = null;
          const latest = projectRef.current;
          if (queued !== null && latest !== null) start(latest, false);
        });
    };
    if (writeInFlightRef.current) {
      queuedWriteRef.current = target;
      return;
    }
    start(target, fresh);
  }, []);
  const writeRef = useRef(write);
  writeRef.current = write;
  useEffect(() => {
    const flush = () => {
      const current = projectRef.current;
      if (current === null) return;
      writeRef.current(current);
    };
    const onHide = () => flush();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
    };
  }, []);
  const create = useCallback(
    (name: string, arrangement: ArrangementV2) => {
      const trimmed = name.trim() || "Untitled Project";
      const created: ArrangementProjectState = { id: "", name: trimmed, arrangement: { ...arrangement, name: trimmed } };
      projectRef.current = created;
      setProject(created);
      write(created, true);
    },
    [write]
  );
  const report = useCallback((arrangement: ArrangementV2) => {
    const current = projectRef.current;
    if (current === null) return;
    if (current.arrangement === arrangement) return;
    const next: ArrangementProjectState = { ...current, arrangement };
    projectRef.current = next;
    setProject(next);
    writeRef.current(next);
  }, []);
  const rename = useCallback(
    (name: string) => {
      const current = projectRef.current;
      if (current === null) return;
      const next: ArrangementProjectState = { ...current, name, arrangement: { ...current.arrangement, name } };
      projectRef.current = next;
      setProject(next);
      write(next);
    },
    [write]
  );
  return { project, loading, create, report, rename, loadProblem };
}
