// ShareSafe web app. Everything runs in this tab: files are read with the File API, never sent anywhere.
import { scanFile, summarize, redact, maskedLine, SEV, VERSION } from '../src/scan.js';
import { isZip, readZip } from '../src/zip.js';
import { isJpeg, stripExif } from '../src/exif.js';
import { writeZip } from '../src/zipwrite.js';
import { makeSample } from '../src/corpus.js';

const $ = (s) => document.querySelector(s);
const MAX_FILE = 25e6; // skip single files above 25 MB (a zip is expanded first, the limit applies per entry)
const SKIP_DIR = /(?:^|\/)(?:node_modules|\.venv|venv|__pycache__|\.next|dist|build)\//;
const SKIP_GIT = /(?:^|\/)\.git\/(?!config$)/; // keep .git/config (remotes), skip object store

let state = null; // { name, results: [{path, findings, text, skipped, bytes}], ms, bytes }
let filter = 'all';

$('#version').textContent = VERSION;

// ---------- input ----------
$('#pick-files').addEventListener('change', (e) => fromFileList(e.target.files, e.target.files.length === 1 ? e.target.files[0].name : `${e.target.files.length} files`));
$('#pick-folder').addEventListener('change', (e) => fromFileList(e.target.files, (e.target.files[0]?.webkitRelativePath || 'folder').split('/')[0] + '/'));
$('#sample').addEventListener('click', () => {
  const files = makeSample().map((f) => ({ path: f.path, bytes: typeof f.content === 'string' ? new TextEncoder().encode(f.content) : f.content }));
  run('Sample project (synthetic, every key is fake)', async function* () { yield* files; }, 'homework-project');
});
$('#reset').addEventListener('click', () => { state = null; $('#results').hidden = true; $('#status').textContent = ''; $('#drop').scrollIntoView({ behavior: 'smooth' }); for (const i of document.querySelectorAll('input[type=file]')) i.value = ''; });
$('#dl-zip').addEventListener('click', downloadCleanZip);
for (const c of document.querySelectorAll('.chip')) c.addEventListener('click', () => {
  filter = c.dataset.sev; for (const x of document.querySelectorAll('.chip')) x.classList.toggle('on', x === c); renderFiles();
});

const drop = $('#drop');
for (const ev of ['dragenter', 'dragover']) drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); });
for (const ev of ['dragleave', 'drop']) drop.addEventListener(ev, () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
  const name = entries.length === 1 ? entries[0].name + (entries[0].isDirectory ? '/' : '') : `${entries.length} items`;
  if (entries.length) run(name, () => walkEntries(entries));
  else fromFileList(e.dataTransfer.files, `${e.dataTransfer.files.length} files`);
});
// Stop a stray drop outside the box from navigating the tab to the file.
for (const ev of ['dragover', 'drop']) window.addEventListener(ev, (e) => e.preventDefault());

function fromFileList(list, name) {
  const files = [...list];
  if (!files.length) return;
  run(name, async function* () { for (const f of files) yield { path: f.webkitRelativePath || f.name, file: f }; });
}

