import type { ClipSlot } from "./song";
import { SequencerPattern } from "./genre";
import type { SongSection } from "./song";
import { EffectsRackState, DrumKitType } from "../audio/AudioEngine";
import type { MasterSettings } from "../data/masterSettings";
export interface ProjectSnapshotSummary { trackCount: number; activeSteps: number; scale?: string; notesCount?: number; }
export interface GrooveProject {
  id: string;
  name: string;
  genreId: string;
  genreName: string;
  bpm: number;
  swing: number;
  timeSignature: string;
  resolution: "1/8" | "1/16" | "1/32";
  stepCount: number;
  patterns: { A: SequencerPattern; B: SequencerPattern; };
  extraClips?: Partial<Record<ClipSlot, SequencerPattern>>;
  activeSlot: ClipSlot;
  songMode: boolean;
  songChain: (ClipSlot)[];
  sections?: SongSection[];
  loopRange: [number, number] | null;
  effectsRack: EffectsRackState;
  masterSettings?: MasterSettings;
  drumKit: DrumKitType;
  isMetronome: boolean;
  isCountIn: boolean;
  tags: string[];
  isFavorite: boolean;
  color?: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  snapshotSummary?: ProjectSnapshotSummary;
}
export interface GrooveProjectArrangement { clips: Record<string, SequencerPattern>; sections: unknown[]; activeSlot?: string; }
export interface GrooveProjectPackage {
  format: "groove-project";
  version: 1 | 2;
  exportedAt: number;
  appVersion: string;
  project: GrooveProject;
  arrangement?: GrooveProjectArrangement;
}
export type ProjectSortField = "updatedAt" | "name" | "bpm" | "genreName";
export type ProjectSortOrder = "asc" | "desc";
export function patternForSlot(
  project: Pick<GrooveProject, "patterns" | "extraClips">,
  slot: ClipSlot
): SequencerPattern | undefined {
  if (slot === "A" || slot === "B") return project.patterns[slot];
  return project.extraClips?.[slot];
}
