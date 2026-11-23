// Deterministic, labeled, fully synthetic corpus generator.
// Every "secret" here is produced by a seeded PRNG in the right FORMAT only; none is a real credential.
// Shared by tools/make_corpus.mjs, tools/eval.mjs, the unit tests and the app's "Try sample" button,
// so no key-shaped literal ever needs to be committed.

export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    chance: (p) => next() < p,
    str: (n, alphabet) => { let s = ''; for (let i = 0; i < n; i++) s += alphabet[Math.floor(next() * alphabet.length)]; return s; },
  };
  return r;
}

const UP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LO = 'abcdefghijklmnopqrstuvwxyz';
const DG = '0123456789';
const AN = UP + LO + DG;
const B64 = AN + '+/';
const B64U = AN + '-_';
const HEX = '0123456789abcdef';

// ---- fake secret makers (format-valid, random, never real) ----
export const fake = {
  awsKey: (r) => 'AKIA' + r.str(16, UP + '234567'),
  awsSecret: (r) => r.str(40, B64),
  github: (r) => r.pick(['ghp_', 'gho_', 'ghs_']) + r.str(36, AN),
  githubPat: (r) => 'github_pat_' + r.str(22, AN) + '_' + r.str(59, AN),
  google: (r) => 'AIza' + r.str(35, B64U),
  stripe: (r) => r.pick(['sk_live_', 'sk_test_', 'rk_live_']) + r.str(r.int(24, 34), AN),
  slackToken: (r) => r.pick(['xoxb-', 'xoxp-']) + r.str(r.int(10, 12), DG) + '-' + r.str(12, DG) + '-' + r.str(24, AN),
  slackHook: (r) => 'https://hooks.slack.com/services/T' + r.str(9, UP + DG) + '/B' + r.str(9, UP + DG) + '/' + r.str(24, AN),
  openai: (r) => r.chance(0.5) ? 'sk-proj-' + r.str(r.int(56, 74), B64U) : 'sk-' + r.str(48, AN),
  anthropic: (r) => 'sk-ant-api03-' + r.str(93, B64U) + 'AA',
  pem: (r) => {
    const kind = r.pick(['RSA PRIVATE KEY', 'OPENSSH PRIVATE KEY', 'PRIVATE KEY', 'EC PRIVATE KEY']);
    const body = []; for (let i = 0, n = r.int(6, 14); i < n; i++) body.push(r.str(64, B64));
    return [`-----BEGIN ${kind}-----`, ...body, `-----END ${kind}-----`];
  },
  jwt: (r, sub) => {
    const b = (o) => b64url(JSON.stringify(o));
    return b({ alg: 'HS256', typ: 'JWT' }) + '.' + b({ sub: sub || r.str(8, DG), iat: 1760000000 + r.int(0, 9e6), role: r.pick(['user', 'admin']) }) + '.' + r.str(43, B64U);
  },
  password: (r) => r.chance(0.3) ? r.pick(['Summer', 'Falcon', 'Rocket', 'Maple', 'Harbor']) + r.int(1990, 2026) + r.pick(['!', '#', '$', '@']) : r.str(r.int(16, 32), AN + '!#%^*'),
  sha1: (r) => r.str(40, HEX),
  sha256: (r) => r.str(64, HEX),
  uuid: (r) => `${r.str(8, HEX)}-${r.str(4, HEX)}-4${r.str(3, HEX)}-${r.pick(['8', '9', 'a', 'b'])}${r.str(3, HEX)}-${r.str(12, HEX)}`,
  b64: (r, n) => r.str(n, B64),
};

