// Throughput: build a ~50 MB deflate zip from the synthetic corpus, then time unzip + scan in Node.
// Usage: node tools/bench.mjs [targetMB]
import { mkdirSync, writeFileSync } from 'node:fs';
import { makeCorpus } from '../src/corpus.js';
import { readZip } from '../src/zip.js';
import { scanFile } from '../src/scan.js';
import { writeZip } from './zipwrite.mjs';

const target = (+process.argv[2] || 50) * 1e6;
const base = makeCorpus(7, 40).files;
const files = []; let bytes = 0;
for (let i = 0; bytes < target; i++) for (const f of base) {
  const content = typeof f.content === 'string' ? f.content : f.content;
  files.push({ path: `copy${i}/${f.path}`, content }); bytes += content.length;
  if (bytes >= target) break;
}
const zip = writeZip(files);
mkdirSync('bench', { recursive: true }); writeFileSync('bench/bench.zip', zip);
const t0 = performance.now(); let n = 0, findings = 0, raw = 0;
for await (const e of readZip(zip)) { n++; raw += e.data.length; findings += scanFile(e.name, e.data).findings.length; }
const s = (performance.now() - t0) / 1000;
const line = `zip ${(zip.length / 1e6).toFixed(1)} MB compressed, ${(raw / 1e6).toFixed(1)} MB uncompressed, ${n} files, ${findings} findings, ${s.toFixed(2)} s -> ${(raw / 1e6 / s).toFixed(1)} MB/s uncompressed (${(zip.length / 1e6 / s).toFixed(1)} MB/s of zip), Node ${process.version}`;
console.log(line);
