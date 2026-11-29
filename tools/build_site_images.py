#!/usr/bin/env python3
"""Make the responsive WebP variants used by index.html (hero, icons, map poster, links logo).
Sources are the full-size art already in assets/ (kept untouched); outputs are *-NNN.webp. Idempotent."""
from pathlib import Path
from PIL import Image
A = Path(__file__).resolve().parent.parent / "assets"
JOBS = [  # (source, [widths], quality)
    ("logo-34.webp", [320, 480, 768], 80),          # hero drone (displayed 200-560 css px)
    ("drone-icon.webp", [96, 288], 82),        # header/footer brand icon, loader
    ("logo-front.webp", [480], 80),            # Find the crew logo (240 css px)
    ("drone-side.webp", [520], 80),            # members teaser art (200-260 css px)
]
for src, widths, q in JOBS:
    im = Image.open(A / src).convert("RGBA" if Image.open(A / src).mode == "RGBA" else "RGB")
    for w in widths:
        out = A / f"{Path(src).stem}-{w}.webp"
        im.resize((w, round(im.height * w / im.width)), Image.Resampling.LANCZOS).save(out, "WEBP", quality=q, method=6)
        print(out.name, out.stat().st_size)
# map poster: 1200 wide re-encoded lighter, plus 720 for tablets
im = Image.open(A / "scan-grid.webp").convert("RGB")
for w, q in ((1200, 62), (720, 66)):
    out = A / f"scan-grid-{w}.webp"
    im.resize((w, round(im.height * w / im.width)), Image.Resampling.LANCZOS).save(out, "WEBP", quality=q, method=6)
    print(out.name, out.stat().st_size)
