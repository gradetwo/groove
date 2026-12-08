export interface CatchUpInput {
  currentStep: number;
  nextStepTime: number;
  now: number;
  stepDur: number;
  stepsCount: number;
  loopRange?: [number, number] | null;
}
export interface CatchUpResult { currentStep: number; nextStepTime: number; droppedSteps: number; }
export function computeCatchUp(input: CatchUpInput): CatchUpResult {
  const { now, stepDur, stepsCount, loopRange } = input;
  let { currentStep, nextStepTime } = input;
  if (!Number.isFinite(stepDur) || stepDur <= 0) {
    return { currentStep, nextStepTime: now, droppedSteps: 0 };
  }
  if (nextStepTime >= now - stepDur) {
    return { currentStep, nextStepTime, droppedSteps: 0 };
  }
  const droppedSteps = Math.max(1, Math.floor((now - nextStepTime) / stepDur));
  if (loopRange) {
    const [lStart, lEnd] = loopRange;
    const loopLen = Math.max(1, lEnd - lStart);
    currentStep = lStart + ((currentStep - lStart + droppedSteps) % loopLen);
  } else {
    const span = stepsCount > 0 ? stepsCount : 16;
    currentStep = (currentStep + droppedSteps) % span;
  }
  nextStepTime += droppedSteps * stepDur;
  if (nextStepTime < now) nextStepTime = now;
  return { currentStep, nextStepTime, droppedSteps };
}
export interface VisualLeadInput { outputLatencySec: number; limiterLatencySec: number; compensationMs: number; stepDur: number; }
export const MAX_VISUAL_LEAD_STEP_FRACTION = 0.5;
export function visualLeadSeconds(input: VisualLeadInput): number {
  const { outputLatencySec, limiterLatencySec, compensationMs, stepDur } = input;
  const real = (v: number) => (Number.isNaN(v) ? 0 : v);
  const sum = real(outputLatencySec) + real(limiterLatencySec) + real(compensationMs) / 1000;
  if (!(sum > 0)) return 0;
  const cap = Number.isFinite(stepDur) && stepDur > 0 ? stepDur * MAX_VISUAL_LEAD_STEP_FRACTION : sum;
  return -Math.min(sum, cap);
}
