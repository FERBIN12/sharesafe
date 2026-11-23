// Scanner: runs detectors over text, maps offsets to line numbers, masks and redacts.
import { DETECTORS, ALL, KNOWN_EXAMPLES, sensitiveFileName } from './detectors.js';
import { readExifGps, isJpeg } from './exif.js';

export const VERSION = 'v2';

// v2: a finding whose span sits inside a more specific finding is dropped (a Stripe key inside SECRET=... is one finding, not two).
const RANK = { generic_secret: 1, email: 1, phone: 1, home_path: 1, git_remote: 2 };
const rank = (id) => RANK[id] || 3;

function lineStarts(text) {
  const s = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) s.push(i + 1);
  return s;
}
function lineOf(starts, off) {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= off) lo = mid; else hi = mid - 1; }
  return lo + 1;
}

export function mask(v) {
  if (v.length <= 6) return '*'.repeat(v.length);
  const keep = Math.min(4, Math.floor(v.length / 4));
  return v.slice(0, keep) + '*'.repeat(Math.min(v.length - keep - 2, 16)) + v.slice(-2);
}

export function scanText(text, path = '') {
  const starts = lineStarts(text);
  const out = [];
  for (const d of DETECTORS) {
    d.re.lastIndex = 0;
    for (const m of text.matchAll(d.re)) {
      let start = m.index, value = m[0];
      const groups = d.group === undefined ? [] : [].concat(d.group);
      for (const gi of groups) {
        if (m[gi] !== undefined) { start = m.index + m[0].indexOf(m[gi]); value = m[gi]; break; }
      }
      if (!value) continue;
      const end = start + value.length;
      const ls = starts[lineOf(starts, start) - 1];
      const le = text.indexOf('\n', start); const lineText = text.slice(ls, le === -1 ? text.length : le);
      if (d.keep && !d.keep(value, { lineText, path, text, start })) continue;
      out.push({ detector: d.id, label: d.label, severity: d.severity, line: lineOf(starts, start), start, end, value,
        masked: mask(value), example: KNOWN_EXAMPLES.has(value) });
    }
  }
  out.sort((a, b) => a.start - b.start);
  return out.filter((f) => !out.some((o) => o !== f && rank(o.detector) > rank(f.detector) && o.start <= f.start && f.end <= o.end));
}

const SEV = { high: 3, medium: 2, low: 1 };

// Scan one file given its path and raw bytes. Returns {path, findings, text|null, skipped}
export function scanFile(path, bytes) {
  const findings = [];
  if (sensitiveFileName(path)) findings.push(fileFinding('sensitive_file', path.split(/[\\/]/).pop()));
  if (isJpeg(bytes)) {
    const gps = readExifGps(bytes);
    if (gps) findings.push({ ...fileFinding('exif_gps', `${gps.lat.toFixed(5)}, ${gps.lon.toFixed(5)}`), gps });
    return { path, findings, text: null, skipped: 'image' };
  }
  if (isBinary(bytes)) return { path, findings, text: null, skipped: 'binary' };
  const text = new TextDecoder('utf-8').decode(bytes);
  findings.push(...scanText(text, path));
  return { path, findings, text, skipped: null };
}

function fileFinding(id, value) {
  const d = ALL[id];
  return { detector: id, label: d.label, severity: d.severity, line: 0, start: -1, end: -1, value, masked: value, example: false };
}

export function isBinary(bytes) {
  const n = Math.min(bytes.length, 8000);
  for (let i = 0; i < n; i++) if (bytes[i] === 0) return true;
  return false;
}

// Replace every non-example finding span with [REDACTED-TYPE].
export function redact(text, findings) {
  const spans = findings.filter((f) => f.start >= 0 && !f.example).sort((a, b) => a.start - b.start);
  let out = '', pos = 0;
  for (const f of spans) {
    if (f.start < pos) continue; // overlapping, already covered
    out += text.slice(pos, f.start) + `[REDACTED-${f.detector.toUpperCase().replace(/_/g, '-')}]`;
    pos = f.end;
  }
  return out + text.slice(pos);
}

export function summarize(results) {
  const s = { files: results.length, findings: 0, high: 0, medium: 0, low: 0, examples: 0 };
  for (const r of results) for (const f of r.findings) {
    if (f.example) { s.examples++; continue; }
    s.findings++; s[f.severity]++;
  }
  return s;
}
export { SEV };
