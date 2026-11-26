## Inspiration
Students and developers share zips all the time: homework submissions, bug reports, "can you look at my project", a repo pushed for a job application. Those folders carry things nobody meant to send: a `.env` with a Stripe key, an OpenAI key pasted into a notebook cell, `C:\Users\<your-name>` in every log line, a `.git/config` with a token in the remote URL, shell history, and phone photos that still carry the GPS location of your home. Secret scanners exist, but they are command-line tools for people who already know they need one. I wanted a page anyone can open, drop a folder on, and understand in ten seconds.

## What it does
ShareSafe is a web page. Drop a file, a folder or a `.zip` (or click "Try a sample project") and it:
- **Finds 16 kinds of leaks:** AWS access and secret keys, GitHub tokens, Google API keys, Stripe keys, Slack tokens and webhooks, OpenAI / Anthropic keys, private key blocks, JWTs, passwords and secrets in config, URLs and `.netrc`, emails, phone numbers (US and international), home-folder usernames (`/home/x`, `/Users/x`, `C:\Users\x`), git remotes with credentials, never-share files (`.env`, `id_rsa`, shell history, `.netrc`, `credentials`) and EXIF GPS in JPEG photos.
- **Shows findings grouped by file** with severity (high, medium, low), detector, line number and a masked preview of the line. At most the first 4 and last 2 characters of a secret show; the full value is never put on screen. A severity filter narrows the list.
- **Knows a leak from a template:** `your-api-key-here`, `${API_KEY}`, `<TOKEN>`, `example.com` addresses, `/home/runner`, public clone URLs and the published AWS-docs and jwt.io sample values are not reported as leaks.
- **Cleans for you:** "Download cleaned copy" per text file, or "Download cleaned .zip": findings replaced with tags like `[REDACTED-AWS-ACCESS-KEY]`, EXIF stripped from photos, never-share files left out, and a `SHARESAFE_REPORT.txt` listing every change with masked values.
- **Private by construction:** a static page with no server code. Its Content-Security-Policy sets `connect-src 'none'`, so the browser itself blocks any network request the page could make.

In the demo video (recorded on the live GitHub Pages site), the sample project gives "33 things to fix before you share this" (14 high, 8 medium, 11 low across 9 of 13 files). The cleaned zip has 10 entries (4 files redacted, 1 photo stripped, 4 never-share files left out, plus the report), and scanning that zip again through the same file picker gives "Nothing sensitive found". The whole session made 10 requests, all to the page's own host.