function b64url(s) {
  const bytes = new TextEncoder().encode(s);
  let bin = ''; for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const FIRST = ['maya', 'arjun', 'sofia', 'liam', 'chen', 'priya', 'diego', 'amara', 'noah', 'yuki', 'omar', 'elena', 'kofi', 'ingrid', 'ravi', 'lucia'];
const LAST = ['patel', 'okafor', 'nguyen', 'garcia', 'kim', 'schmidt', 'haddad', 'rossi', 'mensah', 'ivanova', 'tanaka', 'silva'];
const DOMAINS = ['gmail.com', 'outlook.com', 'yahoo.com', 'proton.me', 'northbridge.edu', 'icloud.com', 'acmecorp.io'];

function person(r) {
  const f = r.pick(FIRST), l = r.pick(LAST);
  const user = r.pick([f + l[0], f[0] + l, f + '.' + l[0], f + r.int(1, 99)]);
  const email = r.pick([`${f}.${l}`, `${f}${l[0]}`, `${f[0]}${l}${r.int(1, 99)}`]) + '@' + r.pick(DOMAINS);
  const area = r.int(201, 989), ex = r.int(201, 989), num = r.str(4, DG);
  const phone = r.pick([`(${area}) ${ex}-${num}`, `${area}-${ex}-${num}`, `+1 ${area} ${ex} ${num}`, `${area}.${ex}.${num}`, `+44 20 7946 ${r.str(4, DG)}`, `+91 98${r.str(3, DG)} ${r.str(5, DG)}`]);
  return { f, l, user, email, phone, gh: f + l };
}

// A file under construction: lines plus labels (detector ids expected on each line).
class Doc {
  constructor(path) { this.path = path; this.lines = []; this.labels = []; }
  add(text, ...dets) { this.lines.push(text); for (const d of dets) this.labels.push({ path: this.path, detector: d, line: this.lines.length }); return this; }
  block(lines, det) { const start = this.lines.length + 1; this.lines.push(...lines); if (det) this.labels.push({ path: this.path, detector: det, line: start }); return this; }
  done() { return { path: this.path, content: this.lines.join('\n') + '\n', labels: this.labels }; }
}

// ---- file templates: each returns {path, content, labels} ----
const T = {};

T.env = (r, p, root) => {
  const name = r.pick(['.env', '.env.local', '.env.production']);
  const d = new Doc(`${root}/${name}`);
  d.labels.push({ path: d.path, detector: 'sensitive_file', line: 0 });
  d.add('# local settings');
  d.add('NODE_ENV=development');
  d.add(`DATABASE_URL=postgres://app:${fake.password(r).replace(/[#@!%^*$]/g, 'x')}@localhost:5432/app`, 'generic_secret');
  d.add(`DB_PASSWORD=${fake.password(r)}`, 'generic_secret');
  d.add(`STRIPE_SECRET_KEY=${fake.stripe(r)}`, 'stripe_key');
  d.add(`OPENAI_API_KEY=${fake.openai(r)}`, 'ai_api_key');
  if (r.chance(0.6)) d.add(`ANTHROPIC_API_KEY=${fake.anthropic(r)}`, 'ai_api_key');
  d.add(`JWT_SECRET=${r.str(32, AN)}`, 'generic_secret');
  d.add(`SLACK_WEBHOOK_URL=${fake.slackHook(r)}`, 'slack_token');
  d.add('LOG_LEVEL=info');
  d.add(`ADMIN_EMAIL=${p.email}`, 'email');
  d.add('FEATURE_FLAGS=beta,search');
  return d.done();
};

T.envExample = (r, p, root) => {
  const d = new Doc(`${root}/${r.pick(['.env.example', '.env.sample', '.env.template'])}`);
  d.add('# copy to .env and fill in');
  d.add('DATABASE_URL=postgres://user:password@localhost:5432/app');
  d.add('DB_PASSWORD=changeme');
  d.add('STRIPE_SECRET_KEY=sk_' + 'live_' + 'x'.repeat(24));
  d.add('OPENAI_API_KEY=sk-...');
  d.add('JWT_SECRET=<generate-a-long-random-string>');
  d.add('SLACK_WEBHOOK_URL=https://hooks.slack.com/services/XXX/YYY/ZZZ');
  d.add('ADMIN_EMAIL=admin@example.com');
  return d.done();
};

T.settingsPy = (r, p, root) => {
  const d = new Doc(`${root}/config/settings.py`);
  d.add('import os');
  d.add('');
  d.add('DEBUG = True');
  d.add(`SECRET_KEY = '${r.str(50, AN + '!@#%^&*(-_=+)')}'`, 'generic_secret');
  d.add(`AWS_ACCESS_KEY_ID = "${fake.awsKey(r)}"`, 'aws_access_key');
  d.add(`AWS_SECRET_ACCESS_KEY = "${fake.awsSecret(r)}"`, 'aws_secret_key');
  d.add('AWS_REGION = "us-east-1"');
  d.add('DATABASES = {');
  d.add("    'default': {'ENGINE': 'django.db.backends.postgresql', 'NAME': 'app',");
  d.add(`                'USER': 'app', 'PASSWORD': '${fake.password(r)}', 'HOST': 'localhost'}`, 'generic_secret');
  d.add('}');
  d.add('EMAIL_HOST_PASSWORD = os.environ.get("EMAIL_HOST_PASSWORD")');
  d.add('API_TOKEN = os.environ["API_TOKEN"]');
  d.add(`DEFAULT_FROM_EMAIL = "noreply@${r.pick(['example.com', 'example.org'])}"`);
  d.add(`MEDIA_ROOT = "/home/${p.user}/projects/app/media"`, 'home_path');
  d.add('STATIC_ROOT = os.path.join(BASE_DIR, "static")');
  d.add('PASSWORD_HASHERS = ["django.contrib.auth.hashers.Argon2PasswordHasher"]');
  return d.done();
};

T.clientJs = (r, p, root) => {
  const d = new Doc(`${root}/src/client.js`);
  d.add("import { Octokit } from '@octokit/rest';");
  d.add('');
  d.add('// TODO move to env before release');
  d.add(`const octokit = new Octokit({ auth: '${r.chance(0.7) ? fake.github(r) : fake.githubPat(r)}' });`, 'github_token');
  d.add(`const MAPS_KEY = "${fake.google(r)}";`, 'google_api_key');
  d.add('const apiKey = process.env.API_KEY;');
  d.add('const tokenCount = computeTokens(promptText);');
  d.add('const passwordInput = document.querySelector("#password");');
  d.add(`const authUrl = "https://accounts.${r.pick(['google', 'github', 'slack'])}.com/o/oauth2/auth";`);
  d.add('export async function listRepos(org) {');
  d.add('  const res = await octokit.repos.listForOrg({ org, per_page: 100 });');
  d.add('  return res.data.map((r) => r.full_name);');
  d.add('}');
  d.add(`const slack = new WebClient("${fake.slackToken(r)}");`, 'slack_token');
  d.add(`const requestId = "${fake.uuid(r)}";`);
  d.add(`const BUILD_SHA = "${fake.sha1(r)}";`);
  d.add("const logo = new URL('./img/logo@2x.png', import.meta.url);");
  return d.done();
};

T.appLog = (r, p, root, others) => {
  const d = new Doc(`${root}/logs/app.log`);
  const n = r.int(25, 45);
  let t = Date.UTC(2026, 10, r.int(1, 20), 9, 0, 0);
  for (let i = 0; i < n; i++) {
    t += r.int(50, 90000);
    const ts = new Date(t).toISOString();
    const u = r.pick(others);
    const k = r.int(0, 11);
    if (k === 0) d.add(`${ts} INFO  login ok user=${u.email} req=${fake.uuid(r)}`, 'email');
    else if (k === 1) d.add(`${ts} DEBUG GET /api/me Authorization: Bearer ${fake.jwt(r)}`, 'jwt');
    else if (k === 2) d.add(`${ts} WARN  sms retry to ${u.phone} attempt=${r.int(1, 3)}`, 'phone');
    else if (k === 3) d.add(`${ts} ERROR Traceback: File "/home/${p.user}/projects/app/worker.py", line ${r.int(10, 400)}`, 'home_path');
    else if (k === 4) d.add(`${ts} ERROR open failed: C:\\Users\\${p.user}\\AppData\\Local\\app\\cache.db`, 'home_path');
    else if (k === 5) d.add(`${ts} INFO  job ${fake.uuid(r)} took ${r.int(100, 99999)}ms at ${t} commit=${fake.sha1(r)}`);
    else if (k === 6) d.add(`${ts} INFO  ${r.int(1, 255)}.${r.int(0, 255)}.${r.int(0, 255)}.${r.int(1, 254)} - GET /health 200 ${r.int(1000000, 9999999)}`);
    else if (k === 7) d.add(`${ts} INFO  ci runner path=/home/runner/work/app/app build=${r.int(1000, 99999)}`);
    else if (k === 8) d.add(`${ts} DEBUG checksum sha256=${fake.sha256(r)} size=${r.int(10000, 9999999999)}`);
    else if (k === 9) d.add(`${ts} INFO  order ${r.int(100000, 999999)} total=${r.int(1, 999)}.${r.int(10, 99)} USD`);
    else if (k === 10) d.add(`${ts} INFO  container cwd=/home/node/app version=${r.int(1, 20)}.${r.int(0, 30)}.${r.int(0, 99)}`);
    else d.add(`${ts} INFO  heartbeat seq=${r.int(1e9, 9e9)} epoch_ms=${t}`);
  }
  return d.done();
};

T.notebook = (r, p, root) => {
  const d = new Doc(`${root}/notebooks/analysis.ipynb`);
  d.add('{');
  d.add(' "cells": [');
  d.add('  {"cell_type": "code", "execution_count": 1, "metadata": {}, "source": [');
  d.add('    "import openai\\n",');
  d.add(`    "openai.api_key = \\"${fake.openai(r)}\\"\\n",`, 'ai_api_key');
  d.add('    "df = load(\\"data.csv\\")"');
  d.add('   ], "outputs": [');
  d.add(`    {"name": "stdout", "output_type": "stream", "text": ["Loaded 1200 rows from /Users/${p.user}/Downloads/data.csv\\n"]},`, 'home_path');
  d.add(`    {"output_type": "display_data", "data": {"image/png": "iVBORw0KGgo${fake.b64(r, 900)}"}}`);
  d.add('   ]},');
  d.add('  {"cell_type": "markdown", "metadata": {}, "source": [');
  d.add('    "Questions? Email the course staff at staff@example.edu or see https://docs.example.com.\\n",');
  d.add('    "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor."');
  d.add('  ]}');
  d.add(' ],');
  d.add(` "metadata": {"kernelspec": {"name": "python3"}, "author": "${p.email}"},`, 'email');
  d.add(' "nbformat": 4, "nbformat_minor": 5');
  d.add('}');
  return d.done();
};

T.readme = (r, p, root) => {
  const d = new Doc(`${root}/README.md`);
  d.add(`# ${r.pick(['Weather bot', 'Study planner', 'Rover telemetry', 'Budget app'])}`);
  d.add('');
  d.add('Lorem ipsum dolor sit amet, consectetur adipiscing elit. Ut enim ad minim veniam.');
  d.add('');
  d.add('## Setup');
  d.add('```bash');
  d.add(`git clone ${r.pick(['https://github.com/acme/widget.git', 'git@github.com:acme/widget.git'])}`);
  d.add('cp .env.example .env');
  d.add('export AWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE');
  d.add('export AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY');
  d.add('export OPENAI_API_KEY=sk-your-key-here');
  d.add('```');
  d.add('Set `GOOGLE_API_KEY=YOUR_API_KEY` and keep it out of git.');
  d.add('Example token from jwt.io: `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c`');
  d.add('Files land in `/home/<user>/.config/app` (or `/Users/you/Library/App` on macOS, `C:\\Users\\%USERNAME%\\AppData` on Windows).');
  d.add('Support: support@example.com, user@example, or call 555-0100 (fictional).');
  d.add(`![logo](data:image/png;base64,iVBORw0KGgo${fake.b64(r, 400)})`);
  d.add(`Maintainer: ${p.f[0].toUpperCase() + p.f.slice(1)} (${p.email})`, 'email');
  d.add(`Build ${fake.sha1(r).slice(0, 7)} | id ${fake.uuid(r)} | released 2026-${r.int(10, 12)}-${r.int(10, 28)}`);
  return d.done();
};

T.lockfiles = (r, p, root) => {
  const k = r.int(0, 2);
  if (k === 0) {
    const d = new Doc(`${root}/package-lock.json`);
    d.add('{'); d.add('  "name": "app", "lockfileVersion": 3, "packages": {');
    for (let i = 0, n = r.int(8, 20); i < n; i++) {
      const pk = r.pick(['lodash', 'react', 'chalk', 'zod', 'ms', 'debug', 'axios', 'tslib']) + i;
      d.add(`    "node_modules/${pk}": {`);
      d.add(`      "version": "${r.int(0, 20)}.${r.int(0, 30)}.${r.int(0, 40)}",`);
      d.add(`      "resolved": "https://registry.npmjs.org/${pk}/-/${pk}-1.0.0.tgz",`);
      d.add(`      "integrity": "sha512-${fake.b64(r, 86)}=="`);
      d.add('    },');
    }
    d.add(`    "node_modules/private-utils": {"resolved": "git+ssh://git@github.com/acme/private-utils.git#${fake.sha1(r)}"}`);
    d.add('  }'); d.add('}');
    return d.done();
  }
  if (k === 1) {
    const d = new Doc(`${root}/Cargo.lock`);
    for (let i = 0, n = r.int(8, 20); i < n; i++) {
      d.add('[[package]]');
      d.add(`name = "${r.pick(['serde', 'tokio', 'rand', 'libc', 'syn'])}${i}"`);
      d.add(`version = "${r.int(0, 3)}.${r.int(0, 40)}.${r.int(0, 20)}"`);
      d.add('source = "registry+https://github.com/rust-lang/crates.io-index"');
      d.add(`checksum = "${fake.sha256(r)}"`);
      d.add('');
    }
    return d.done();
  }
  const d = new Doc(`${root}/poetry.lock`);
  for (let i = 0, n = r.int(6, 14); i < n; i++) {
    d.add('[[package]]');
    d.add(`name = "${r.pick(['numpy', 'requests', 'urllib3', 'idna'])}${i}"`);
    d.add(`version = "${r.int(1, 3)}.${r.int(0, 30)}.${r.int(0, 9)}"`);
    d.add(`files = [{file = "pkg-${i}.whl", hash = "sha256:${fake.sha256(r)}"}]`);
    d.add('');
  }
  return d.done();
};

T.gitConfig = (r, p, root) => {
  const d = new Doc(`${root}/.git/config`);
  d.add('[core]'); d.add('\trepositoryformatversion = 0'); d.add('\tfilemode = true');
  d.add('[remote "origin"]');
  const k = r.int(0, 2);
  if (k === 0) d.add(`\turl = git@github.com:${p.gh}/${r.pick(['homework3', 'capstone', 'dotfiles'])}.git`, 'git_remote');
  else if (k === 1) d.add(`\turl = https://${p.gh}@github.com/${p.gh}/capstone.git`, 'git_remote');
  else d.add(`\turl = https://${p.gh}:${fake.github(r)}@github.com/${p.gh}/capstone.git`, 'git_remote', 'github_token');
  d.add('\tfetch = +refs/heads/*:refs/remotes/origin/*');
  d.add('[user]');
  d.add(`\temail = ${p.email}`, 'email');
  d.add('[branch "main"]'); d.add('\tremote = origin');
  return d.done();
};

T.sshKey = (r, p, root) => {
  const name = r.pick(['id_rsa', 'id_ed25519', 'id_ecdsa']);
  const d = new Doc(`${root}/deploy/${name}`);
  d.labels.push({ path: d.path, detector: 'sensitive_file', line: 0 });
  d.block(fake.pem(r), 'private_key');
  const pub = new Doc(`${root}/deploy/${name}.pub`);
  pub.add(`ssh-ed25519 AAAAC3NzaC1lZDI1NTE5${fake.b64(r, 48)} ${p.user}@laptop`);
  return [d.done(), pub.done()];
};

T.history = (r, p, root) => {
  const name = r.pick(['.bash_history', '.zsh_history', '.python_history']);
  const d = new Doc(`${root}/${name}`);
  d.labels.push({ path: d.path, detector: 'sensitive_file', line: 0 });
  d.add('ls -la'); d.add('cd projects/app');
  d.add(`export AWS_ACCESS_KEY_ID=${fake.awsKey(r)}`, 'aws_access_key');
  d.add(`export AWS_SECRET_ACCESS_KEY=${fake.awsSecret(r)}`, 'aws_secret_key');
  d.add(`curl -H "Authorization: Bearer ${fake.jwt(r)}" https://api.internal/v1/me`, 'jwt');
  d.add(`mysql -u root --password=${fake.password(r).replace(/[!#$@%^*]/g, '')} app`, 'generic_secret');
  d.add('git log --oneline | head');
  d.add(`git checkout ${fake.sha1(r)}`);
  d.add('python manage.py runserver');
  return d.done();
};

T.yamlCi = (r, p, root) => {
  const d = new Doc(`${root}/.github/workflows/ci.yml`);
  d.add('name: ci'); d.add('on: [push]'); d.add('jobs:'); d.add('  test:'); d.add('    runs-on: ubuntu-latest');
  d.add('    env:');
  d.add('      DB_PASSWORD: ${{ secrets.DB_PASSWORD }}');
  d.add('      TOKEN_TYPE: bearer');
  d.add(`      GOOGLE_MAPS_KEY: ${fake.google(r)}`, 'google_api_key');
  d.add('    steps:'); d.add('      - uses: actions/checkout@v4');
  d.add(`      - uses: actions/cache@${fake.sha1(r)}`);
  d.add('      - run: npm test');
  return d.done();
};

T.fixturesPy = (r, p, root) => {
  const d = new Doc(`${root}/tests/test_payments.py`);
  d.add('import stripe'); d.add('');
  d.add(`stripe.api_key = "${fake.stripe(r)}"`, 'stripe_key');
  d.add(`TEST_USER = {"email": "${p.email}", "phone": "${p.phone}"}`, 'email', 'phone');
  d.add('FAKE_USER = {"email": "jane.doe@example.com", "phone": "555-0123"}');
  d.add(`ORDER_ID = "${fake.uuid(r)}"`);
  d.add('def test_charge():'); d.add('    assert charge(1000).status == "succeeded"');
  return d.done();
};

function jpegExif(r, gps, bigEndian) {
  // Minimal JPEG: SOI, APP1 Exif (IFD0 with Make + optional GPS IFD), EOI.
  const le = !bigEndian;
  const tiff = [];
  const u16 = (v) => le ? [v & 255, v >> 8] : [v >> 8, v & 255];
  const u32 = (v) => le ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24] : [v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255];
  const make = [...new TextEncoder().encode(r.pick(['Canon', 'Apple', 'Google', 'NIKON'])), 0];
  const ifd0Count = gps ? 2 : 1;
  const ifd0Off = 8, ifd0Size = 2 + ifd0Count * 12 + 4;
  const makeOff = ifd0Off + ifd0Size;
  const gpsOff = makeOff + make.length + (make.length % 2);
  tiff.push(...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8));
  tiff.push(...u16(ifd0Count));
  tiff.push(...u16(0x010f), ...u16(2), ...u32(make.length), ...u32(makeOff));
  if (gps) tiff.push(...u16(0x8825), ...u16(4), ...u32(1), ...u32(gpsOff));
  tiff.push(...u32(0));
  tiff.push(...make); if (make.length % 2) tiff.push(0);
  if (gps) {
    const n = 4, dataOff = gpsOff + 2 + n * 12 + 4;
    const lat = gps[0], lon = gps[1];
    const dms = (v) => { v = Math.abs(v); const dd = Math.floor(v), mm = Math.floor((v - dd) * 60), ss = Math.round(((v - dd) * 60 - mm) * 60 * 100); return [dd, 1, mm, 1, ss, 100]; };
    tiff.push(...u16(n));
    tiff.push(...u16(1), ...u16(2), ...u32(2), lat >= 0 ? 78 : 83, 0, 0, 0);
    tiff.push(...u16(2), ...u16(5), ...u32(3), ...u32(dataOff));
    tiff.push(...u16(3), ...u16(2), ...u32(2), lon >= 0 ? 69 : 87, 0, 0, 0);
    tiff.push(...u16(4), ...u16(5), ...u32(3), ...u32(dataOff + 24));
    tiff.push(...u32(0));
    for (const x of [...dms(lat), ...dms(lon)]) tiff.push(...u32(x));
  }
  const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  const len = exif.length + 2;
  const filler = []; for (let i = 0; i < r.int(200, 2000); i++) filler.push(r.int(0, 254));
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 255, ...exif, 0xff, 0xdb, 0, 4, 0, 0, ...filler, 0xff, 0xd9]);
}

