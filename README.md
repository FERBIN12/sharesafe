# ShareSafe

**Look inside before you hit send.** Drop a file, a folder or a `.zip` into a web page and see every API key,
password, email address, phone number, home-folder username, git remote and photo GPS location hiding inside it,
then download a cleaned copy. It runs 100% on your device: nothing is uploaded.

![ShareSafe results for the sample project](docs/screenshots/2-results.png)

## The problem

Students and developers share zips all the time: homework submissions, bug reports, "can you look at my project",
a repo pushed to GitHub for a job application. Those folders carry things nobody meant to send: a `.env` with a
Stripe key, an OpenAI key pasted into a notebook cell, `C:\Users\<your-name>` in every log line, a `.git/config`
with a token in the remote URL, shell history, and phone photos that still carry the GPS location of your home.
Existing secret scanners are command-line tools for people who already know they need one. ShareSafe is a page
you can open, drop a folder on, and understand in ten seconds.

## What it does

- **Finds 16 kinds of leaks:** AWS access and secret keys, GitHub tokens, Google API keys, Stripe keys, Slack tokens
  and webhooks, OpenAI / Anthropic keys, private key blocks, JWTs, passwords and secrets in config, URLs and
  `.netrc`, emails, phone numbers (US and international), home-folder usernames (`/home/x`, `/Users/x`,
  `C:\Users\x`), git remotes with credentials, never-share files (`.env`, `id_rsa`, shell history, `.netrc`,
  `credentials`) and EXIF GPS in JPEG photos.
- **Reads files, folders and zips** (stored and deflate, using the browser's built-in `DecompressionStream`).
  Skips `node_modules`, virtualenvs and the git object store, keeps `.git/config`.
- **Shows findings grouped by file** with severity, detector, line number and a masked preview of the line.
  Every secret on the line is masked (at most the first 4 and last 2 characters show); the full value is never
  put on the screen.
- **Knows the difference between a leak and a template:** `your-api-key-here`, `${API_KEY}`, `<TOKEN>`,
  `example.com` addresses, `/home/runner`, public clone URLs and the jwt.io sample token are not reported as leaks.
- **Cleans for you:** "Download cleaned copy" per text file, or "Download cleaned .zip" for everything: findings
  replaced with tags like `[REDACTED-AWS-ACCESS-KEY]`, EXIF stripped from photos, never-share files left out, and a
  `SHARESAFE_REPORT.txt` listing every change (with masked values).
- **Private by construction:** a static page with no server code. Its Content-Security-Policy sets
  `connect-src 'none'`, so the browser itself blocks any network request the page could make. The end-to-end test
  checks that a full scan makes zero requests beyond loading the page.
- **"Try a sample project"** scans a generated, fully fake project, so you can see it work without your own files.

## Run it

```sh
git clone https://github.com/FERBIN12/sharesafe && cd sharesafe
python3 -m http.server 8000          # then open http://localhost:8000/web/
node --test tests/*.test.js          # unit tests (Node 18+, no npm install)
```

There is nothing to build and no dependency to install. Any static file server works; GitHub Pages serves the repo
root and `index.html` forwards to `web/`.

## How it was tested

Testing drove the build; the numbers are the point of this entry.

- **Measured detection on a labeled corpus.** `src/corpus.js` generates synthetic projects with planted,
  format-valid fake secrets plus false-positive bait (hashes, UUIDs, base64, lockfiles, CSS, docs). Three splits:
  dev, held-out, and a "wild" split of 13 file shapes written after the rules were frozen. 1,570 files and 4,838
  labeled leaks in total. `node tools/eval.mjs` reports precision and recall per detector:
  [docs/eval.md](docs/eval.md).
- **Iteration log.** v1 caught 91.6% of leaks with 48.9% precision; v2 and v3 fixed each error class the lists
  exposed, and the wild split caught 54 false positives v2 had never been tuned against. Every step, with numbers:
  [docs/ITERATIONS.md](docs/ITERATIONS.md).
- **Unit tests** (`node --test tests/*.test.js`, 65 tests): a true positive and a false-positive bait case for each
  detector, the placeholder filter, nested findings, masking, redaction, zip reading (stored, deflate, encrypted
  entries), the zip writer, EXIF GPS in both byte orders, and EXIF stripping.
- **End-to-end test** (`python tools/e2e.py`, Playwright + headless Chromium): opens the page, runs the sample,
  checks that findings render and no full secret appears anywhere on the page, downloads the cleaned zip, scans
  that zip again through the file picker and requires it to come back clean, and asserts zero requests outside the
  local server. Its first run found a real bug (the redactor's own `[REDACTED-HOME-PATH]` tag was re-detected as
  a username); the fix is v3.1.
- **Throughput:** a 37.3 MB zip (50.0 MB uncompressed, 57,303 files) scans in 6.98 s in Node, 7.2 MB/s
  (`node tools/bench.mjs`).

Honest limits: the corpus is synthetic and written by the same author as the detectors, so 100% on it is a
regression floor, not a real-world accuracy claim. ShareSafe is a careful second pair of eyes, not a guarantee.

## Project layout

```
web/            the app (index.html, app.js, style.css)
src/            detection engine shared by the app and the tests
                detectors.js, scan.js (scan, mask, redact), zip.js, zipwrite.js, exif.js, corpus.js
tests/          node:test unit tests
tools/          eval.mjs (precision/recall), e2e.py (Playwright), bench.mjs, realworld.mjs, zipwrite.mjs
docs/           eval.md, ITERATIONS.md, runs/ (every eval run), screenshots/
```

## Credits

- No runtime libraries. Zip reading uses the browser's `DecompressionStream`; everything else is plain JavaScript.
- Tests use Node.js's built-in `node:test` runner. The end-to-end test uses [Playwright](https://playwright.dev)
  for Python (Apache-2.0) with Chromium, and Python's built-in `http.server`.
- Known documentation examples recognized as "not a leak" (the AWS docs sample key pair and the jwt.io sample
  token) are the public values those vendors publish for tutorials.
- All secrets in the corpus and tests are generated at run time by a seeded random generator; none is real.

## How this was built

Built with Claude Code running as Ferbin's hackathon agent: Ferbin set the goal and the ground rules; Claude Code picked the idea, wrote the code, and checked every number by running it.

## License

MIT, see [LICENSE](LICENSE). Author: Ferbin Richard.
