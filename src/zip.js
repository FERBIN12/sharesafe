// Small zip reader: stored (0) and deflate (8) entries, inflated with the platform DecompressionStream.
// No ZIP64, no encryption (encrypted entries are reported, not read).
export function isZip(b) { return b.length > 3 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04; }

export function listZip(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not a zip (no end of central directory)');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('bad central directory');
    const flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nlen));
    entries.push({ name, method, csize, usize, local, encrypted: !!(flags & 1), dir: name.endsWith('/') });
    p += 46 + nlen + xlen + clen;
  }
  return entries;
}

export async function inflateRaw(u8) {
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function readEntry(bytes, e) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint32(e.local, true) !== 0x04034b50) throw new Error('bad local header: ' + e.name);
  const start = e.local + 30 + dv.getUint16(e.local + 26, true) + dv.getUint16(e.local + 28, true);
  const data = bytes.subarray(start, start + e.csize);
  if (e.method === 0) return data;
  if (e.method === 8) return inflateRaw(data);
  throw new Error(`unsupported compression method ${e.method}: ${e.name}`);
}

// Yields {name, data} for every readable file entry.
export async function* readZip(bytes) {
  for (const e of listZip(bytes)) {
    if (e.dir) continue;
    if (e.encrypted) { yield { name: e.name, data: null, error: 'encrypted entry' }; continue; }
    try { yield { name: e.name, data: await readEntry(bytes, e) }; }
    catch (err) { yield { name: e.name, data: null, error: String(err.message || err) }; }
  }
}
