// Detector definitions. Pure: no DOM, no network. Shared by the web app and Node tests.
// Each text detector has a global regex; `pick(m)` returns the [start, end) of the secret inside the match.

export function entropy(s) {
  const c = new Map();
  for (const ch of s) c.set(ch, (c.get(ch) || 0) + 1);
  let h = 0;
  for (const n of c.values()) { const p = n / s.length; h -= p * Math.log2(p); }
  return h;
}

// Strings published in vendor docs; reported as "known example" and never counted as leaks.
export const KNOWN_EXAMPLES = new Set([
  'AKIAIOSFODNN7EXAMPLE',
  'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIiwiaWF0IjoxNTE2MjM5MDIyfQ.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c',
]);

const g = (src, flags = 'g') => new RegExp(src, flags);

// v2: placeholder text that docs and templates put where a real value would go.
export const PLACEHOLDER = /x{5,}|X{5,}|\*{4,}|\.{3}|0{8,}|<[^>]*>|\$\{|\{\{|^%[A-Za-z_]+%$|\byour|example|changeme|placeholder|dummy|redacted|replace[_-]?me|insert[_-]|\btodo\b/i;
const notPlaceholder = (v) => !PLACEHOLDER.test(v);

// v2: generic secret values that are really code, references or config words, not secrets.
const CODE_REF = /^(?:os\.|process\.env|env\[|getenv|secrets\.|config\.|settings\.|self\.|this\.|document\.|window\.|req\.|request\.|import\b|require\b)/i;
function plausibleSecret(v) {
  if (!notPlaceholder(v) || CODE_REF.test(v) || /^[\w.$]+\(.*\)$/.test(v) || /^https?:\/\//i.test(v)) return false;
  if (/^[A-Z][A-Z0-9_]+$/.test(v) || /^(?:true|false|null|none|nil|undefined|password|secret)$/i.test(v)) return false;
  const letters = /[A-Za-z]/.test(v), digits = /\d/.test(v), sym = /[^A-Za-z0-9]/.test(v);
  return (letters && (digits || sym)) || (/[a-z]/.test(v) && /[A-Z]/.test(v) && v.length >= 12) || entropy(v) >= 3.5;
}

const GENERIC_USERS = new Set(['user', 'username', 'runner', 'node', 'root', 'ubuntu', 'ec2-user', 'vagrant', 'you', 'me', 'yourname', 'your-name', 'name', 'shared', 'public', 'default', 'all users', 'guest', 'admin', 'jenkins', 'circleci', 'travis', 'linuxbrew', 'docker', 'app', 'www-data', 'nobody', 'runneradmin']);
const DOC_DOMAIN = /(?:^|\.)(?:example\.(?:com|org|net|edu)|example|test|invalid|localhost|local)$/i;
const FILE_TLD = /\.(?:png|jpe?g|gif|svg|webp|ico|bmp|tiff?)$/i;

export const DETECTORS = [
  { id: 'aws_access_key', label: 'AWS access key ID', severity: 'high',
    re: g('\\b(?:AKIA|ASIA)[0-9A-Z]{16}\\b'), keep: notPlaceholder },
  { id: 'aws_secret_key', label: 'AWS secret access key', severity: 'high',
    re: g('(?:aws_secret_access_key|aws_secret_key|secret_access_key)["\']?\\s*[:=]\\s*["\']?([A-Za-z0-9/+]{40})(?![A-Za-z0-9/+])', 'gi'), group: 1, keep: notPlaceholder },
  { id: 'github_token', label: 'GitHub token', severity: 'high',
    re: g('\\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{82})\\b'), keep: notPlaceholder },
  { id: 'google_api_key', label: 'Google API key', severity: 'high',
    re: g('\\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])'), keep: notPlaceholder },
  { id: 'stripe_key', label: 'Stripe secret key', severity: 'high',
    re: g('\\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{24,99}\\b'), keep: notPlaceholder },
  { id: 'slack_token', label: 'Slack token / webhook', severity: 'high',
    re: g('\\bxox[abposr]-[0-9A-Za-z-]{10,120}|https://hooks\\.slack\\.com/services/T[A-Z0-9]+/B[A-Z0-9]+/[A-Za-z0-9]+'), keep: notPlaceholder },
  { id: 'ai_api_key', label: 'OpenAI / Anthropic API key', severity: 'high',
    // v3: legacy keys are 48 alphanumerics with no hyphens; newer ones carry a known prefix. A CSS class like
    // sk-loading-spinner-container-... used to match. Keys are random, so they mix upper and lower case.
    re: g('\\bsk-(?:ant-(?:api|admin)\\d{2}-[A-Za-z0-9_-]{80,}|(?:proj|svcacct|admin)-[A-Za-z0-9_-]{40,}|[A-Za-z0-9]{40,})(?![A-Za-z0-9_-])'),
    keep: (v) => notPlaceholder(v) && /[A-Z]/.test(v) && /[a-z]/.test(v) },
  { id: 'private_key', label: 'Private key block', severity: 'high',
    re: g('-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----[\\s\\S]*?(?:-----END (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----|$)') },
  { id: 'jwt', label: 'JSON Web Token', severity: 'medium',
    re: g('\\beyJ[A-Za-z0-9_-]{8,}\\.eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}'), keep: notPlaceholder },
  { id: 'generic_secret', label: 'Password / secret assignment', severity: 'high',
    re: g('\\b\\w*(?:password|passwd|pwd|secret|token|api_?key|auth(?!or))\\w*["\']?\\s*[:=]\\s*["\']?([^\\s"\',;]{8,})', 'gi'), group: 1,
    keep: plausibleSecret },
  { id: 'generic_secret', label: 'Password in URL', severity: 'high',
    re: g('[a-z][a-z0-9+.-]*://[^\\s:/@]+:([^\\s:/@]{6,})@', 'gi'), group: 1, keep: plausibleSecret },
  { id: 'generic_secret', label: 'Password in .netrc', severity: 'high',
    re: g('\\bpassword\\s+(\\S{6,})'), group: 1, keep: (v, c) => /(?:^|[\/])[._]netrc$/.test(c.path) && plausibleSecret(v) },
  { id: 'email', label: 'Email address', severity: 'low',
    re: g('\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b'),
    keep: (v) => { const [local, domain] = v.split('@'); return !DOC_DOMAIN.test(domain) && !FILE_TLD.test(v) && !/^(?:no-?reply|git|example|user|test)$/i.test(local); } },
  { id: 'phone', label: 'Phone number', severity: 'low',
    re: g('(?<![\\w.+/-])(?:(?:\\+1[\\s.-]?)?(?:\\(\\d{3}\\)\\s?|\\d{3}[\\s.-])\\d{3}[\\s.-]\\d{4}|\\+[2-9]\\d{0,2}(?:[\\s.-]?\\d{1,5}){2,5})(?![\\w-]|\\.\\d)'),
    // v3: NANP area codes and exchanges start with 2-9 (SVG path "123 456 7890" is not a phone).
    keep: (v) => { const n = v.replace(/\D/g, '').length; if (n < 10 || n > 15 || /555[\s.-]?01\d\d$/.test(v)) return false;
      if (v.startsWith('+') && !/^\+1[\s.-]?\(?\d/.test(v)) return true;
      const d = v.replace(/\D/g, '').slice(-10); return /^[2-9]\d\d[2-9]/.test(d); } },
  { id: 'home_path', label: 'Home folder path (username)', severity: 'low',
    re: g('(?:/home/|/Users/)([A-Za-z0-9._-]+)|[A-Za-z]:\\\\{1,2}Users\\\\{1,2}([^\\\\/\\s"\']+)', 'g'), group: [1, 2],
    keep: (v) => !GENERIC_USERS.has(v.toLowerCase()) && !/^[%$<{~*]/.test(v) },
  { id: 'git_remote', label: 'Git remote with username', severity: 'medium',
    re: g('https?://[^\\s/@:]+(?::[^\\s/@]+)?@[\\w.-]+/[^\\s"\']+|\\bgit@[\\w.-]+:[\\w.-]+/[\\w.-]+'),
    // v2: an scp-style remote is the user's own only in git config / "remote add"; in READMEs it is a public clone URL.
    keep: (v, c) => v.startsWith('git@') ? (/\.git[\/]config$/.test(c.path) || /^\s*url\s*=|remote\s+(?:add|set-url)/.test(c.lineText)) : !/^https?:\/\/git[:@]/.test(v) },
];

export const FILE_DETECTORS = [
  { id: 'sensitive_file', label: 'Sensitive file name', severity: 'medium' },
  { id: 'exif_gps', label: 'Photo GPS location (EXIF)', severity: 'medium' },
];

export const ALL = Object.fromEntries([...DETECTORS, ...FILE_DETECTORS].map((d) => [d.id, d]));

const SENSITIVE_NAMES = /^(?:\.env(?:\..+)?|id_rsa|id_dsa|id_ecdsa|id_ed25519|\.bash_history|\.zsh_history|\.python_history|\.psql_history|\.mysql_history|\.node_repl_history|\.netrc|\.pgpass|credentials)$/;

export function sensitiveFileName(path) {
  const base = path.split(/[\\/]/).pop();
  return SENSITIVE_NAMES.test(base) && !/\.(?:example|sample|template|dist|defaults?|tpl)$/i.test(base);
}
