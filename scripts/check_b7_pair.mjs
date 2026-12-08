#!/usr/bin/env node
import { readFileSync } from "node:fs";
const FACTOR = 2;
const [, , arrangementPath, controlPath] = process.argv;
if (!arrangementPath || !controlPath) {
  console.error("usage: node scripts/check_b7_pair.mjs <arrangement.json> <control.json>");
  process.exit(2);
}
const ratioOf = (file) => {
  const report = JSON.parse(readFileSync(file, "utf8"));
  const floor = report.alignedFloor ?? report.selfDistanceA;
  if (!report.distanceAB || !floor) return null;
  return {
    ratio: report.distanceAB / floor,
    genre: report.genre,
    distanceAB: report.distanceAB,
    floor,
    timeCourse: report.timeCourseAB && report.timeCourseFloor ? report.timeCourseAB / report.timeCourseFloor : null,
    timeCourseAB: report.timeCourseAB ?? null,
    timeCourseFloor: report.timeCourseFloor ?? null,
  };
};
const arrangement = ratioOf(arrangementPath);
const control = ratioOf(controlPath);
if (!arrangement || !control) {
  console.error(`❌ B7 pair: could not read a ratio from ${!arrangement ? arrangementPath : controlPath}`);
  process.exit(1);
}
const paired = arrangement.ratio / control.ratio;
const ok = paired >= FACTOR;
console.log(
  `${ok ? "✅" : "❌"} B7 paired: arrangement ${arrangement.ratio.toFixed(2)}× vs control ${control.ratio.toFixed(2)}× ` +
    `= ${paired.toFixed(2)}× of the control (gate: ≥ ${FACTOR}×)`
);
if (arrangement.timeCourse !== null && control.timeCourse !== null) {
  const pairedTime = arrangement.timeCourse / control.timeCourse;
  const timeOk = pairedTime >= FACTOR;
  console.log(
    `${timeOk ? "✅" : "❌"} B7 paired (time course): arrangement ${arrangement.timeCourse.toFixed(2)}× vs control ` +
      `${control.timeCourse.toFixed(2)}× = ${pairedTime.toFixed(2)}× of the control (gate: ≥ ${FACTOR}×)`
  );
  if (!timeOk) {
    console.error(
      `   the frame-by-frame reading does not separate the two sections from the control either — so the finding is about the arrangement ` +
        `itself (a musical decision) rather than about the metric (a measurement problem).`
    );
  }
}
if (!ok) {
  console.error(
    `   the arrangement's self-difference is ${paired.toFixed(2)}× the control's; B7's claim ("the section change is audible as a change") ` +
      `is not yet supported at this factor. Lowering the factor would fit the gate to the data, which is the failure mode this project records.`
  );
  process.exitCode = 1;
}
