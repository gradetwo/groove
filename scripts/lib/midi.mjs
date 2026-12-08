import { writeFileSync } from "node:fs";
const TICKS_PER_QUARTER = 480;
function variableLength(value) {
  if (value < 0) throw new Error(`a delta time cannot be negative (got ${value})`);
  const bytes = [value & 0x7f];
  let rest = value >> 7;
  while (rest > 0) {
    bytes.unshift((rest & 0x7f) | 0x80);
    rest >>= 7;
  }
  return bytes;
}
export function writeMidi(path, score) {
  const bpm = score.bpm ?? 120;
  const ticksPerSecond = (bpm / 60) * TICKS_PER_QUARTER;
  const events = [];
  const microsecondsPerQuarter = Math.round(60_000_000 / bpm);
  events.push({ tick: 0, bytes: [0xff, 0x51, 0x03, (microsecondsPerQuarter >> 16) & 0xff, (microsecondsPerQuarter >> 8) & 0xff, microsecondsPerQuarter & 0xff], order: 0 });
  for (const control of score.controls ?? []) {
    const tick = Math.round((control.atSeconds ?? 0) * ticksPerSecond);
    const cc = Math.max(0, Math.min(127, Math.round(control.cc)));
    const value = Math.max(0, Math.min(127, Math.round(control.value)));
    events.push({ tick, bytes: [0xb0 | (control.channel ?? 0), cc, value], order: -1 });
  }
  for (const note of score.notes) {
    const channel = note.channel ?? 0;
    const startTick = Math.round(note.startSeconds * ticksPerSecond);
    const endTick = startTick + Math.max(1, Math.round(note.durationSeconds * ticksPerSecond));
    const pitch = Math.max(0, Math.min(127, Math.round(note.note)));
    const velocity = Math.max(1, Math.min(127, Math.round(note.velocity ?? 100)));
    events.push({ tick: startTick, bytes: [0x90 | channel, pitch, velocity], order: 1 });
    events.push({ tick: endTick, bytes: [0x80 | channel, pitch, 64], order: 0 });
  }
  events.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const track = [];
  let previousTick = 0;
  for (const event of events) {
    track.push(...variableLength(event.tick - previousTick), ...event.bytes);
    previousTick = event.tick;
  }
  track.push(0x00, 0xff, 0x2f, 0x00);
  const header = Buffer.alloc(14);
  header.write("MThd", 0, "ascii");
  header.writeUInt32BE(6, 4);
  header.writeUInt16BE(0, 8);
  header.writeUInt16BE(1, 10);
  header.writeUInt16BE(TICKS_PER_QUARTER, 12);
  const trackHeader = Buffer.alloc(8);
  trackHeader.write("MTrk", 0, "ascii");
  trackHeader.writeUInt32BE(track.length, 4);
  writeFileSync(path, Buffer.concat([header, trackHeader, Buffer.from(track)]));
  return { bytes: 14 + 8 + track.length, ticksPerSecond };
}
