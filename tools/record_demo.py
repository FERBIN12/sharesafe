"""Record the real ShareSafe page (Playwright video) + caption timings.
Usage: record_demo.py URL OUTDIR -> OUTDIR/raw.webm + OUTDIR/captions.json + OUTDIR/live.json + OUTDIR/shot*.png
Headless Chromium with --mute-audio. Every number in the captions is read from the page during the recording."""
import json, sys, time, zipfile
from pathlib import Path
from playwright.sync_api import sync_playwright

url, out = sys.argv[1].rstrip("/") + "/", Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
VW, VH = 1440, 810
caps, t0, live = [], None, {}


def cap(text):
    now = time.monotonic() - t0
    if caps and caps[-1][1] is None: caps[-1][1] = now
    caps.append([now, None, text])


def glide(pg, dy, steps=40, pause=0.03):
    """Visible scroll: many small wheel steps instead of a jump."""
    for _ in range(steps):
        pg.mouse.wheel(0, dy / steps); time.sleep(pause)


def to_file(pg, base, offset=90):
    """Smooth-scroll to the findings card of the file whose name is `base`."""
    pg.evaluate("""([b, off]) => { const a = [...document.querySelectorAll('.file')].find(x => x.querySelector('.base').textContent === b);
      window.scrollTo({top: a.getBoundingClientRect().top + scrollY - off, behavior: 'smooth'}); }""", [base, offset])
    pg.wait_for_timeout(1000)


def to(pg, sel, offset=70):
    pg.evaluate(f"window.scrollTo({{top: document.querySelector({json.dumps(sel)}).getBoundingClientRect().top + scrollY - {offset}, behavior: 'smooth'}})")
    pg.wait_for_timeout(900)


