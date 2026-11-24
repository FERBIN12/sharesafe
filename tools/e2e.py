"""End-to-end check of the static page in headless Chromium.

Serves the repo root, opens /web/, clicks "Try a sample project", checks findings render with no full
secret in the page, downloads the cleaned .zip, re-scans that zip through the file picker (must come
back clean), confirms the page made zero requests to anything but the local server, and saves
screenshots to docs/screenshots/.

Usage: python tools/e2e.py [base_url]   (default: serves the repo itself; or pass e.g. http://127.0.0.1:8000
after `python3 -m http.server 8000` in the repo root; needs: pip install playwright && playwright install chromium)
"""
import functools, http.server, io, os, socketserver, sys, threading, zipfile
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.path.join(ROOT, "docs", "screenshots")
fails = []


def check(ok, msg):
    print(("PASS " if ok else "FAIL ") + msg)
    if not ok:
        fails.append(msg)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def main():
    os.makedirs(SHOTS, exist_ok=True)
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.TCPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=ROOT))
    port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else f"http://127.0.0.1:{port}"

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--mute-audio"])
        ctx = browser.new_context(viewport={"width": 1280, "height": 860}, device_scale_factor=1, accept_downloads=True)
        page = ctx.new_page()
        requests, errors = [], []
        page.on("request", lambda r: requests.append(r.url))
        page.on("console", lambda m: m.type == "error" and errors.append(m.text))
        page.on("pageerror", lambda e: errors.append(str(e)))

        page.goto(base + "/", wait_until="networkidle")  # root redirects to web/
        page.wait_for_url("**/web/")
        check("On device only" in page.inner_text(".top"), "landing shows the on-device badge")
        check("connect-src 'none'" in page.inner_text(".privacy"), "landing states the no-network policy")
        page.screenshot(path=os.path.join(SHOTS, "1-landing.png"))

        page.click("#sample")
        page.wait_for_selector(".file .finding")
        n_files = page.locator(".file").count()
        n_find = page.locator(".finding:not(.example)").count()
        verdict = page.inner_text("#verdict")
        high = int(page.inner_text(".stat.high dd"))
        print(f"     sample: {n_files} flagged files, {n_find} findings rendered, verdict: {verdict!r}, high={high}")
        check(n_files >= 8 and n_find >= 20, "sample findings render grouped by file")
        check(high > 0 and "to fix" in verdict, "summary counts and verdict shown")
        check(page.locator(".finding .line").first.inner_text().startswith(("line", "whole")), "line numbers shown")

        # No full secret value may appear anywhere in the rendered page.
        leaked = page.evaluate("""async () => {
          const { makeSample } = await import('../src/corpus.js');
          const { scanFile } = await import('../src/scan.js');
          const enc = new TextEncoder(), body = document.body.innerText, out = [];
          for (const f of makeSample()) {
            const r = scanFile(f.path, typeof f.content === 'string' ? enc.encode(f.content) : f.content);
            for (const x of r.findings) if (x.start >= 0 && !x.example && x.value.length >= 8 && body.includes(x.value)) out.push(x.detector);
          }
          return out;
        }""")
        check(leaked == [], f"no full secret value visible on the page (leaked: {leaked})")

        # Severity filter.
        page.click(".chip[data-sev=high]")
        sevs = set(page.locator(".finding .sev").all_inner_texts())
        check(sevs == {"HIGH"} or sevs == {"high"}, f"High filter shows only high findings ({sevs})")
        page.click(".chip[data-sev=all]")

        page.locator("#results").scroll_into_view_if_needed()
        page.evaluate("window.scrollTo(0, document.querySelector('#results').offsetTop - 8)")
        page.wait_for_timeout(400)
        page.screenshot(path=os.path.join(SHOTS, "2-results.png"))

        # Per-file cleaned copy.
        with page.expect_download() as d:
            page.locator(".file .btn", has_text="Download cleaned copy").first.click()
        txt = open(d.value.path(), encoding="utf-8").read()
        check("[REDACTED-" in txt, f"per-file cleaned copy is redacted ({d.value.suggested_filename})")

        # Cleaned zip, then scan it again: must come back clean.
        with page.expect_download() as d:
            page.click("#dl-zip")
        zpath = os.path.join(ROOT, "test-results", d.value.suggested_filename)
        os.makedirs(os.path.dirname(zpath), exist_ok=True)
        d.value.save_as(zpath)
        names = zipfile.ZipFile(zpath).namelist()
        report = zipfile.ZipFile(zpath).read("SHARESAFE_REPORT.txt").decode()
        check("SHARESAFE_REPORT.txt" in names, f"cleaned zip has a report ({len(names)} entries)")
        check(not any(n.split("/")[-1].startswith(".env") or n.endswith("id_rsa") for n in names), "never-share files left out of the zip")
        check("REDACTED" in report and "LEFT OUT" in report, "report lists redactions and left-out files")

        page.click("#reset")
        page.set_input_files("#pick-files", zpath)
        page.wait_for_selector("#results:not([hidden])")  # (wait_for_function is blocked by the page's CSP: no eval)
        check(page.inner_text("#verdict") == "Nothing sensitive found", f"re-scan of cleaned zip is clean ({page.inner_text('#verdict')!r})")

        other = [u for u in requests if not u.startswith(base) and not u.startswith(("data:", "blob:"))]
        check(other == [], f"zero requests outside the local server ({len(requests)} total, external: {other})")
        check(errors == [], f"no console errors ({errors})")
        browser.close()
    srv.shutdown()

    for f in sorted(os.listdir(SHOTS)):
        print(f"     {f}: {os.path.getsize(os.path.join(SHOTS, f)) // 1024} KB")
    print("E2E", "FAILED: " + "; ".join(fails) if fails else "PASSED")
    sys.exit(1 if fails else 0)


if __name__ == "__main__":
    main()
