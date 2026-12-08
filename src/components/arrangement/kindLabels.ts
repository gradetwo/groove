import type { TrackKindV2 } from "../../types/arrangementV2";
export const KIND_LABEL_KEY: Record<TrackKindV2, string> = { synth: "kind_synth", sampler: "kind_sampler", drumkit: "kind_drumkit", fx: "kind_fx", folder: "kind_folder" };
export const TRACK_KIND_ORDER: readonly TrackKindV2[] = ["synth", "sampler", "drumkit", "fx", "folder"];
