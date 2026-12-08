import type { NoteConvention } from "../data/pitchTruth";
import type { AutomationLane } from "../data/automation";
import type { SequencerTrack } from "./genre";
export type TrackKindV2 = "drumkit" | "synth" | "sampler" | "fx" | "folder";
export interface TrackV2 {
  id: string;
  kind: TrackKindV2;
  name: string;
  color?: string;
  collapsed?: boolean;
  muted?: boolean;
  soloed?: boolean;
  armed?: boolean;
  gainDb?: number;
  automation?: AutomationLane[];
  pan?: number;
  sendA?: number;
  sendB?: number;
  insert?: import("../data/trackInsert").TrackInsertPatch;
  parentId?: string;
  gs1Patch?: string;
  gs1PatchOverrides?: NonNullable<SequencerTrack["gs1PatchOverrides"]>;
  fromTrackId?: string;
  fromLaneId?: string;
  instrument?: string;
  sample?: { assetId: string };
  takes?: Take[];
  selectedTakeId?: string;
  takeRegions?: TakeRegion[];
  region?: TrackRegion;
}
export interface TrackRegion { startBar: number; endBar: number; }
export interface Take { id: string; recordedAt: number; source: "audio" | "midi"; label?: string; }
export interface TakeRegion { startBar: number; endBar: number; takeId: string; }
export interface NoteEvent { pitch: number; startBeats: number; lengthBeats: number; velocity: number; syllable?: string; }
export interface ArrangementV2 {
  songId: string;
  name?: string;
  noteConvention?: NoteConvention;
  tracks: TrackV2[];
  notesByTrack?: Record<string, NoteEvent[]>;
  bars?: number;
  bpm?: number;
  tempoTrack?: { atBar: number; bpm: number; curve?: "jump" | "linear" }[];
  timeSignature?: string;
  sourceSlots: string[];
}
