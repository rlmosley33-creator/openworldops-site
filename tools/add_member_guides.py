#!/usr/bin/env python3
"""Add / refresh Open World Ops member guides on the website.

  python3 tools/add_member_guides.py                 # scan PDFs -> previews + members/guides.json + seed SQL
  python3 tools/add_member_guides.py --upload        # also upload PDFs to the PRIVATE Supabase bucket
                                                     # and upsert public.guides (needs env, see below)

The PDF files are NEVER copied into the website folder. Only small cover/preview images are.
*_print.pdf files are skipped. Re-running is safe (idempotent); new PDFs are appended in order.

--upload needs, in the environment (never commit or print these):
  OWO_SUPABASE_URL               https://<ref>.supabase.co  (the Open World Ops project ONLY)
  OWO_SUPABASE_SERVICE_ROLE_KEY  service role / secret key for that project
"""
import argparse, json, os, re, subprocess, sys, tempfile, urllib.request, urllib.error
from datetime import date
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
PDF_DIR = Path("/workspace/gaming-channel/member_pdfs/pdfs")
MANIFEST = ROOT / "members" / "guides.json"
IMG_DIR = ROOT / "assets" / "guides"
SEED_SQL = ROOT / "backend" / "supabase" / "seed_guides.sql"
BUCKET = "member-guides"
FORBIDDEN_REFS = ("aukrpzgmprmuqlehrmwq", "bmjxpbyhcydwhkdzsado")  # Before They Crash projects


def slug_of(p: Path) -> str:
    s = re.sub(r"^OWO_Member_Guide_", "", p.stem)
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def pdf_info(p: Path) -> dict:
    out = subprocess.run(["pdfinfo", str(p)], capture_output=True, text=True, check=True).stdout
    info = dict(l.split(":", 1) for l in out.splitlines() if ":" in l)
    title = info.get("Title", "").strip()
    title = re.sub(r"\s*\|\s*Open World Ops member guide\s*$", "", title, flags=re.I) or p.stem
    return {"title": title, "pages": int(info.get("Pages", "0").strip() or 0)}


def render(p: Path, page: int, width: int) -> Image.Image:
    with tempfile.TemporaryDirectory() as td:
        subprocess.run(["pdftoppm", "-f", str(page), "-l", str(page), "-png", "-scale-to-x", str(width),
                        "-scale-to-y", "-1", str(p), f"{td}/pg"], check=True)
        f = next(Path(td).glob("pg*.png"))
        return Image.open(f).convert("RGB")


def peek_image(im: Image.Image, blur_from: float) -> Image.Image:
    """Page preview: top part readable, the rest blurred so the preview doesn't give the guide away."""
    if blur_from >= 1:
        return im
    cut = int(im.height * blur_from)
    bottom = im.crop((0, cut, im.width, im.height)).filter(ImageFilter.GaussianBlur(14))
    im = im.copy(); im.paste(bottom, (0, cut))
    d = ImageDraw.Draw(im)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", max(16, im.width // 34))
    except OSError:
        font = ImageFont.load_default()
    label = "FULL GUIDE FOR MEMBERS"
    tw = d.textlength(label, font=font)
    y = cut + (im.height - cut) // 2
    d.rounded_rectangle((im.width / 2 - tw / 2 - 18, y - 30, im.width / 2 + tw / 2 + 18, y + 30), 14, fill=(5, 3, 2))
    d.text((im.width / 2, y), label, font=font, fill=(255, 179, 71), anchor="mm")
    return im


