// Minimal EXIF GPS reader for JPEG files (APP1 "Exif" segment, TIFF IFD0 -> GPS IFD).
export function isJpeg(b) { return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff; }

export function readExifGps(b) {
  if (!isJpeg(b)) return null;
  let p = 2;
  while (p + 4 <= b.length) {
    if (b[p] !== 0xff) return null;
    const marker = b[p + 1];
    if (marker === 0xd9 || marker === 0xda) return null; // EOI / start of scan: no more metadata
    const len = (b[p + 2] << 8) | b[p + 3];
    if (marker === 0xe1 && b[p + 4] === 0x45 && b[p + 5] === 0x78 && b[p + 6] === 0x69 && b[p + 7] === 0x66) {
      const r = parseTiff(b.subarray(p + 10, p + 2 + len));
      if (r) return r;
    }
    p += 2 + len;
  }
  return null;
}

function parseTiff(t) {
  if (t.length < 8) return null;
  const le = t[0] === 0x49;
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const u16 = (o) => dv.getUint16(o, le), u32 = (o) => dv.getUint32(o, le);
  const entries = (off) => {
    const n = u16(off), m = new Map();
    for (let i = 0; i < n; i++) { const e = off + 2 + i * 12; if (e + 12 > t.length) break; m.set(u16(e), { type: u16(e + 2), count: u32(e + 4), at: e + 8 }); }
    return m;
  };
  try {
    const ifd0 = entries(u32(4));
    const gp = ifd0.get(0x8825);
    if (!gp) return null;
    const gps = entries(u32(gp.at));
    const rat = (e) => { const o = u32(e.at); const v = []; for (let i = 0; i < 3; i++) { const den = u32(o + 8 * i + 4); v.push(den ? u32(o + 8 * i) / den : 0); } return v[0] + v[1] / 60 + v[2] / 3600; };
    const ref = (e) => String.fromCharCode(t[e.at]);
    const la = gps.get(2), lo = gps.get(4);
    if (!la || !lo) return null;
    let lat = rat(la), lon = rat(lo);
    if (gps.get(1) && ref(gps.get(1)) === 'S') lat = -lat;
    if (gps.get(3) && ref(gps.get(3)) === 'W') lon = -lon;
    if (lat === 0 && lon === 0) return null;
    return { lat, lon };
  } catch { return null; }
}

// Copy of a JPEG with every APP1 (Exif/XMP) segment removed, so location and camera metadata are gone.
export function stripExif(b) {
  if (!isJpeg(b)) return b;
  const keep = [b.subarray(0, 2)];
  let p = 2;
  while (p + 4 <= b.length && b[p] === 0xff) {
    const marker = b[p + 1];
    if (marker === 0xda || marker === 0xd9) break; // image data follows: copy the rest untouched
    const len = (b[p + 2] << 8) | b[p + 3];
    if (marker !== 0xe1) keep.push(b.subarray(p, p + 2 + len));
    p += 2 + len;
  }
  keep.push(b.subarray(p));
  const out = new Uint8Array(keep.reduce((n, x) => n + x.length, 0));
  let o = 0; for (const x of keep) { out.set(x, o); o += x.length; }
  return out;
}