T.photos = (r, p, root) => {
  const out = [];
  for (let i = 0, n = r.int(1, 3); i < n; i++) {
    const gps = r.chance(0.5) ? [r.int(-60, 60) + r.next(), r.int(-170, 170) + r.next()] : null;
    const path = `${root}/photos/IMG_${r.int(1000, 9999)}_${i}.jpg`;
    out.push({ path, content: jpegExif(r, gps, r.chance(0.5)), labels: gps ? [{ path, detector: 'exif_gps', line: 0 }] : [] });
  }
  return out;
};

T.changelog = (r, p, root) => {
  const d = new Doc(`${root}/CHANGELOG.md`);
  d.add('# Changelog');
  for (let i = 0, n = r.int(5, 12); i < n; i++) {
    d.add(`## ${r.int(0, 5)}.${r.int(0, 20)}.${r.int(0, 9)} (2026-${String(r.int(1, 12)).padStart(2, '0')}-${String(r.int(1, 28)).padStart(2, '0')})`);
    d.add(`- ${r.pick(['Fix', 'Add', 'Refactor'])} ${r.pick(['parser', 'login', 'cache'])} (${fake.sha1(r).slice(0, r.pick([7, 40]))})`);
    d.add(`- Bump dependency to ${r.int(1, 9)}.${r.int(0, 9)}.${r.int(10, 9999)} (#${r.int(100, 9999)})`);
  }
  d.add('Thanks to contributors via noreply@github.com and dependabot[bot].');
  return d.done();
};