def build(args) -> list:
    old = {g["slug"]: g for g in json.loads(MANIFEST.read_text())["guides"]} if MANIFEST.exists() else {}
    pdfs = sorted(p for p in Path(args.pdf_dir).glob("*.pdf") if not p.stem.endswith("_print"))
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    guides = []
    for p in pdfs:
        slug = slug_of(p)
        info = pdf_info(p)
        cover = IMG_DIR / f"{slug}-cover.webp"
        peek = IMG_DIR / f"{slug}-inside.webp"
        if args.force or not cover.exists() or cover.stat().st_mtime < p.stat().st_mtime:
            render(p, 1, 520).save(cover, "WEBP", quality=78)
            pg = min(args.peek_page, info["pages"]) or 1
            peek_image(render(p, pg, 900), args.blur_from).save(peek, "WEBP", quality=72)
        prev = old.get(slug, {})
        guides.append({
            "slug": slug,
            "title": info["title"],
            "pages": info["pages"],
            "cover": f"assets/guides/{cover.name}",
            "preview": f"assets/guides/{peek.name}",
            "storage_path": f"{slug}.pdf",
            "source_file": p.name,
            "added": prev.get("added", date.today().isoformat()),
            "sort": prev.get("sort", 0),
        })
    # Keep existing order; new guides go to the top (newest first) unless --oldest-first.
    known = [g for g in guides if g["slug"] in old]
    new = [g for g in guides if g["slug"] not in old]
    known.sort(key=lambda g: g["sort"])
    ordered = known + new if args.oldest_first else list(reversed(new)) + known
    for i, g in enumerate(ordered):
        g["sort"] = i
    MANIFEST.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST.write_text(json.dumps({"updated": date.today().isoformat(), "guides": [
        {k: v for k, v in g.items() if k != "source_file"} for g in ordered]}, indent=2) + "\n")
    rows = ",\n".join("  ({}, {}, {}, {})".format(*(sql_lit(x) for x in (g["slug"], g["title"], g["storage_path"], g["sort"]))) for g in ordered)
    SEED_SQL.write_text("-- Generated by tools/add_member_guides.py. Safe to re-run.\n"
                        "insert into public.guides (slug, title, storage_path, sort_order) values\n"
                        f"{rows}\non conflict (slug) do update set title = excluded.title,\n"
                        "  storage_path = excluded.storage_path, sort_order = excluded.sort_order, active = true;\n")
    print(f"{len(ordered)} guides -> {MANIFEST.relative_to(ROOT)} (+ {SEED_SQL.relative_to(ROOT)}); new: {[g['slug'] for g in new]}")
    return [(g, Path(args.pdf_dir) / g["source_file"]) for g in ordered]


def sql_lit(v):
    return str(v) if isinstance(v, int) else "'" + str(v).replace("'", "''") + "'"


def upload(items):
    url = os.environ.get("OWO_SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("OWO_SUPABASE_SERVICE_ROLE_KEY", "")
    if not url or not key:
        sys.exit("Set OWO_SUPABASE_URL and OWO_SUPABASE_SERVICE_ROLE_KEY (Open World Ops project) to upload.")
    if any(r in url for r in FORBIDDEN_REFS):
        sys.exit("Refusing: that URL is a Before They Crash project. Use the Open World Ops project.")
    h = {"Authorization": f"Bearer {key}", "apikey": key}
    for g, path in items:
        req = urllib.request.Request(f"{url}/storage/v1/object/{BUCKET}/{g['storage_path']}", data=path.read_bytes(), method="POST",
                                     headers={**h, "Content-Type": "application/pdf", "x-upsert": "true"})
        try:
            urllib.request.urlopen(req).read(); print("uploaded", g["storage_path"])
        except urllib.error.HTTPError as e:
            sys.exit(f"upload failed for {g['slug']}: HTTP {e.code}")
    body = json.dumps([{"slug": g["slug"], "title": g["title"], "storage_path": g["storage_path"], "sort_order": g["sort"], "active": True}
                       for g, _ in items]).encode()
    req = urllib.request.Request(f"{url}/rest/v1/guides?on_conflict=slug", data=body, method="POST",
                                 headers={**h, "Content-Type": "application/json", "Prefer": "resolution=merge-duplicates"})
    urllib.request.urlopen(req).read()
    print(f"upserted {len(items)} rows into public.guides")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--pdf-dir", default=str(PDF_DIR))
    ap.add_argument("--upload", action="store_true")
    ap.add_argument("--force", action="store_true", help="re-render every preview")
    ap.add_argument("--peek-page", type=int, default=2, help="page shown as the inside preview (default 2, the first page after the cover)")
    ap.add_argument("--blur-from", type=float, default=0.45, help="blur the preview below this fraction of the page (1 = no blur)")
    ap.add_argument("--oldest-first", action="store_true")
    a = ap.parse_args()
    items = build(a)
    if a.upload:
        upload(items)
