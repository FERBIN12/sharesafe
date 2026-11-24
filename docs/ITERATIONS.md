# How testing shaped ShareSafe

Every number below comes from a file in [`docs/runs/`](runs/), produced by `node tools/eval.mjs`.
The corpus (`src/corpus.js`) is fully synthetic: a seeded generator plants format-valid fake keys, emails, phone
numbers, home paths, git remotes and GPS photos into realistic project files, alongside bait that should NOT be
flagged (hashes, UUIDs, base64, lockfiles, CSS, `example.com` addresses, placeholder templates, public clone URLs).
Every planted leak is labeled with its file, detector and line, so precision and recall are exact counts.

Three splits:

| Split | Seed | Files | Labeled leaks | Role |
|---|---:|---:|---:|---|
| Dev | 1 | 619 | 1,805 | the only split we read error lists from while fixing |
| Held-out | 2 | 581 | 1,698 | same templates, different random values; scored, not inspected while tuning |
| Wild | 3 | 370 | 1,335 | 13 new file shapes written after v2 was frozen (docker-compose, tfvars, `.aws/credentials`, Spring properties, k8s Secret, contacts CSV, crash report, bug report, `.npmrc`, CSS, `package.json`, git log, HTML) |

## Summary

| Version | Dev P / R / F1 | Held-out P / R / F1 | Wild P / R / F1 | Source |
|---|---|---|---|---|
| v1 | 48.9% / 91.6% / 63.8% | 48.3% / 91.9% / 63.3% | (split did not exist yet) | [v1.json](runs/v1.json), [v1-eval.md](runs/v1-eval.md) |
| v2 | 100.0% / 100.0% / 100.0% | 100.0% / 99.9% / 99.9% | 96.1% / 99.9% / 98.0% | [v2.json](runs/v2.json), [v2-on-v3-corpus.md](runs/v2-on-v3-corpus.md) |
| v3 | 100.0% / 100.0% / 100.0% | 100.0% / 100.0% / 100.0% | 100.0% / 100.0% / 100.0% | [v3.json](runs/v3.json), [v3-eval.md](runs/v3-eval.md) |
| v3.1 | 100.0% / 100.0% / 100.0% | 100.0% / 100.0% / 100.0% | 100.0% / 100.0% / 100.0% | [v3.1.json](runs/v3.1.json), [v3.1-eval.md](runs/v3.1-eval.md) |

The v2 wild-split numbers were measured after the fact: the v2 engine (commit `14c60ea`) scored on the v3 corpus,
saved as [v2-on-v3-corpus.md](runs/v2-on-v3-corpus.md). That is the honest "before" for the v3 fixes.

## v1: the baseline (commit `ef2a7f1`)

Plain regexes, one per secret type, with an entropy floor for generic `password=...` assignments.
It found most leaks but cried wolf on about half of its alarms.

Dev split, detectors with errors (every other detector was already 100% / 100%):

| Detector | TP | FP | FN | Precision | Recall |
|---|---:|---:|---:|---:|---:|
| stripe_key | 62 | 32 | 0 | 66.0% | 100.0% |
| generic_secret | 119 | 511 | 101 | 18.9% | 54.1% |
| email | 315 | 319 | 0 | 49.7% | 100.0% |
| phone | 86 | 539 | 50 | 13.8% | 63.2% |
| home_path | 325 | 273 | 0 | 54.3% | 100.0% |
| git_remote | 29 | 19 | 0 | 60.4% | 100.0% |
| sensitive_file | 126 | 32 | 0 | 79.7% | 100.0% |
| **overall** | **1,654** | **1,725** | **151** | **48.9%** | **91.6%** |

Held-out showed the same pattern (1,561 TP, 1,673 FP, 137 FN).

## v2: what the dev-split error lists taught us (commit `14c60ea`)