T.netrc = (r, p, root) => {
  const d = new Doc(`${root}/.netrc`);
  d.labels.push({ path: d.path, detector: 'sensitive_file', line: 0 });
  d.add(`machine api.heroku.com login ${p.email} password ${r.str(36, HEX)}`, 'email', 'generic_secret');
  return d.done();
};

T.innocentNames = (r, p, root) => {
  const d = new Doc(`${root}/src/${r.pick(['history.ts', 'env.js', 'keys.md'])}`);
  d.add('export const historyLimit = 50;');
  d.add('// Retina assets: icon@2x.png icon@3x.png');
  d.add(`export const sessionKey = "ui-${r.pick(['theme', 'tab', 'sidebar'])}";`);
  return d.done();
};

const ORDER = ['env', 'envExample', 'settingsPy', 'clientJs', 'appLog', 'notebook', 'readme', 'lockfiles', 'gitConfig', 'sshKey', 'history', 'yamlCi', 'fixturesPy', 'photos', 'changelog', 'netrc', 'innocentNames'];

export function makeProject(r, root) {
  const p = person(r);
  const others = [p, person(r), person(r), person(r)];
  const files = [];
  for (const k of ORDER) {
    if (k !== 'readme' && k !== 'appLog' && !r.chance(0.75)) continue;
    const out = T[k](r, p, root, others);
    for (const f of [].concat(out)) files.push(f);
  }
  return files;
}

// Returns {files: [{path, content}], labels: [{path, detector, line}]}.
export function makeCorpus(seed = 1, nProjects = 40) {
  const r = rng(seed);
  const files = [];
  for (let i = 0; i < nProjects; i++) files.push(...makeProject(r, `p${String(i).padStart(3, '0')}`));
  return { files: files.map(({ path, content }) => ({ path, content })), labels: files.flatMap((f) => f.labels) };
}

// The bundled demo project for the "Try sample" button.
export function makeSample() {
  const r = rng(20261123);
  return makeProject(r, 'homework-project').map(({ path, content }) => ({ path, content }));
}

export const DETECTOR_IDS = ['aws_access_key', 'aws_secret_key', 'github_token', 'google_api_key', 'stripe_key', 'slack_token', 'ai_api_key', 'private_key', 'jwt', 'generic_secret', 'email', 'phone', 'home_path', 'git_remote', 'sensitive_file', 'exif_gps'];
