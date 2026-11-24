import { test } from 'node:test';
import assert from 'node:assert/strict';
import { r, fake } from './helpers.js';
import { scanText, scanFile, redact, mask, maskedLine, summarize, isBinary } from '../src/scan.js';
import { makeSample, DETECTOR_IDS } from '../src/corpus.js';

const enc = (s) => new TextEncoder().encode(s);

test('mask never reveals more than 4 leading and 2 trailing characters', () => {
  const v = fake.awsSecret(r);
  const m = mask(v);
  assert.equal(m.slice(0, 4), v.slice(0, 4));
  assert.equal(m.slice(-2), v.slice(-2));
  assert.ok(!m.includes(v.slice(4, -2)));
  assert.equal(mask('abc123'), '******');
});

test('line numbers are 1-based and correct', () => {
  const f = scanText(`a\nb\nkey: ${fake.github(r)}\n`, 'x.yml');
  assert.equal(f[0].line, 3);
});

test('redact replaces every finding and keeps the rest of the text', () => {
  const key = fake.awsKey(r), pw = fake.password(r);
  const text = `# config\nAWS_ACCESS_KEY_ID=${key}\nDB_PASSWORD=${pw}\nowner: maya.patel@gmail.com\n`;
  const out = redact(text, scanText(text, '.env'));
  assert.ok(!out.includes(key) && !out.includes(pw) && !out.includes('maya.patel@gmail.com'));
  assert.match(out, /AWS_ACCESS_KEY_ID=\[REDACTED-AWS-ACCESS-KEY\]/);
  assert.match(out, /DB_PASSWORD=\[REDACTED-GENERIC-SECRET\]/);
  assert.match(out, /owner: \[REDACTED-EMAIL\]/);
  assert.ok(out.startsWith('# config\n'));
  assert.deepEqual(scanText(out, '.env').filter((f) => !f.example), [], 'redacted text should scan clean');
});

test('redacted output re-scans clean, including a Windows home path (bug found by the e2e re-scan)', () => {
  const text = 'ERROR open failed: C:\\Users\\mayap\\AppData\\Local\\cache.db\nlog: /home/mayap/x.log\n';
  const out = redact(text, scanText(text, 'app.log'));
  assert.ok(!out.includes('mayap'), out);
  assert.deepEqual(scanText(out, 'app.log'), []);
});

test('redact leaves known doc examples alone', () => {
  const text = 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c\n';
  assert.ok(scanText(text, 'README.md')[0].example);
  assert.equal(redact(text, scanText(text, 'README.md')), text);
});

test('maskedLine masks every secret on the line, not just the focused one', () => {
  const key = fake.google(r), mail = 'priya.kim@proton.me';
  const text = `x\nconst k = "${key}"; // ask ${mail}\ny`;
  const f = scanText(text, 'a.js');
  for (const focus of f) {
    const s = maskedLine(text, f, focus).map((x) => x.text).join('');
    assert.ok(!s.includes(key) && !s.includes(mail), s);
    assert.ok(s.includes('const k'));
  }
});

test('maskedLine trims a long line around the finding without exposing it', () => {
  const key = fake.awsKey(r);
  const text = 'a'.repeat(500) + ' id=' + key + ' ' + 'b'.repeat(500);
  const f = scanText(text, 'x.txt');
  const segs = maskedLine(text, f, f[0]);
  const s = segs.map((x) => x.text).join('');
  assert.ok(s.length < 200 && s.startsWith('\u2026') && s.endsWith('\u2026') && !s.includes(key));
  assert.ok(segs.some((x) => x.focus));
});

test('binary files are skipped, NUL byte detection', () => {
  assert.ok(isBinary(new Uint8Array([1, 2, 0, 3])));
  const res = scanFile('lib.so', new Uint8Array([0x7f, 0x45, 0, 0, 1]));
  assert.equal(res.skipped, 'binary');
});

test('sensitive file finding plus contents for .env', () => {
  const res = scanFile('app/.env', enc(`STRIPE_KEY=${fake.stripe(r)}\n`));
  assert.deepEqual(res.findings.map((f) => f.detector).sort(), ['sensitive_file', 'stripe_key']);
});

test('sample project trips every detector (the "Try a sample" button)', () => {
  const results = makeSample().map((f) => scanFile(f.path, typeof f.content === 'string' ? enc(f.content) : f.content));
  const seen = new Set(results.flatMap((x) => x.findings.filter((f) => !f.example).map((f) => f.detector)));
  assert.deepEqual([...seen].sort(), [...DETECTOR_IDS].sort());
  const s = summarize(results);
  assert.equal(s.findings, s.high + s.medium + s.low);
  assert.ok(s.findings > 20);
});
