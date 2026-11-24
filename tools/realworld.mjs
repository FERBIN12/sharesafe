// False-alarm check on real, public source trees that we did not write (no labels: every hit is reviewed by hand).
// Usage: node tools/realworld.mjs <dir> [--show N]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { scanFile } from '../src/scan.js';
const root = process.argv[2], show = +(process.argv[process.argv.indexOf('--show') + 1] || 0);
const per = {}; let mb = 0, files = 0; const samples = {};
(function walk(d) {
  for (const n of readdirSync(d)) {
    const p = join(d, n); let st; try { st = statSync(p); } catch { continue; }
    if (st.isDirectory()) { if (n !== '__pycache__' && n !== '.git') walk(p); continue; }
    if (st.size > 5e6) continue;
    const b = readFileSync(p); files++; mb += b.length / 1e6;
    const r = scanFile(p.slice(root.length + 1), b);
    for (const f of r.findings) { if (f.example) continue; per[f.detector] = (per[f.detector] || 0) + 1;
      (samples[f.detector] ||= []).push(`${r.path}:${f.line}  ${r.text ? r.text.split('\n')[f.line - 1].trim().slice(0, 120) : f.value}`); }
  }
})(root);
console.log(`${files} files, ${mb.toFixed(1)} MB`); console.log(per);
if (show) for (const [d, s] of Object.entries(samples)) { console.log('--', d); for (let i = 0; i < Math.min(show, s.length); i++) console.log('  ', s[Math.floor(i * s.length / Math.min(show, s.length))]); }
