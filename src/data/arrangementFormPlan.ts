import { ARRANGEMENT_FORMS, type ArrangementFormId } from "./arrangementForm";
import type { ArrangementV2 } from "../types/arrangementV2";
import { rampVelocityInRange } from "./arrangementEdits";
import { beatsPerBar } from "./noteEvents";
export interface FormPart { label: string; fromBar: number; toBar: number; }
export function formBarsV2(form: ArrangementFormId): number {
  return ARRANGEMENT_FORMS[form].steps.reduce((total, step) => total + step.bars, 0);
}
export function formPartsV2(form: ArrangementFormId): FormPart[] {
  let at = 0;
  return ARRANGEMENT_FORMS[form].steps.map((step) => {
    const part = { label: step.label, fromBar: at, toBar: at + step.bars };
    at += step.bars;
    return part;
  });
}
export function applyFormBars(arrangement: ArrangementV2, form: ArrangementFormId): ArrangementV2 {
  return { ...arrangement, bars: formBarsV2(form) };
}
export function applyForm(arrangement: ArrangementV2, form: ArrangementFormId): ArrangementV2 {
  const beatsInBar = beatsPerBar();
  let at = 0;
  let out = applyFormBars(arrangement, form);
  for (const step of ARRANGEMENT_FORMS[form].steps) {
    const ramp = step.velocityRamp;
    if (ramp !== undefined) {
      const fromBeats = at * beatsInBar;
      const toBeats = (at + step.bars) * beatsInBar;
      for (const track of out.tracks) {
        out = rampVelocityInRange(out, track.id, fromBeats, toBeats, ramp[0], ramp[1]);
      }
    }
    at += step.bars;
  }
  return out;
}