| Error class in the v1 dev-split lists (what the v2 rule targets) | Fix in v2 |
|---|---|
| Template values (`your-api-key-here`, `<TOKEN>`, `${API_KEY}`, `xxxxx`, `changeme`) flagged as keys | One shared placeholder filter applied to every key detector |
| A Stripe key inside `SECRET_KEY=...` counted twice (stripe_key + generic_secret) | Nested-span priority: a generic finding inside a more specific one is dropped |
| `password = os.environ["DB_PASSWORD"]`, `token = getToken()`, `secret: true` flagged; quoted JSON keys and passwords in URLs and `.netrc` missed (generic_secret 18.9% P, 54.1% R) | Context-aware generic secrets: reject code references, calls, URLs, ALL_CAPS names and config words; add `"key": value`, `scheme://user:pass@host` and `.netrc` patterns |
| Version numbers, timestamps and IDs read as phone numbers; `+44` / `+91` numbers missed (phone 13.8% P, 63.2% R) | Digit boundaries on both sides, 10 to 15 digits, reserved 555-01xx range skipped, international format added |
| `/home/runner`, `/Users/Shared`, `C:\Users\%USERNAME%` reported as a person's username | Generic-user list and variable-prefix filter |
| `jane@example.com`, `noreply@github.com`, `icon@2x.png` reported as emails | Documentation domains, role addresses and image names excluded |
| `git@github.com:org/repo.git` in a README is a public clone URL, not the user's remote | scp-style remotes count only in `.git/config` or a `remote add` / `set-url` line |
| `.env.example` and `.env.template` flagged as sensitive files | Template suffixes excluded |

Result: dev 1,805 / 1,805 found, 0 false positives. Held-out: 0 false positives, 2 misses (generic_secret 180 TP, 2 FN).

## v3: the wild split (commit `a51c13c`)

Held-out scores can flatter you when it shares templates with dev, so v3 added 13 file shapes the v2 rules had never
seen. Scored with the frozen v2 engine, the wild split gave **54 false positives and 1 miss** (96.1% precision):

| Detector | v2 on wild | Cause | Fix in v3 |
|---|---|---|---|
| ai_api_key | 0 TP, 27 FP | CSS class `.sk-loading-spinner-container-wrapper-outer` matched `sk-` + 32 characters | Real key shapes only: 40+ alphanumerics with no hyphens (legacy keys are 48), or a known prefix (`sk-proj-`, `sk-ant-api03-`, ...), and mixed case |
| phone | 287 TP, 27 FP | SVG path data `L 123 456 7890` read as a US number | North American area codes and exchanges must start with 2 to 9 |
| generic_secret | 189 TP, 1 FN | `POSTGRES_PASSWORD=88x#uW...%DB%a9...` rejected because `%DB%` looked like a Windows `%VAR%` placeholder | `%VAR%` counts as a placeholder only when it is the whole value |

The same `%VAR%` rule was behind the 2 held-out misses in v2 (Django `SECRET_KEY` values containing `%...%`).
After v3: 0 false positives and 0 misses on all three splits (1,805 + 1,698 + 1,335 leaks).

## v3.1: found by the end-to-end test, not the eval

The Playwright run (`tools/e2e.py`) downloads the cleaned `.zip` from the sample project and scans it again through
the file picker; it must come back clean. On the first run it did not: "1 thing to fix". The redactor had turned
`C:\Users\amarar\AppData` into `C:\Users\[REDACTED-HOME-PATH]\AppData`, and the home-path detector then read
`[REDACTED-HOME-PATH]` as a username. v3.1 skips ShareSafe's own redaction tags, a unit test now locks it in
(`redacted output re-scans clean, including a Windows home path`), and the eval numbers are unchanged
([v3.1-eval.md](runs/v3.1-eval.md)).

## What these numbers do not prove

The corpus is synthetic and we wrote both the generator and the detectors, so 100% here is a regression floor, not a
claim about real-world accuracy. The wild split is our best guard against overfitting, and `tools/realworld.mjs`
exists to review every hit by hand on public source trees we did not write; no result from it is recorded yet.

Throughput, for scale: a 37.3 MB zip (50.0 MB uncompressed, 57,303 files) unzips and scans in 6.98 s in Node,
7.2 MB/s, on a laptop that was busy with other jobs ([bench-2026-11-23.txt](runs/bench-2026-11-23.txt)).
