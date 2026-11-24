import { test } from 'node:test';
import assert from 'node:assert/strict';
import { r, fake, ids, hits } from './helpers.js';
import { PLACEHOLDER, sensitiveFileName, entropy } from '../src/detectors.js';
import { scanText } from '../src/scan.js';

// Each detector: one true positive and one realistic false-positive bait that must stay quiet.
const CASES = [
  ['aws_access_key', () => `aws_access_key_id = ${fake.awsKey(r)}`, 'const ID = "AKIA_DOCS_PLACEHOLDER_ID"; // see README'],
  ['aws_secret_key', () => `aws_secret_access_key = ${fake.awsSecret(r)}`, 'checksum: 3f786850e387550fdab836ed7e6dc881de23001b'],
  ['github_token', () => `token: ${fake.github(r)}`, 'branch ghp-pages and issue gh_123 are fine'],
  ['github_token', () => `GH=${fake.githubPat(r)}`, 'see https://github.com/settings/tokens to create a github_pat'],
  ['google_api_key', () => `const key = "${fake.google(r)}";`, 'AIza is the prefix Google keys start with.'],
  ['stripe_key', () => `stripe.api_key = "${fake.stripe(r)}"`, 'publishable key goes in pk_test_ and never sk_test_xxxxx'],
  ['slack_token', () => `SLACK=${fake.slackToken(r)}`, 'channel #xox-team-chat meets on Tuesdays'],
  ['slack_token', () => `url: ${fake.slackHook(r)}`, 'docs: https://api.slack.com/messaging/webhooks'],
  ['ai_api_key', () => `client = OpenAI(api_key="${fake.openai(r)}")`, '.sk-loading-spinner-container-wrapper-element-outer-shell { color: red }'],
  ['ai_api_key', () => `ANTHROPIC=${fake.anthropic(r)}`, 'Use sk-ant-api03-... from the console (placeholder).'],
  ['private_key', () => fake.pem(r).join('\n'), 'Paste your key between -----BEGIN and END markers.'],
  ['jwt', () => `Authorization: Bearer ${fake.jwt(r)}`, 'a JWT looks like header.payload.signature'],
  ['generic_secret', () => `DB_PASSWORD=${fake.password(r)}`, 'password = os.environ["DB_PASSWORD"]'],
  ['generic_secret', () => `postgres://app:${r.str(14, 'abcdefghjk23456789')}@db.internal:5432/app`, 'postgres://app@db.internal:5432/app'],
  ['email', () => 'Contact maya.patel@gmail.com for access', 'Write to jane@example.com or see logo@2x.png'],
  ['phone', () => 'Call me at (617) 555-2368 tonight', 'SVG path: M 123 456 7890 L 10 20 and build 2026.11.23.1234'],
  ['phone', () => 'WhatsApp +44 20 7946 0958', 'version +1.2.3 and ratio 3.14159'],
  ['home_path', () => 'Traceback: File "/home/mayap/proj/train.py", line 3', 'cd /home/runner/work && ls /Users/Shared'],
  ['home_path', () => 'C:\\Users\\arjun.k\\Desktop\\hw3.py', 'set PATH=C:\\Users\\%USERNAME%\\bin'],
  ['git_remote', () => 'url = https://mayap:hunter2pass@github.com/mayap/hw.git', 'git clone https://github.com/torvalds/linux.git'],
];

for (const [det, positive, bait] of CASES) {
  test(`${det}: finds a planted value`, () => {
    const text = positive();
    assert.ok(ids(text).includes(det), `expected ${det} in ${JSON.stringify(text.slice(0, 80))}, got ${ids(text)}`);
  });
  test(`${det}: ignores bait ${JSON.stringify(bait.slice(0, 40))}`, () => {
    assert.ok(!ids(bait).includes(det), `false positive ${det}: ${JSON.stringify(hits(bait))}`);
  });
}

test('git_remote: scp-style remote counts only in .git/config', () => {
  const line = '\turl = git@github.com:mayap/homework.git';
  assert.ok(ids(line, 'proj/.git/config').includes('git_remote'));
  assert.ok(!ids('git clone git@github.com:mayap/homework.git', 'proj/README.md').includes('git_remote'));
});

test('generic_secret: .netrc password counted only in a .netrc file', () => {
  const line = `machine api.heroku.com login me password ${r.str(30, '0123456789abcdef')}`;
  assert.ok(ids(line, 'proj/.netrc').includes('generic_secret'));
  assert.ok(!ids('the password field is required', 'proj/.netrc').includes('generic_secret'));
});

test('nested spans: a Stripe key inside SECRET=... is one finding, not two', () => {
  const f = hits(`SECRET_KEY=${fake.stripe(r)}`);
  assert.deepEqual(f.map((x) => x.detector), ['stripe_key']);
});

// The jwt.io sample token, published in countless tutorials.
const JWT_IO = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c';
test('known vendor doc examples are marked as examples, not leaks', () => {
  const all = scanText(`curl -H "Authorization: Bearer ${JWT_IO}"`, 'README.md');
  assert.equal(all.length, 1);
  assert.ok(all[0].example);
  assert.deepEqual(scanText('aws_access_key_id = AKIAIOSFODNN7EXAMPLE', 'README.md'), [], 'AWS doc key is dropped by the placeholder filter');
});

test('placeholder filter: template values are rejected', () => {
  for (const v of ['xxxxxxxxxxxx', 'your-api-key-here', '<YOUR_TOKEN>', '${API_KEY}', '{{ secret }}', 'changeme123', 'sk_live_...', 'REDACTED', '%API_KEY%', 'replace_me_now', '********'])
    assert.ok(PLACEHOLDER.test(v), `should be a placeholder: ${v}`);
  for (const v of [fake.password(r), fake.awsSecret(r), 'Falcon2019!', 'C:\\proj\\%HOME%\\x'.slice(0, 7)])
    assert.ok(!PLACEHOLDER.test(v), `should not be a placeholder: ${v}`);
  assert.deepEqual(ids('API_KEY=your-api-key-here\nDB_PASSWORD=changeme\nTOKEN=<token>'), []);
});

test('sensitive_file: real names flagged, templates and look-alikes not', () => {
  for (const p of ['.env', 'app/.env.local', 'home/.ssh/id_rsa', 'x/.bash_history', '.netrc', '.aws/credentials']) assert.ok(sensitiveFileName(p), p);
  for (const p of ['.env.example', '.env.template', 'src/env.js', 'src/history.ts', 'id_rsa.pub', 'docs/credentials.md']) assert.ok(!sensitiveFileName(p), p);
});

test('entropy: random strings score higher than words', () => {
  assert.ok(entropy(fake.awsSecret(r)) > entropy('passwordpassword'));
});