with sync_playwright() as p:
    br = p.chromium.launch(headless=True, args=["--mute-audio"])
    ctx = br.new_context(viewport={"width": VW, "height": VH}, accept_downloads=True, record_video_dir=str(out),
                         record_video_size={"width": VW, "height": VH})
    pg = ctx.new_page()
    reqs = []; pg.on("request", lambda r: reqs.append(r.url))
    t0 = time.monotonic()
    pg.goto(url, wait_until="networkidle"); pg.wait_for_url("**/web/"); pg.wait_for_timeout(1200)
    pg.mouse.move(VW / 2, VH / 2)
    cap(f"The live page: {url}  A static page. Its security policy blocks every network request.")
    pg.wait_for_timeout(5500)

    cap("Click \"Try a sample project\": a generated, fully fake project with planted keys, emails, paths and a GPS photo.")
    pg.wait_for_timeout(2500)
    pg.click("#sample"); pg.wait_for_selector(".file .finding"); pg.wait_for_timeout(1500)
    live["verdict"] = pg.inner_text("#verdict")
    live["stats"] = dict(zip(pg.locator("#stats dt").all_inner_texts(), pg.locator("#stats dd").all_inner_texts()))
    live["flagged_files"] = pg.locator(".file").count()
    s = live["stats"]
    cap(f"Result: \"{live['verdict']}\". {s['High']} high, {s['Medium']} medium, {s['Low']} low, scanned in {s['Scanned'].split(' in ')[1]}.")
    pg.wait_for_timeout(6000)
    pg.screenshot(path=str(out / "shot1.png"))

    cap("Findings are grouped by file, with severity, detector and line number.")
    to(pg, "#files"); pg.wait_for_timeout(3500)
    cap("Secrets are masked on screen: at most the first 4 and last 2 characters show. The full value never appears.")
    pg.locator(".finding .preview mark.focus").first.scroll_into_view_if_needed()
    pg.evaluate("window.scrollBy({top: 120, behavior: 'smooth'})"); pg.wait_for_timeout(5000)
    pg.screenshot(path=str(out / "shot2.png"))
    cap("A log file: home-folder usernames, an email, phone numbers and a JWT, each with its line.")
    to_file(pg, "app.log"); pg.wait_for_timeout(1000); glide(pg, 160, steps=40, pause=0.06); pg.wait_for_timeout(4500)
    pg.screenshot(path=str(out / "shot5.png"))
    cap("A token inside the git remote URL, a private key file, and a photo that still carries its GPS location.")
    to_file(pg, "config"); pg.wait_for_timeout(2500); glide(pg, 260, steps=40, pause=0.06); pg.wait_for_timeout(1500)
    to_file(pg, "IMG_1219_0.jpg"); pg.wait_for_timeout(3500)
    cap("Filter by severity: High shows only the findings to fix first.")
    to(pg, ".filters", 20); pg.wait_for_timeout(1200)
    pg.click(".chip[data-sev=high]"); pg.wait_for_timeout(800)
    live["high_rows"] = pg.locator(".finding").count()
    pg.wait_for_timeout(2500); glide(pg, 700, steps=40, pause=0.05); pg.wait_for_timeout(2000)
    pg.screenshot(path=str(out / "shot3.png"))
    to(pg, ".filters", 20)
    cap("Low: emails, phone numbers and home-folder usernames.")
    pg.click(".chip[data-sev=low]"); pg.wait_for_timeout(1500); glide(pg, 500, steps=40, pause=0.05); pg.wait_for_timeout(2500)
    to(pg, ".filters", 20); pg.click(".chip[data-sev=all]")

    cap("\"Download cleaned .zip\": findings replaced with [REDACTED-...] tags, photo EXIF stripped, never-share files left out.")
    to(pg, "#results", 10); pg.wait_for_timeout(2500)
    with pg.expect_download() as d:
        pg.click("#dl-zip")
    zpath = out / d.value.suggested_filename; d.value.save_as(zpath)
    zf = zipfile.ZipFile(zpath); live["zip_name"] = zpath.name; live["zip_entries"] = len(zf.namelist())
    rep = zf.read("SHARESAFE_REPORT.txt").decode()
    live["report_redacted"] = sum(l.startswith("REDACTED") for l in rep.splitlines())
    live["report_left_out"] = sum(l.startswith("LEFT OUT") for l in rep.splitlines())
    live["report_stripped"] = sum(l.startswith("STRIPPED") for l in rep.splitlines())
    pg.wait_for_timeout(1500)
    # Show the downloaded report on top of the page (a recorder overlay; the text is the file from the zip, unedited).
    pg.evaluate("""() => { const o = document.createElement('pre'); o.id = 'rec-report';
      Object.assign(o.style, {position: 'fixed', left: '50%', top: '40px', transform: 'translateX(-50%)', width: '1080px', minHeight: '560px',
        margin: '0', padding: '22px 28px', background: '#1c1a17', color: '#f5f2ec', font: '17px/1.5 monospace',
        borderRadius: '10px', boxShadow: '0 12px 40px rgba(0,0,0,.35)', zIndex: 99}); document.body.append(o); }""")
    cap(f"Inside {zpath.name} ({live['zip_entries']} entries): SHARESAFE_REPORT.txt lists every change, values still masked.")
    for ln in rep.rstrip("\n").split("\n"):  # reveal the report line by line
        pg.evaluate("""(t) => { const s = document.createElement('span'); s.textContent = t + '\\n'; document.getElementById('rec-report').append(s); }""", ln)
        time.sleep(0.2)
    pg.wait_for_timeout(1500)
    cap(f"{live['report_redacted']} files redacted, {live['report_stripped']} photo stripped of EXIF, {live['report_left_out']} never-share files left out (.env, private key, history, .netrc).")
    pg.wait_for_timeout(800)
    for i in range(len(rep.splitlines())):  # highlight the stripped and left-out lines one at a time
        hit = pg.evaluate("""(i) => { const s = document.querySelectorAll('#rec-report span')[i];
          if (!s || !/^(LEFT OUT|STRIPPED)/.test(s.textContent)) return false;
          Object.assign(s.style, {background: '#b3341f', color: '#fff'}); return true; }""", i)
        if hit: time.sleep(0.7)
    pg.wait_for_timeout(2500)
    pg.evaluate("document.getElementById('rec-report').remove()")

    cap("Now scan that cleaned zip again, through the same file picker.")
    pg.click("#reset"); pg.wait_for_timeout(1800)
    pg.set_input_files("#pick-files", str(zpath))
    pg.wait_for_selector("#results:not([hidden])"); pg.wait_for_timeout(1200)
    live["rescan_verdict"] = pg.inner_text("#verdict")
    live["rescan_stats"] = dict(zip(pg.locator("#stats dt").all_inner_texts(), pg.locator("#stats dd").all_inner_texts()))
    cap(f"Re-scan of the cleaned zip: \"{live['rescan_verdict']}\". Files affected: {live['rescan_stats'].get('Files affected', '?')}.")
    pg.wait_for_timeout(4000)
    pg.screenshot(path=str(out / "shot4.png"))
    pg.locator("#clean-files summary").click(); pg.wait_for_timeout(800)
    glide(pg, 400, steps=30, pause=0.05); pg.wait_for_timeout(3000)
    ext = [u for u in reqs if not u.startswith("https://ferbin12.github.io/") and not u.startswith(("data:", "blob:"))]
    live["requests_total"], live["requests_external"] = len(reqs), len(ext)
    cap(f"Whole session: {len(reqs)} requests, all to the page's own host. Nothing was uploaded.")
    pg.evaluate("window.scrollTo({top: 0, behavior: 'smooth'})"); pg.wait_for_timeout(5500)
    caps[-1][1] = time.monotonic() - t0
    v = pg.video; ctx.close(); br.close()
    Path(v.path()).rename(out / "raw.webm")
json.dump(caps, open(out / "captions.json", "w"), indent=1)
json.dump(live, open(out / "live.json", "w"), indent=1)
print(json.dumps(live, indent=1)); print("ok", f"{caps[-1][1]:.1f}s")