async function* walkEntries(entries) {
  for (const en of entries) {
    if (en.isFile) yield { path: en.fullPath.replace(/^\//, ''), file: await new Promise((res, rej) => en.file(res, rej)) };
    else if (en.isDirectory) {
      const reader = en.createReader(), kids = [];
      for (;;) { const batch = await new Promise((res, rej) => reader.readEntries(res, rej)); if (!batch.length) break; kids.push(...batch); }
      yield* walkEntries(kids);
    }
  }
}

// Expand zips, apply skip rules, produce {path, bytes|null, skipped?}
async function* expand(source) {
  for await (const it of source()) {
    if (SKIP_DIR.test(it.path) || SKIP_GIT.test(it.path)) continue;
    const size = it.bytes ? it.bytes.length : it.file.size;
    if (size > MAX_FILE) { yield { path: it.path, bytes: null, skipped: 'too large' }; continue; }
    const bytes = it.bytes || new Uint8Array(await it.file.arrayBuffer());
    if (isZip(bytes)) {
      try {
        for await (const z of readZip(bytes)) {
          const p = `${it.path}/${z.name}`;
          if (SKIP_DIR.test(z.name) || SKIP_GIT.test(z.name)) continue;
          if (!z.data) yield { path: p, bytes: null, skipped: z.error };
          else if (z.data.length > MAX_FILE) yield { path: p, bytes: null, skipped: 'too large' };
          else yield { path: p, bytes: z.data };
        }
      } catch (err) { yield { path: it.path, bytes: null, skipped: 'unreadable zip: ' + err.message }; }
      continue;
    }
    yield { path: it.path, bytes };
  }
}

async function run(name, source, base = null) {
  const status = $('#status');
  status.textContent = 'Scanning on your device...';
  const t0 = performance.now(); const results = []; let total = 0, lastPaint = t0;
  try {
    for await (const f of expand(source)) {
      if (!f.bytes) { results.push({ path: f.path, findings: [], text: null, skipped: f.skipped, bytes: null }); continue; }
      total += f.bytes.length;
      results.push({ ...scanFile(f.path, f.bytes), bytes: f.bytes });
      if (performance.now() - lastPaint > 120) { status.textContent = `Scanning on your device... ${results.length} files`; await new Promise((r) => setTimeout(r)); lastPaint = performance.now(); }
    }
  } catch (err) { status.textContent = 'Could not read that: ' + err.message; return; }
  state = { name, base, results, ms: performance.now() - t0, bytes: total };
  status.textContent = '';
  render();
}

// ---------- render ----------
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const live = (r) => r.findings.filter((f) => !f.example);
const worst = (r) => Math.max(0, ...live(r).map((f) => SEV[f.severity]));

function render() {
  const s = summarize(state.results);
  $('#source-name').textContent = state.name;
  $('#verdict').textContent = s.findings
    ? `${plural(s.findings, 'thing')} to fix before you share this`
    : 'Nothing sensitive found';
  $('#results').classList.toggle('all-clear', !s.findings);
  $('#dl-zip').hidden = !s.findings;
  const stats = $('#stats'); stats.replaceChildren();
  const filesWith = state.results.filter((r) => live(r).length).length;
  for (const [k, v, cls] of [
    ['High', s.high, 'high'], ['Medium', s.medium, 'medium'], ['Low', s.low, 'low'],
    ['Files affected', `${filesWith} / ${s.files}`, ''],
    ['Scanned', `${(state.bytes / 1e6).toFixed(state.bytes < 1e6 ? 2 : 1)} MB in ${state.ms < 1000 ? Math.round(state.ms) + ' ms' : (state.ms / 1000).toFixed(1) + ' s'}`, ''],
  ]) { const d = el('div', 'stat ' + cls); d.append(el('dt', '', k), el('dd', '', String(v))); stats.append(d); }
  const bar = $('#sevbar'); bar.replaceChildren();
  for (const k of ['high', 'medium', 'low']) if (s[k]) { const b = el('span', k); b.style.flexGrow = s[k]; bar.append(b); }
  bar.hidden = !s.findings;
  $('.filters').hidden = !s.findings;
  renderFiles();
  $('#results').hidden = false;
  $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderFiles() {
  const box = $('#files'); box.replaceChildren();
  const flagged = state.results.filter((r) => r.findings.length).sort((a, b) => worst(b) - worst(a) || live(b).length - live(a).length || a.path.localeCompare(b.path));
  for (const r of flagged) {
    const shown = r.findings.filter((f) => filter === 'all' || (!f.example && f.severity === filter));
    if (!shown.length) continue;
    const card = el('article', 'file');
    const head = el('header', 'file-head');
    const slash = r.path.lastIndexOf('/');
    const path = el('h3', 'path'); path.append(el('span', 'dir', r.path.slice(0, slash + 1)), el('span', 'base', r.path.slice(slash + 1)));
    const counts = el('span', 'counts', live(r).length ? plural(live(r).length, 'finding') : 'doc examples only');
    head.append(path, counts);
    if (live(r).length) {
      if (r.text != null && live(r).some((f) => f.start >= 0)) head.append(button('Download cleaned copy', () => save(redact(r.text, r.findings), cleanName(r.path), 'text/plain')));
      if (r.bytes && isJpeg(r.bytes) && r.findings.some((f) => f.detector === 'exif_gps')) head.append(button('Download without location', () => save(stripExif(r.bytes), cleanName(r.path), 'image/jpeg')));
    }
    card.append(head);
    const list = el('ul', 'findings');
    for (const f of shown) {
      const li = el('li', 'finding' + (f.example ? ' example' : ''));
      li.append(el('span', 'sev ' + (f.example ? 'none' : f.severity), f.example ? 'doc example' : f.severity));
      li.append(el('span', 'label', f.example ? `${f.label} (published sample value, not counted)` : f.label));
      li.append(el('span', 'line', f.line ? `line ${f.line}` : 'whole file'));
      const code = el('code', 'preview');
      if (f.detector === 'exif_gps' && f.gps) code.append(el('mark', '', `GPS ${f.gps.lat.toFixed(2)}, ${f.gps.lon.toFixed(2)} (rounded here; full precision in the file)`));
      else if (f.detector === 'sensitive_file') code.append(el('mark', '', `${f.value} should not be shared`));
      else for (const seg of maskedLine(r.text, r.findings, f)) code.append(seg.masked ? el('mark', seg.focus ? 'focus' : '', seg.text) : document.createTextNode(seg.text));
      li.append(code);
      list.append(li);
    }
    card.append(list);
    box.append(card);
  }
  if (!box.children.length) box.append(el('p', 'empty', filter === 'all' ? 'No findings.' : `No ${filter} severity findings.`));
  const clean = state.results.filter((r) => !r.findings.length);
  const det = $('#clean-files'); det.hidden = !clean.length;
  det.querySelector('summary').textContent = `${plural(clean.length, 'file')} with nothing found`;
  const ul = det.querySelector('ul'); ul.replaceChildren(...clean.map((r) => el('li', '', r.path + (r.skipped && r.skipped !== 'image' ? `  (not read: ${r.skipped})` : ''))));
}

function button(text, onClick) { const b = el('button', 'btn small', text); b.type = 'button'; b.addEventListener('click', onClick); return b; }
function cleanName(p) { const b = p.split('/').pop(); const i = b.lastIndexOf('.'); return i > 0 ? `${b.slice(0, i)}.cleaned${b.slice(i)}` : `${b}.cleaned`; }

function save(data, name, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = el('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

// Cleaned archive: text redacted, photos without EXIF, never-share files left out, plus a report of every change.
export function buildCleanFiles(results) {
  const files = [], report = ['ShareSafe cleaning report', `Engine ${VERSION}. Values below are masked.`, ''];
  for (const r of results) {
    const fs = live(r);
    if (!r.bytes) { report.push(`SKIPPED  ${r.path}  (${r.skipped})`); continue; }
    if (fs.some((f) => f.detector === 'sensitive_file')) { report.push(`LEFT OUT ${r.path}  (${fs.length} findings; this kind of file should not be shared)`); continue; }
    if (r.text != null && fs.length) {
      files.push({ path: r.path, content: redact(r.text, r.findings) });
      report.push(`REDACTED ${r.path}`); for (const f of fs) report.push(`  line ${f.line}: ${f.label}  ${f.masked}`);
    } else if (isJpeg(r.bytes) && fs.length) {
      files.push({ path: r.path, content: stripExif(r.bytes) }); report.push(`STRIPPED ${r.path}  (EXIF metadata incl. GPS removed)`);
    } else files.push({ path: r.path, content: r.bytes });
  }
  files.push({ path: 'SHARESAFE_REPORT.txt', content: report.join('\n') + '\n' });
  return files;
}

async function downloadCleanZip() {
  const b = $('#dl-zip'); b.disabled = true; b.textContent = 'Building...';
  try {
    const zip = await writeZip(buildCleanFiles(state.results));
    const base = (state.base || state.name).replace(/\/$/, '').replace(/\.zip$/i, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'project';
    save(zip, `${base}.cleaned.zip`, 'application/zip');
  } finally { b.disabled = false; b.textContent = 'Download cleaned .zip'; }
}
