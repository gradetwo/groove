import { Param, DEFAULT_PARAMS, PARAM_SPECS, SPEC_BY_ID } from "../vendor/gs1/src/audio/params";
const nameById = new Map<number, string>();
for (const [key, value] of Object.entries(Param)) {
  if (typeof value === "number") nameById.set(value, key);
}
const ids = Object.keys(DEFAULT_PARAMS) .map(Number)
  .sort((a, b) => a - b);
const withSpec = ids.filter((id) => SPEC_BY_ID[id]);
console.log(`DEFAULT_PARAMS (the share code's vector): ${ids.length}`);
console.log(`PARAM_SPECS (label + range + default):    ${PARAM_SPECS.length}`);
console.log(`defaults with a declared range:           ${withSpec.length}`);
console.log(`defaults with only an enum name + default: ${ids.length - withSpec.length}`);
console.log("");
console.log("| id | `Param` enum | PARAM_SPECS | label | min | max | default |");
console.log("| ---: | --- | :---: | --- | ---: | ---: | ---: |");
for (const id of ids) {
  const spec = SPEC_BY_ID[id];
  const name = nameById.get(id) ?? "?";
  if (spec) console.log(`| ${id} | \`${name}\` | ✅ | ${spec.label} | ${spec.min} | ${spec.max} | ${spec.def} |`);
  else console.log(`| ${id} | \`${name}\` | — | | | | ${DEFAULT_PARAMS[id]} |`);
}
