"""Lay out the recorded pictures as 1920x1080 video frames with captions and a title card, and write
an ffmpeg concat list with each frame's duration (30 s in total). See README.md.
"""
import json, os, random
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H = 1920, 1080
WORK = os.environ.get("WORK", "/tmp/spherex-video")
FRONTEND = os.path.join(os.path.dirname(__file__), "..", "..", "frontend")
D = json.load(open(f"{WORK}/shots.json"))
INTER = f"{WORK}/inter.ttf"  # made by the README's font step from the site's own Inter
CORM = os.path.join(FRONTEND, "node_modules/@fontsource/cormorant/files/cormorant-latin-500-normal.woff")
LIME, PALE, TEXT, MUTED = (161, 205, 63), (204, 229, 143), (233, 242, 228), (169, 196, 176)
OUT = f"{WORK}/comp"
os.makedirs(OUT, exist_ok=True)

def inter(size, weight=b"Regular"):
    f = ImageFont.truetype(INTER, size); f.set_variation_by_name(weight); return f

def background():
    img = Image.new("RGB", (W, H))
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / H
        c = tuple(int(a + (b - a) * t) for a, b in zip((1, 48, 37), (0, 22, 17)))
        d.line([(0, y), (W, y)], fill=c)
    rnd = random.Random(7)
    for _ in range(260):
        x, y = rnd.randrange(W), rnd.randrange(H); r = rnd.choice([0.6, 0.8, 1.2]); a = rnd.randint(60, 170)
        d.ellipse([x - r, y - r, x + r, y + r], fill=(a, a + 10 if a < 245 else a, a))
    return img

BG = background()

def wrap(d, text, font, width):
    words, lines, line = text.split(), [], ""
    for w in words:
        test = (line + " " + w).strip()
        if d.textlength(test, font=font) <= width: line = test
        else: lines.append(line); line = w
    lines.append(line); return lines

SCENES = {
    1: ("REAL NASA SPHEREx IMAGES", "It moved.", "The interstellar comet 3I/ATLAS crossing the stars in under two hours on December 14, 2025. The ring follows it; the stars stay put."),
    2: ("WHAT CHANGED", "Spot the mover.", "The site subtracts the usual sky from every frame. What's left is what moved, and it's named for you: the dwarf planet Ceres."),
}

def scene_frame(path, scene, frame_text, date_text, k, n):
    img = BG.copy(); d = ImageDraw.Draw(img)
    pic = Image.open(path).convert("RGB").resize((930, 930), Image.LANCZOS)
    # soft glow behind the picture
    glow = Image.new("RGB", (970, 970), (20, 60, 30)).filter(ImageFilter.GaussianBlur(18))
    img.paste(glow, (55, 55)); img.paste(pic, (75, 75))
    d.rectangle([75, 75, 1005, 1005], outline=(80, 110, 50), width=2)
    x = 1085; y = 120
    eyebrow, head, body = SCENES[scene]
    f = inter(24, b"SemiBold")
    d.text((x, y), "  ".join(eyebrow.split(" ")), font=f, fill=LIME); y += 60
    d.text((x, y), head, font=ImageFont.truetype(CORM, 118), fill=PALE); y += 170
    fb = inter(36)
    for line in wrap(d, body, fb, 760):
        d.text((x, y), line, font=fb, fill=TEXT); y += 52
    y += 40
    d.text((x, y), date_text, font=inter(40, b"SemiBold"), fill=TEXT); y += 62
    d.text((x, y), frame_text, font=inter(30), fill=MUTED); y += 56
    # progress through the frames
    bw = 760; d.rounded_rectangle([x, y, x + bw, y + 8], 4, fill=(40, 70, 50))
    d.rounded_rectangle([x, y, x + int(bw * (k + 1) / n), y + 8], 4, fill=LIME)
    d.text((x, 990), "SPHEREx Star Gazing · spherex-star-gazing.onrender.com", font=inter(26, b"Medium"), fill=MUTED)
    return img

def ui_frame(path):
    return Image.open(path).convert("RGB").resize((W, H), Image.LANCZOS)

def title_card():
    img = BG.copy(); d = ImageDraw.Draw(img)
    def center(text, font, y, fill):
        w = d.textlength(text, font=font); d.text(((W - w) / 2, y), text, font=font, fill=fill)
    center("  ".join("NASA SPACE APPS CHALLENGE 2026 · PLANET X AND SPHEREx".split(" ")), inter(26, b"SemiBold"), 300, LIME)
    center("SPHEREx Star Gazing", ImageFont.truetype(CORM, 170), 360, PALE)
    center("Flip through real space-telescope images and watch what moves.", inter(40), 590, TEXT)
    center("spherex-star-gazing.onrender.com", inter(44, b"SemiBold"), 700, LIME)
    center("Images: NASA/JPL-Caltech/IPAC SPHEREx Quick Release, via IRSA. Not a NASA website.", inter(24), 960, MUTED)
    return img

seq = []
els = D["elements"]
s1 = [e for e in els if e[2] == 1]; s2 = [e for e in els if e[2] == 2]
for loop in range(2):
    for k, e in enumerate(s1):
        seq.append((scene_frame(e[0], 1, e[3], e[4], k, len(s1)), e[1]))
for k, e in enumerate(s2):
    seq.append((scene_frame(e[0], 2, e[3], e[4], k, len(s2)), e[1]))
for path, sec in D["shots"]:
    seq.append((ui_frame(path), sec))
seq.append((title_card(), 30.0 - sum(s for _, s in seq)))

lines = []
for i, (im, sec) in enumerate(seq):
    p = f"{OUT}/{i:03d}.png"; im.save(p)
    lines.append(f"file '{p}'\nduration {sec:.3f}")
lines.append(f"file '{OUT}/{len(seq)-1:03d}.png'")
open(f"{WORK}/list.txt", "w").write("\n".join(lines) + "\n")
print("scenes", len(seq), "total", round(sum(s for _, s in seq), 2), "title", round(seq[-1][1], 2))
