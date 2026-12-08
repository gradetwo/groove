const [CRC_T0, CRC_T1, CRC_T2, CRC_T3] = (() => {
  const t0 = new Uint32Array(256);
  const t1 = new Uint32Array(256);
  const t2 = new Uint32Array(256);
  const t3 = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t0[i] = c;
  }
  for (let i = 0; i < 256; i++) {
    t1[i] = (t0[i]! >>> 8) ^ t0[t0[i]! & 0xff]!;
    t2[i] = (t1[i]! >>> 8) ^ t0[t1[i]! & 0xff]!;
    t3[i] = (t2[i]! >>> 8) ^ t0[t2[i]! & 0xff]!;
  }
  return [t0, t1, t2, t3] as const;
})();
export function computeCrc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  const len = data.length;
  let i = 0;
  const limit = len - 3;
  while (i < limit) {
    const c = crc ^ (data[i]! | (data[i + 1]! << 8) | (data[i + 2]! << 16) | (data[i + 3]! << 24));
    crc = CRC_T3[c & 0xff]! ^ CRC_T2[(c >>> 8) & 0xff]! ^ CRC_T1[(c >>> 16) & 0xff]! ^ CRC_T0[c >>> 24]!;
    i += 4;
  }
  while (i < len) {
    crc = (crc >>> 8) ^ CRC_T0[(crc ^ data[i++]!) & 0xff]!;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
export interface ZipFileEntry { name: string; data: Uint8Array | ArrayBuffer; date?: Date; }
export function createZipArchive(files: ZipFileEntry[]): Blob {
  const fileRecords: { nameBytes: Uint8Array; data: Uint8Array; crc: number; size: number; offset: number; dosTime: number; dosDate: number; }[] = [];
  const encoder = new TextEncoder();
  let currentOffset = 0;
  const chunks: any[] = [];
  const now = new Date();
  const dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xffff;
  const dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xffff;
  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data);
    const crc = computeCrc32(data);
    const size = data.length;
    const offset = currentOffset;
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(localHeader.buffer, localHeader.byteOffset, localHeader.byteLength);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 0, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, dosTime, true);
    view.setUint16(12, dosDate, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, size, true);
    view.setUint32(22, size, true);
    view.setUint16(26, nameBytes.length, true);
    view.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);
    chunks.push(localHeader);
    chunks.push(data);
    fileRecords.push({ nameBytes, data, crc, size, offset, dosTime, dosDate });
    currentOffset += localHeader.length + data.length;
  }
  const centralDirStartOffset = currentOffset;
  let centralDirSize = 0;
  for (const record of fileRecords) {
    const cdHeader = new Uint8Array(46 + record.nameBytes.length);
    const view = new DataView(cdHeader.buffer, cdHeader.byteOffset, cdHeader.byteLength);
    view.setUint32(0, 0x02014b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(6, 20, true);
    view.setUint16(8, 0, true);
    view.setUint16(10, 0, true);
    view.setUint16(12, record.dosTime, true);
    view.setUint16(14, record.dosDate, true);
    view.setUint32(16, record.crc, true);
    view.setUint32(20, record.size, true);
    view.setUint32(24, record.size, true);
    view.setUint16(28, record.nameBytes.length, true);
    view.setUint16(30, 0, true);
    view.setUint16(32, 0, true);
    view.setUint16(34, 0, true);
    view.setUint16(36, 0, true);
    view.setUint32(38, 0, true);
    view.setUint32(42, record.offset, true);
    cdHeader.set(record.nameBytes, 46);
    chunks.push(cdHeader);
    centralDirSize += cdHeader.length;
    currentOffset += cdHeader.length;
  }
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer, eocd.byteOffset, eocd.byteLength);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);
  eocdView.setUint16(6, 0, true);
  eocdView.setUint16(8, fileRecords.length, true);
  eocdView.setUint16(10, fileRecords.length, true);
  eocdView.setUint32(12, centralDirSize, true);
  eocdView.setUint32(16, centralDirStartOffset, true);
  eocdView.setUint16(20, 0, true);
  chunks.push(eocd);
  return new Blob(chunks as any[], { type: "application/zip" });
}
