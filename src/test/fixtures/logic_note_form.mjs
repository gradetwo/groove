const ROOT_MAGIC = [0x23, 0x47, 0xc0, 0xab];
const HEADER = 0x24;
const TICKS_PER_QUARTER = 960;
const NOTE_ORIGIN_TICKS = 38400;
const LINE = 16;
const TERMINATOR = [0xf1, 0x00, 0x00, 0x00, 0xff, 0xff, 0xff, 0x3f];
const DATA_LINE = 0x89;
const SCORE_SYMBOLS = [0xa3, 0xa4, 0xa7, 0xa8];
function u32(value) {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, (value >>> 24) & 0xff];
}
function u16(value) {
  return [value & 0xff, (value >>> 8) & 0xff];
}
function zeroes(count) {
  return new Array(Math.max(0, count)).fill(0);
}
function record(tag, { cluster = 0, payloadSize = 0, writes = [] } = {}) {
  const total = HEADER + payloadSize;
  const bytes = new Array(total).fill(0);
  for (let index = 0; index < 4; index += 1) bytes[index] = tag.charCodeAt(index);
  for (let index = 0; index < 4; index += 1) bytes[8 + index] = u32(cluster)[index];
  for (let index = 0; index < 4; index += 1) bytes[0x1c + index] = u32(payloadSize)[index];
  for (const [offset, values] of writes) {
    for (let index = 0; index < values.length; index += 1) {
      if (offset + index < total) bytes[offset + index] = values[index] & 0xff;
    }
  }
  return bytes;
}
function line(kind) {
  const bytes = zeroes(LINE);
  bytes[7] = kind & 0xff;
  return bytes;
}
export function buildNoteEvent({
  startTicks = 0,
  pitch,
  velocity = 100,
  lengthTicks = 480,
  continuations = 1,
  status = 0x90,
  headFlags = [0x40, 0x00, 0x00],
} = {}) {
  const put = (target, offset, values) => {
    for (let index = 0; index < values.length; index += 1) target[offset + index] = values[index] & 0xff;
  };
  const event = zeroes(LINE);
  event[0] = status & 0xff;
  event[1] = headFlags[0] & 0xff;
  event[2] = headFlags[1] & 0xff;
  event[3] = headFlags[2] & 0xff;
  put(event, 0x04, u32(NOTE_ORIGIN_TICKS + startTicks));
  put(event, 0x0b, [Math.max(0, Math.min(127, Math.round(velocity)))]);
  put(event, 0x0c, [pitch & 0x7f]);
  put(event, 0x0f, [0x01]);
  const out = [...event];
  if (continuations >= 1) {
    const data = line(DATA_LINE);
    data[0] = 0x40;
    put(data, 0x0c, u32(lengthTicks));
    out.push(...data);
  }
  for (let index = 1; index < continuations; index += 1) {
    out.push(...line(SCORE_SYMBOLS[(index - 1) % SCORE_SYMBOLS.length]));
  }
  return out;
}
export function eventSize(continuations) {
  return LINE * (continuations + 1);
}
function regionRecord(cluster, name) {
  const nameBytes = [...Buffer.from(name, "utf8")];
  const writes = [[0x34, u16(nameBytes.length)], [0x36, nameBytes]];
  const payloadSize = 0x36 + nameBytes.length + 8 - HEADER;
  return record("qeSM", { cluster, payloadSize, writes });
}
function noteRecord(cluster, notes) {
  const body = [];
  for (const note of notes) body.push(...buildNoteEvent(note));
  const payload = [...body, ...TERMINATOR, ...zeroes(8)];
  return record("qSvE", { cluster, payloadSize: payload.length, writes: [[HEADER, payload]] });
}
function songRecord(bpm) {
  return record("gnoS", { payloadSize: 0x400, writes: [[0x3a6, u32(Math.round(bpm * 10000))]] });
}
function meterRecord(numerator, denominator) {
  return record("qSvE", { payloadSize: 80, writes: [[HEADER, u32(0x30)], [HEADER + 0x0b, [Math.round(Math.log2(denominator))]], [HEADER + 0x0c, [numerator]], [HEADER + 0x0f, [0x80]]] });
}
export function buildLogicProjectDataLines({ bpm, timeSignature, regions = [] } = {}) {
  const body = [];
  if (bpm !== undefined) body.push(songRecord(bpm));
  if (timeSignature !== undefined) body.push(meterRecord(timeSignature.numerator, timeSignature.denominator));
  let nextCluster = 0x40000;
  for (const region of regions) {
    const cluster = region.cluster ?? nextCluster;
    nextCluster = cluster + 0x40000;
    body.push(regionRecord(cluster, region.name ?? `Region ${cluster.toString(16)}`));
    body.push(noteRecord(cluster, region.notes));
  }
  const flat = [];
  for (const bytes of body) for (const byte of bytes) flat.push(byte);
  const header = [...ROOT_MAGIC, 0xd0, 0x09, 0x03, 0x00, 0x04, 0x00, 0x00, 0x00, 0x01, 0x00, 0x08, 0x00, ...u32(flat.length), ...zeroes(4)];
  return Uint8Array.from([...header, ...flat]);
}
export const NOTE_FORM = { lineSize: LINE, headMarker: [0x90, 0x40, 0x00, 0x00], dataLine: DATA_LINE, scoreSymbols: SCORE_SYMBOLS, tailMarker: 0xf1 };
export { TICKS_PER_QUARTER, NOTE_ORIGIN_TICKS };
