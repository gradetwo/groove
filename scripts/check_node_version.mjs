#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const engines = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")).engines ?? {};
let jsdom;
try {
  jsdom = require("jsdom");
} catch (err) {
  console.error(`❌ jsdom is not installed (${err.message.split("\n")[0]}) — run \`npm ci\`.`);
  process.exit(1);
}
try {
  const dom = new jsdom.JSDOM("<!doctype html><p>ok</p>");
  dom.window.document.querySelector("p");
  dom.window.close();
} catch (err) {
  console.error(`❌ The DOM test environment cannot start on Node ${process.version}:`);
  console.error(`   ${err.message.split("\n")[0]}`);
  console.error(`   package.json requires node ${engines.node ?? "(unspecified)"} — see .nvmrc.`);
  console.error("   On Node 20 this is `webidl.util.markAsUncloneable is not a function` from");
  console.error("   jsdom's nested undici: the export it needs was added in Node 22.");
  process.exit(1);
}
console.log(`✅ Node ${process.version} can run the jsdom test environment.`);
