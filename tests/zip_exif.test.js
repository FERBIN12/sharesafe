import { test } from 'node:test';
import assert from 'node:assert/strict';
import { r, fake } from './helpers.js';
import { isZip, listZip, readZip } from '../src/zip.js';
import { writeZip as writeZipNode } from '../tools/zipwrite.mjs';
import { writeZip, crc32 } from '../src/zipwrite.js';
import { readExifGps, isJpeg, stripExif } from '../src/exif.js';
import { jpegExif, rng } from '../src/corpus.js';
import { scanFile } from '../src/scan.js';

const files = [
  { path: 'proj/.env', content: `OPENAI_API_KEY=${fake.openai(r)}\n` },
  { path: 'proj/README.md', content: '# Homework 3\n'.repeat(200) },
  { path: 'proj/img.bin', content: new Uint8Array([0, 1, 2, 3, 255]) },
];
const dec = (u8) => new TextDecoder().decode(u8);

async function readAll(zip) { const out = []; for await (const e of readZip(zip)) out.push(e); return out; }

for (const deflate of [true, false]) {
  test(`zip reader: ${deflate ? 'deflate' : 'stored'} entries round-trip`, async () => {
    const zip = writeZipNode(files, { deflate });
    assert.ok(isZip(zip));
    assert.deepEqual(listZip(zip).map((e) => e.method), files.map(() => (deflate ? 8 : 0)));
    const got = await readAll(zip);
    assert.deepEqual(got.map((e) => e.name), files.map((f) => f.path));
    assert.equal(dec(got[0].data), files[0].content);
    assert.equal(dec(got[1].data), files[1].content);
    assert.deepEqual([...got[2].data], [...files[2].content]);
  });
}

test('zip reader: rejects non-zips and reports encrypted entries', async () => {
  assert.ok(!isZip(new TextEncoder().encode('hello')));
  assert.throws(() => listZip(new Uint8Array(64)), /not a zip/);
  const zip = writeZipNode([{ path: 'secret.txt', content: 'x' }], { deflate: false });
  const dv = new DataView(zip.buffer, zip.byteOffset);
  const cd = dv.getUint32(zip.length - 22 + 16, true);
  dv.setUint16(cd + 8, dv.getUint16(cd + 8, true) | 1, true); // set the "encrypted" flag
  const [e] = await readAll(zip);
  assert.equal(e.data, null);
  assert.equal(e.error, 'encrypted entry');
});

test('zip writer (browser): output reads back with our reader, CRC matches zlib reference', async () => {
  const zip = await writeZip(files);
  const got = await readAll(zip);
  assert.deepEqual(got.map((e) => dec(e.data)), files.map((f) => (typeof f.content === 'string' ? f.content : dec(f.content))));
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('a .env inside a zip is still found', async () => {
  const [env] = await readAll(writeZipNode(files));
  const ids = scanFile(env.name, env.data).findings.map((f) => f.detector).sort();
  assert.deepEqual(ids, ['ai_api_key', 'sensitive_file']);
});

for (const bigEndian of [false, true]) {
  test(`EXIF GPS: reads coordinates (${bigEndian ? 'big' : 'little'}-endian TIFF), signs for S/W`, () => {
    const jpg = jpegExif(rng(9), [-33.8688, -151.2093], bigEndian);
    assert.ok(isJpeg(jpg));
    const g = readExifGps(jpg);
    assert.ok(Math.abs(g.lat - -33.8688) < 1e-3 && Math.abs(g.lon - -151.2093) < 1e-3, JSON.stringify(g));
    const f = scanFile('IMG_1.jpg', jpg).findings;
    assert.deepEqual(f.map((x) => x.detector), ['exif_gps']);
  });
}

test('EXIF GPS: photo without GPS is clean, stripExif removes location', () => {
  assert.equal(readExifGps(jpegExif(rng(3), null, false)), null);
  const jpg = jpegExif(rng(5), [42.3398, -71.0892], false);
  const stripped = stripExif(jpg);
  assert.ok(isJpeg(stripped) && stripped.length < jpg.length);
  assert.equal(readExifGps(stripped), null);
  assert.deepEqual([...stripped.slice(-2)], [0xff, 0xd9], 'image data and EOI kept');
  assert.deepEqual(scanFile('IMG_2.jpg', stripped).findings, []);
});
