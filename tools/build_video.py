"""Compose the ShareSafe demo: problem card + captioned live recording + testing card + closing card.
Usage: build_video.py VIDEODIR   (needs VIDEODIR/raw.webm + captions.json from record_demo.py)
Output 1440x900, captions burned in, silent audio track. Encodes run through ~/bin/heavy (CPU only)."""
import json, os, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

d = Path(sys.argv[1]); W, H, VH = 1440, 900, 810
F = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"; FB = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FM = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
PAPER, INK, ACCENT, HIGH, MUTED = (245, 242, 236), (28, 26, 23), (31, 92, 72), (179, 52, 31), (107, 100, 90)
HEAVY = os.path.expanduser("~/bin/heavy")


def card(name, title, lines, size=31):
    """Lines: '*' prefix = bold, '!' = accent red, '#' = monospace, '' = small gap."""
    im = Image.new("RGB", (W, H), PAPER); g = ImageDraw.Draw(im)
    g.rectangle((0, 0, W, 14), fill=ACCENT)
    g.text((100, 80), title, font=ImageFont.truetype(FB, 56), fill=ACCENT); y = 190
    for ln in lines:
        if not ln: y += 22; continue
        font, col = ImageFont.truetype(F, size), INK
        if ln[0] == "*": font, ln = ImageFont.truetype(FB, size), ln[1:]
        elif ln[0] == "!": font, col, ln = ImageFont.truetype(FB, size), HIGH, ln[1:]
        elif ln[0] == "#": font, col, ln = ImageFont.truetype(FM, size - 5), INK, ln[1:]
        elif ln[0] == "~": font, col, ln = ImageFont.truetype(F, size - 6), MUTED, ln[1:]
        words, cur = ([ln], "") if g.textlength(ln, font=font) <= W - 200 else (ln.split(" "), "")
        for w in words:  # word-wrap to the card width
            if cur and g.textlength(cur + " " + w, font=font) > W - 200:
                g.text((100, y), cur, font=font, fill=col); y += int(size * 1.45); cur = w
            else: cur = (cur + " " + w).strip() if cur else w
        g.text((100, y), cur, font=font, fill=col); y += int(size * 1.62)
    im.save(d / f"{name}.png")
    return im


card("c0", "ShareSafe", [
    "*People share zips of their projects all the time:",
    "homework, bug reports, \"can you look at my code\", job applications.",
    "",
    "!And the zip carries things nobody meant to send:",
    "a .env with a Stripe key, an API key in a notebook cell,",
    "C:\\Users\\<your-name> in every log line, a token in .git/config,",
    "shell history, and phone photos with the GPS of your home.",
    "",
    "*ShareSafe: drop a file, folder or .zip in a web page, see every leak, get a cleaned copy.",
    "~Runs 100% on your device. Next: the real live page, recorded headless with Playwright.",
], size=31)

card("c1", "How testing shaped it", [
    "~Labeled synthetic corpus: 3 splits, 1,570 files, 4,838 planted leaks (src/corpus.js, node tools/eval.mjs)",
    "",
    "#Version  Dev split P / R           Held-out P / R         Wild split P / R",
    "#v1       48.9% / 91.6%             48.3% / 91.9%          (not built yet)",
    "#v2       100.0% / 100.0%           100.0% / 99.9%         96.1% / 99.9%",
    "#v3       100.0% / 100.0%           100.0% / 100.0%        100.0% / 100.0%",
    "#v3.1     100.0% / 100.0%           100.0% / 100.0%        100.0% / 100.0%",
    "",
    "v1: 1,725 false alarms on dev (phone 13.8% P, generic secret 18.9% P). v2 fixed each class.",
    "Wild split (13 file shapes written after v2 froze): v2 gave 54 false positives + 1 miss",
    "(CSS class read as an API key, SVG path data read as phone numbers). v3 fixed them.",
    "v3.1: the end-to-end test caught our own [REDACTED-HOME-PATH] tag being re-flagged.",
    "",
    "*Unit tests: 65 / 65 pass.   End-to-end on the live URL: 14 / 14 checks pass.",
    "~Honest limit: the corpus is synthetic and written by the same author, so 100% is a regression floor.",
], size=27)

card("c2", "Try it", [
    "*Live:  ferbin12.github.io/sharesafe",
    "*Code:  github.com/FERBIN12/sharesafe   (MIT license)",
    "",
    "Static page, plain JavaScript, no runtime libraries, no server, no upload.",
    "Tests: node:test unit tests, Playwright + headless Chromium end-to-end.",
    "Numbers on screen come from docs/ITERATIONS.md, docs/runs/ and the recorded run.",
    "",
    "*Built with Claude Code (AI coding agent) running as Ferbin's hackathon agent.",
    "",
    "~Captions only, no voice. Author: Ferbin Richard.",
], size=31)


def ts(s): return f"{int(s // 3600)}:{int(s % 3600 // 60):02d}:{s % 60:05.2f}"


caps = json.load(open(d / "captions.json"))
ass = ["[Script Info]", f"PlayResX: {W}", f"PlayResY: {H}", "WrapStyle: 0", "", "[V4+ Styles]",
       "Format: Name, Fontname, Fontsize, PrimaryColour, OutlineColour, BackColour, Bold, Alignment, MarginL, MarginR, MarginV, BorderStyle, Outline, Shadow",
       "Style: C,DejaVu Sans,28,&H00FFFFFF,&H00000000,&H00000000,0,2,40,40,14,1,0,0", "", "[Events]",
       "Format: Layer, Start, End, Style, Text"]
ass += [f"Dialogue: 0,{ts(a)},{ts(b)},C,{t}" for a, b, t in caps]
(d / "caps.ass").write_text("\n".join(ass) + "\n")
# SHARESAFE_NICE=1: run at nice 19 with 4 threads instead of waiting on ~/bin/heavy (for when both slots are held for hours).
PRE = ["nice", "-n", "19", "ffmpeg", "-threads", "4"] if os.environ.get("SHARESAFE_NICE") else [HEAVY, "ffmpeg"]
run = lambda *a: subprocess.run([*PRE, "-v", "error", "-y", *a], check=True)
enc = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30", "-crf", "20"]
for c, sec in (("c0", 11), ("c1", 22), ("c2", 10)):
    run("-loop", "1", "-t", str(sec), "-i", str(d / f"{c}.png"), "-vf", "fade=in:0:12", *enc, str(d / f"{c}.mp4"))
run("-i", str(d / "raw.webm"), "-vf", f"scale={W}:{VH},pad={W}:{H}:0:0:color=0x1c1a17,ass={d / 'caps.ass'}", *enc, str(d / "live.mp4"))
(d / "list.txt").write_text("".join(f"file '{n}.mp4'\n" for n in ("c0", "live", "c1", "c2")))
run("-f", "concat", "-safe", "0", "-i", str(d / "list.txt"), "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo",
    "-shortest", *enc, "-c:a", "aac", "-movflags", "+faststart", str(d / "sharesafe_demo.mp4"))
# Thumbnail: real results screenshot with a title band.
th = Image.open(d / "shot1.png").convert("RGB").resize((1280, 720))
g = ImageDraw.Draw(th); g.rectangle((0, 520, 1280, 720), fill=ACCENT)
g.text((48, 540), "ShareSafe", font=ImageFont.truetype(FB, 66), fill=(243, 247, 244))
g.text((50, 630), "See every key, email and GPS tag in a zip before you share it", font=ImageFont.truetype(F, 34), fill=(243, 247, 244))
th.save(d / "thumb.jpg", quality=90)
print("ok", d / "sharesafe_demo.mp4")
