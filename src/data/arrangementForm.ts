import { DEFAULT_FILL_VELOCITY, MAX_SECTION_BARS, type ClipSlot, type SectionOverrides, type SongFill, type SongSection } from "../types/song";
export interface FillLane { track_id: string; name?: string; }
export type ArrangementFormId = "loop" | "club" | "song";
export interface ArrangementFormStep { slot: ClipSlot; bars: number; label: string; velocityRamp?: [number, number]; riser?: boolean; fill?: boolean; }
export interface ArrangementForm {
  id: ArrangementFormId;
  label: { en: string; zh: string };
  summary: { en: string; zh: string };
  steps: readonly ArrangementFormStep[];
}
export const ARRANGEMENT_FORMS: Record<ArrangementFormId, ArrangementForm> = {
  loop: { id: "loop", label: { en: "loop", zh: "循环" }, summary: { en: "the pattern as one section — what the studio does today", zh: "把当前 pattern 作为单一段落——即现在的工作台行为" }, steps: [{ slot: "A", bars: 4, label: "loop" }] },
  club: { id: "club", label: { en: "club", zh: "俱乐部" }, summary: { en: "intro → build → drop → break → drop → outro", zh: "前奏 → 渐强 → drop → 间奏 → drop → 尾奏" }, steps: [{ slot: "A", bars: 8, label: "intro", velocityRamp: [0.3, 0.7] }, { slot: "A", bars: 8, label: "build", velocityRamp: [0.7, 1], riser: true }, { slot: "A", bars: 8, label: "drop" }, { slot: "B", bars: 4, label: "break", fill: true }, { slot: "A", bars: 8, label: "drop" }, { slot: "B", bars: 4, label: "outro", fill: true }] },
  song: { id: "song", label: { en: "song", zh: "歌曲" }, summary: { en: "intro → verse → chorus → verse → chorus → outro", zh: "前奏 → 主歌 → 副歌 → 主歌 → 副歌 → 尾奏" }, steps: [{ slot: "A", bars: 4, label: "intro", velocityRamp: [0.35, 0.65] }, { slot: "A", bars: 8, label: "verse", velocityRamp: [0.65, 0.95] }, { slot: "B", bars: 8, label: "chorus", riser: true }, { slot: "A", bars: 8, label: "verse" }, { slot: "B", bars: 8, label: "chorus", fill: true }, { slot: "A", bars: 4, label: "outro", fill: true }] },
};
export const ARRANGEMENT_FORM_IDS = Object.keys(ARRANGEMENT_FORMS) as ArrangementFormId[];
export const FILL_STEPS = 4;
const FILL_LANES: readonly string[] = ["snare", "clap", "rim", "tom", "perc", "conga", "shaker", "hat"];
export function fillLanes(tracks: readonly FillLane[]): string[] {
  const found: string[] = [];
  for (const wanted of FILL_LANES) {
    for (const track of tracks) {
      const id = (track.track_id ?? "").toLowerCase();
      const name = (track.name ?? "").toLowerCase();
      if ((id.includes(wanted) || name.includes(wanted)) && !found.includes(track.track_id)) {
        found.push(track.track_id);
      }
    }
  }
  return found;
}
export function fillForTracks(tracks: readonly FillLane[], stepsPerPass: number): SongFill | undefined {
  const lanes = fillLanes(tracks);
  if (!lanes.length) return undefined;
  const pass = Math.floor(stepsPerPass);
  if (!Number.isFinite(pass) || pass <= 0) return undefined;
  const first = Math.max(0, pass - FILL_STEPS);
  const steps: number[] = [];
  for (let step = first; step < pass; step += 1) steps.push(step);
  if (!steps.length) return undefined;
  return { tracks: lanes, steps, velocity: DEFAULT_FILL_VELOCITY };
}
export interface ArrangementRequest { songId: string; form: ArrangementFormId; tracks?: readonly FillLane[]; stepsPerPass?: number; }
export function arrangementSections(request: ArrangementRequest): SongSection[] {
  const form = ARRANGEMENT_FORMS[request.form] ?? ARRANGEMENT_FORMS.loop;
  const fill =
    request.tracks && request.stepsPerPass
      ? fillForTracks(request.tracks, request.stepsPerPass)
      : undefined;
  return form.steps.map((step, index) => {
    const overrides: SectionOverrides = {};
    if (step.velocityRamp) overrides.velocityRamp = step.velocityRamp;
    if (step.riser) overrides.riser = true;
    if (step.fill && fill) overrides.fill = fill;
    return {
      id: `${request.songId}-s${index + 1}`,
      slot: step.slot,
      bars: Math.max(1, Math.min(MAX_SECTION_BARS, Math.floor(step.bars))),
      label: step.label,
      ...(Object.keys(overrides).length ? { overrides } : {}),
    };
  });
}
export function formBars(form: ArrangementFormId): number {
  return (ARRANGEMENT_FORMS[form] ?? ARRANGEMENT_FORMS.loop).steps.reduce((sum, step) => sum + step.bars, 0);
}
