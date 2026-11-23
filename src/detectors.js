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

export const DETECTORS = [
  { id: 'aws_access_key', label: 'AWS access key ID', severity: 'high',
    re: g('\\b(?:AKIA|ASIA)[0-9A-Z]{16}\\b') },
  { id: 'aws_secret_key', label: 'AWS secret access key', severity: 'high',
    re: g('(?:aws_secret_access_key|aws_secret_key|secret_access_key)["\']?\\s*[:=]\\s*["\']?([A-Za-z0-9/+]{40})(?![A-Za-z0-9/+])', 'gi'), group: 1 },
  { id: 'github_token', label: 'GitHub token', severity: 'high',
    re: g('\\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{82})\\b') },
  { id: 'google_api_key', label: 'Google API key', severity: 'high',
    re: g('\\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])') },
  { id: 'stripe_key', label: 'Stripe secret key', severity: 'high',
    re: g('\\b(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{24,99}\\b') },
  { id: 'slack_token', label: 'Slack token / webhook', severity: 'high',
    re: g('\\bxox[abposr]-[0-9A-Za-z-]{10,120}|https://hooks\\.slack\\.com/services/T[A-Z0-9]+/B[A-Z0-9]+/[A-Za-z0-9]+') },
  { id: 'ai_api_key', label: 'OpenAI / Anthropic API key', severity: 'high',
    re: g('\\bsk-(?:ant-[a-z]+\\d*-)?(?:proj-)?[A-Za-z0-9_-]{32,}') },
  { id: 'private_key', label: 'Private key block', severity: 'high',
    re: g('-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----[\\s\\S]*?(?:-----END (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----|$)') },
  { id: 'jwt', label: 'JSON Web Token', severity: 'medium',
    re: g('\\beyJ[A-Za-z0-9_-]{8,}\\.eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}') },
  { id: 'generic_secret', label: 'Password / secret assignment', severity: 'high',
    re: g('\\b\\w*(?:password|passwd|pwd|secret|token|api_?key|auth)\\w*\\s*[:=]\\s*["\']?([^\\s"\',;]{8,})', 'gi'), group: 1,
    keep: (v) => entropy(v) >= 3.0 },
  { id: 'email', label: 'Email address', severity: 'low',
    re: g('\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b') },
  { id: 'phone', label: 'Phone number', severity: 'low',
    re: g('(?:\\+?1[\\s.-]?)?\\(?\\d{3}\\)?[\\s.-]?\\d{3}[\\s.-]?\\d{4}\\b') },
  { id: 'home_path', label: 'Home folder path (username)', severity: 'low',
    re: g('(?:/home/|/Users/)([A-Za-z0-9._-]+)|[A-Za-z]:\\\\{1,2}Users\\\\{1,2}([^\\\\/\\s"\']+)', 'g'), group: [1, 2] },
  { id: 'git_remote', label: 'Git remote with username', severity: 'medium',
    re: g('https?://[^\\s/@:]+(?::[^\\s/@]+)?@[\\w.-]+/[^\\s"\']+|\\bgit@[\\w.-]+:[\\w.-]+/[\\w.-]+') },
];

export const FILE_DETECTORS = [
  { id: 'sensitive_file', label: 'Sensitive file name', severity: 'medium' },
  { id: 'exif_gps', label: 'Photo GPS location (EXIF)', severity: 'medium' },
];

export const ALL = Object.fromEntries([...DETECTORS, ...FILE_DETECTORS].map((d) => [d.id, d]));

const SENSITIVE_NAMES = /^(?:\.env(?:\..+)?|id_rsa|id_dsa|id_ecdsa|id_ed25519|\.bash_history|\.zsh_history|\.python_history|\.psql_history|\.mysql_history|\.node_repl_history|\.netrc|\.pgpass|credentials)$/;

export function sensitiveFileName(path) {
  const base = path.split(/[\\/]/).pop();
  return SENSITIVE_NAMES.test(base);
}
