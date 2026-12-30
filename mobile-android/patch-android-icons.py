#!/usr/bin/env python3
import os
from PIL import Image, ImageDraw

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
LOGO_PATH = os.path.normpath(os.path.join(BASE_DIR, "..", "public", "logo-suqma.png"))
RES_DIR = os.path.join(BASE_DIR, "android", "app", "src", "main", "res")

if not os.path.isfile(LOGO_PATH):
    raise FileNotFoundError(f"Logo master tidak ditemukan: {LOGO_PATH}")
if not os.path.isdir(RES_DIR):
    raise FileNotFoundError(f"Folder res Android tidak ditemukan: {RES_DIR}")

raw = Image.open(LOGO_PATH).convert("RGBA")
bbox = raw.getbbox()
logo = raw.crop(bbox) if bbox else raw

def render_centered(img, canvas_w, canvas_h, scale, bg_rgba, circle_mask=False):
    canvas = Image.new("RGBA", (canvas_w, canvas_h), bg_rgba)
    target = max(1, int(min(canvas_w, canvas_h) * scale))
    ratio = min(target / img.width, target / img.height)
    nw = max(1, int(round(img.width * ratio)))
    nh = max(1, int(round(img.height * ratio)))
    resized = img.resize((nw, nh), Image.Resampling.LANCZOS)
    x = (canvas_w - nw) // 2
    y = (canvas_h - nh) // 2
    canvas.alpha_composite(resized, (x, y))

    if circle_mask:
        ss = 4
        mask = Image.new("L", (canvas_w * ss, canvas_h * ss), 0)
        draw = ImageDraw.Draw(mask)
        draw.ellipse((0, 0, canvas_w * ss - 1, canvas_h * ss - 1), fill=255)
        mask = mask.resize((canvas_w, canvas_h), Image.Resampling.LANCZOS)
        canvas.putalpha(mask)

    return canvas

DENSITIES = {
    "mipmap-mdpi": (48, 108),
    "mipmap-hdpi": (72, 162),
    "mipmap-xhdpi": (96, 216),
    "mipmap-xxhdpi": (144, 324),
    "mipmap-xxxhdpi": (192, 432),
}

for folder, (legacy_sz, fg_sz) in DENSITIES.items():
    out_dir = os.path.join(RES_DIR, folder)
    os.makedirs(out_dir, exist_ok=True)
    # Hapus file .webp bawaan agar tidak bentrok Duplicate Resources di Gradle
    for stale in ("ic_launcher.webp", "ic_launcher_round.webp", "ic_launcher_foreground.webp"):
        p = os.path.join(out_dir, stale)
        if os.path.exists(p):
            os.remove(p)

    render_centered(logo, legacy_sz, legacy_sz, 0.80, (255, 255, 255, 255), circle_mask=False).save(
        os.path.join(out_dir, "ic_launcher.png")
    )
    render_centered(logo, legacy_sz, legacy_sz, 0.80, (255, 255, 255, 255), circle_mask=True).save(
        os.path.join(out_dir, "ic_launcher_round.png")
    )
    # Safe zone adaptive icon Android = 66/108 (~61%), pakai 0.60 agar lingkaran biru tidak pernah terpotong
    render_centered(logo, fg_sz, fg_sz, 0.60, (0, 0, 0, 0), circle_mask=False).save(
        os.path.join(out_dir, "ic_launcher_foreground.png")
    )

# Set warna latar belakang adaptive icon menjadi putih bersih (#FFFFFF)
values_dir = os.path.join(RES_DIR, "values")
os.makedirs(values_dir, exist_ok=True)
with open(os.path.join(values_dir, "ic_launcher_background.xml"), "w", encoding="utf-8") as f:
    f.write(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<resources>\n'
        '    <color name="ic_launcher_background">#FFFFFF</color>\n'
        '</resources>\n'
    )

anydpi_dir = os.path.join(RES_DIR, "mipmap-anydpi-v26")
os.makedirs(anydpi_dir, exist_ok=True)
adaptive_xml = (
    '<?xml version="1.0" encoding="utf-8"?>\n'
    '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
    '    <background android:drawable="@color/ic_launcher_background"/>\n'
    '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'
    '</adaptive-icon>\n'
)
for xml_name in ("ic_launcher.xml", "ic_launcher_round.xml"):
    with open(os.path.join(anydpi_dir, xml_name), "w", encoding="utf-8") as f:
        f.write(adaptive_xml)

# Perbarui seluruh splash.png bawaan Capacitor dengan logo SUQMA di atas latar putih bersih
splash_count = 0
for root, _, files in os.walk(RES_DIR):
    for fn in files:
        if fn == "splash.png":
            sp = os.path.join(root, fn)
            with Image.open(sp) as cur:
                w, h = cur.size
            render_centered(logo, w, h, 0.30, (255, 255, 255, 255), circle_mask=False).convert("RGB").save(sp)
            splash_count += 1

print(f"ANDROID ICONS PATCHED OK: {len(DENSITIES)} densities + adaptive white bg + {splash_count} splash screens")