## How we built it
- Plain JavaScript, HTML and CSS, **no runtime libraries** and no build step. Hosted as static files on GitHub Pages.
- `src/` is a detection engine shared by the page and the tests: `detectors.js` (the 16 detectors plus a shared placeholder filter and nested-span priority), `scan.js` (scan, mask, redact), `zip.js` (zip reading, stored and deflate, using the browser's built-in `DecompressionStream`), `zipwrite.js` (the cleaned zip), `exif.js` (EXIF GPS read and strip, both byte orders).
- Folder scans skip `node_modules`, virtualenvs and the git object store, but keep `.git/config`.
- `src/corpus.js` generates the labeled test corpus; `tools/eval.mjs` scores it; `tools/e2e.py` drives the real page in headless Chromium with Playwright.
- **ShareSafe was built with Claude Code (an AI coding agent by Anthropic), run by Ferbin Richard as his hackathon agent.** The demo video was recorded with Playwright driving the live page (captions only, no voice).

## Testing and iteration
Testing drove the build. Every number below comes from `docs/runs/` (produced by `node tools/eval.mjs`) and is written up in `docs/ITERATIONS.md`.

The corpus is fully synthetic: a seeded generator plants format-valid fake keys, emails, phone numbers, home paths, git remotes and GPS photos into realistic project files, next to bait that should NOT be flagged (hashes, UUIDs, base64, lockfiles, CSS, `example.com` addresses, placeholder templates, public clone URLs). Three splits, 1,570 files and 4,838 labeled leaks in total:
- **Dev** (619 files, 1,805 leaks): the only split whose error lists we read while fixing.
- **Held-out** (581 files, 1,698 leaks): same templates, different random values; scored, not inspected.
- **Wild** (370 files, 1,335 leaks): 13 new file shapes (docker-compose, tfvars, `.aws/credentials`, k8s Secret, contacts CSV, crash report, CSS, git log, HTML and more) written after v2 was frozen.

| Version | Dev P / R | Held-out P / R | Wild P / R |
|---|---|---|---|
| v1 | 48.9% / 91.6% | 48.3% / 91.9% | (split did not exist yet) |
| v2 | 100.0% / 100.0% | 100.0% / 99.9% | 96.1% / 99.9% |
| v3 | 100.0% / 100.0% | 100.0% / 100.0% | 100.0% / 100.0% |
| v3.1 | 100.0% / 100.0% | 100.0% / 100.0% | 100.0% / 100.0% |

- **v1** (plain regexes) caught most leaks but cried wolf on about half its alarms: 1,654 true positives, 1,725 false positives, 151 misses on dev. Worst offenders: phone numbers (13.8% precision; version numbers and timestamps read as phones) and generic secrets (18.9% precision; `password = os.environ["DB_PASSWORD"]` flagged).
- **v2** fixed each error class the dev lists exposed: one shared placeholder filter, nested-span priority (no double count of a Stripe key inside `SECRET_KEY=`), context-aware generic secrets, digit boundaries and international format for phones, a generic-user list for home paths, documentation domains for emails, scp-style remotes only in `.git/config`. Result: 0 false positives on dev and held-out, 2 held-out misses.
- **v3:** held-out can flatter you when it shares templates with dev, so we added the wild split. Scored with the frozen v2 engine it gave **54 false positives and 1 miss** (96.1% precision): 27 from a CSS class `.sk-loading-spinner-...` read as an OpenAI key, 27 from SVG path data `L 123 456 7890` read as US phone numbers, and 1 miss where `%DB%` inside a real password looked like a Windows `%VAR%` placeholder. The same `%VAR%` rule caused the 2 held-out misses. After v3: 0 false positives and 0 misses on all three splits.
- **v3.1 came from the end-to-end test, not the eval.** The Playwright run downloads the cleaned zip and scans it again; on its first run it said "1 thing to fix". The redactor had turned `C:\Users\<name>\AppData` into `C:\Users\[REDACTED-HOME-PATH]\AppData`, and the home-path detector read the tag as a username. v3.1 skips ShareSafe's own tags, a unit test locks it in, and the eval numbers did not change.
- **Unit tests:** 65 / 65 pass (`node --test tests/*.test.js`): a true positive and a false-positive bait case for each detector, the placeholder filter, nested findings, masking, redaction, zip reading (stored, deflate, encrypted entries), the zip writer, EXIF GPS in both byte orders, and EXIF stripping.
- **End-to-end:** `tools/e2e.py` against the live GitHub Pages URL passes all 14 checks, including: no full secret value anywhere on the page, the High filter shows only high findings, never-share files left out of the cleaned zip, the cleaned zip re-scans clean, zero requests outside the page's host, no console errors.
- **Throughput:** a 37.3 MB zip (50.0 MB uncompressed, 57,303 files) unzips and scans in 6.98 s in Node, 7.2 MB/s, on a laptop busy with other jobs.

Honest limit: the corpus is synthetic and written by the same author as the detectors, so 100% on it is a regression floor, not a real-world accuracy claim. ShareSafe is a careful second pair of eyes, not a guarantee.

## Challenges we ran into
- **False alarms, not misses, were the real problem.** v1 already found 91.6% of leaks but half its alarms were wrong, and a tool that cries wolf gets ignored. Most of v2 was teaching detectors context: a code reference is not a password, `jane@example.com` is not a person, `/home/runner` is not a username.
- **Overfitting to our own templates.** v2 scored 100% on dev and nearly 100% on held-out, then the wild split showed 54 false positives from file shapes it had never seen (CSS, SVG). Writing the wild split after freezing the rules was the most useful thing we did.
- **Showing a secret without showing it.** The page has to tell you which line leaks without putting the full key on screen, so every finding is masked, and the end-to-end test checks the rendered page for every full value.
- **The cleaner tripping the scanner.** Our own redaction tag was re-detected as a username; only an end-to-end "clean, then re-scan" loop caught it.

## Accomplishments that we're proud of
- 0 false positives and 0 misses on all three corpus splits (1,805 + 1,698 + 1,335 labeled leaks), including 13 file shapes written after the rules were frozen, with every step from 48.9% precision logged.
- A cleaned zip that re-scans clean, checked automatically on the live site.
- Privacy enforced by the browser (`connect-src 'none'`), not just promised, and verified: zero requests outside the page's host.
- No runtime libraries, nothing to install: a static page that works with Wi-Fi off once loaded.

## What we learned
A held-out split that shares templates with dev mostly tells you that you did not break anything; a split built from new file shapes tells you whether the rules generalize. Precision matters as much as recall for a tool people must trust. And an end-to-end round trip (scan, clean, re-scan) finds bugs that per-detector metrics never will.

## What's next
- Run `tools/realworld.mjs` on public source trees we did not write and review every hit by hand, then record real-world precision.
- Measure browser-side throughput on large zips in Chromium.
- More file types: PDF and Office metadata (author names), PNG metadata, and notebook outputs.
- A drag-and-drop browser extension for upload forms, still fully on device.

## Built with
- JavaScript
- HTML5
- CSS3
- DecompressionStream (Compression Streams API)
- Node.js (node:test)
- Python
- Playwright
- Chromium
- GitHub Pages
- Claude Code

## Links
- Live app: https://ferbin12.github.io/sharesafe/
- Code (MIT): https://github.com/FERBIN12/sharesafe
- Iteration log: https://github.com/FERBIN12/sharesafe/blob/main/docs/ITERATIONS.md

## How this was built (AI disclosure)
Built with Claude Code running as Ferbin's hackathon agent: Ferbin set the goal and the ground rules; Claude Code picked the idea, wrote the code, and checked every number by running it.
