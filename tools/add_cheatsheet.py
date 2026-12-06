#!/usr/bin/env python3
"""Add (or update) one cheat sheet on the Open World Ops site. Idempotent.

  python3 tools/add_cheatsheet.py /path/to/tips54_name_cheatsheet.png \\
      --slug t54-name --title "Name · Safe 1234" --where "Place · Area" --category safes

What it does
  * public, web-optimized: assets/sheets/<slug>-{200,320,480}.webp thumbnails + <slug>-540.webp preview
    (everyone can see these; the preview is deliberately smaller than the delivered file)
  * PRIVATE full-size: $OWO_PRIVATE_DIR/cheatsheets/<slug>.jpg (default /workspace/owo-private). It is NOT inside the
    repo and never published by Render. It is served to signed-in (free) members through the get-cheatsheet-url Supabase
    edge function. Add --upload to push it to the private Supabase bucket AND upsert + verify the live
    public.cheat_sheets row (seed SQL in the repo is not applied by itself). Credentials: OWO_SUPABASE_URL
    (defaults to the OWO project) and OWO_SUPABASE_SERVICE_ROLE_KEY, or SUPABASE_ACCESS_TOKEN_OWO which
    is used to fetch the service role key from the Management API. Never print or commit those.
  * library.json entry, sorted newest first. Home page = the newest 4 sheets + map pins + a "See all N cheat sheets" button
    (HOME_COUNT in this file); cheatsheets.html = the full gallery. Both are written as static HTML.
  * backend/supabase/seed_cheat_sheets.sql, the "N cheat sheets" counters, sitemap lastmod
  * commits the public files (library, WebP previews, seed SQL, sitemap, home/gallery HTML) on the current branch,
    then pushes when the branch is main/master (so Render deploys). --no-commit / --no-push to skip. Detached HEAD is
    refused. Other branches are committed locally and not pushed.
  * the full-size JPG is written only to $OWO_PRIVATE_DIR/cheatsheets (never the repo). --dry-run prints the plan and
    changes nothing.
Running it again with the same PNG and the same details changes nothing and makes no commit.

Options
  --slug tNN-short-name   required. tNN = clip number (the gallery links the sheet to the member guide with the same tNN).
  --title                 card title. Falls back to the guide spec in gaming-channel/member_pdfs/topics/tNN_*/spec.json
  --label                 short pin label (default: title)
  --where                 "Place · Area" line (default: the guide's Where line, trimmed)
  --category              safes | cars | weapons | quests | money   (default: guessed from the title)
  --series NAME --part N --of M   multi-part quests are grouped in order (e.g. --series "Alien Quest" --part 2 --of 3)
  --manifest FILE         bulk mode: tools/cheatsheet_manifest.json (used for the first import)
  --replaces tNN-old-slug remove an older version of the same clip from the site (files + library entry)
"""
import argparse, datetime, hashlib, json, os, re, subprocess, sys, urllib.request, urllib.error
from pathlib import Path
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
import repo_guard as R
import owo_supabase as S

ROOT = Path(__file__).resolve().parent.parent
LIB = ROOT / "library.json"
SHEETS = ROOT / "assets" / "sheets"
SEED = ROOT / "backend" / "supabase" / "seed_cheat_sheets.sql"
PRIVATE = Path(os.environ.get("OWO_PRIVATE_DIR", "/workspace/owo-private")) / "cheatsheets"
TOPICS = Path("/workspace/gaming-channel/member_pdfs/topics")
HOME_COUNT = 4          # the home page shows only the newest 4 sheets (+ a "See all N" button to cheatsheets.html)
PIN_SLOTS = [(22, 30), (62, 26), (40, 62), (76, 64)]   # illustrative map spots for those 4 pins
THUMBS = (200, 320, 480)
PREVIEW = 540
CATS = {"safes": "Safes & heists", "cars": "Cars & vehicles", "weapons": "Weapons", "quests": "Quests & easter eggs", "money": "Money tips"}
GUESS = [("quests", r"alien|skunk|ape|ghost|egg|manhunt|knife|quest"), ("safes", r"safe|code|bank|vault|heist|robbery|warehouse"),
         ("weapons", r"gun|pistol|rifle|shotgun|sniper|smg|revolver|nipper|sawed|w-?22|bunker"),
         ("cars", r"car|jet|heli|growler|infernus|emerus|elegy|charger|ruiner|windsor|toros|urus|thrax|bugatti|drift"),
         ("money", r"cash|money|dollar|loot")]


def sh(*a):
    return subprocess.run(a, cwd=ROOT, capture_output=True, text=True)


def spec_for(num):
    d = sorted(TOPICS.glob(f"t{num:02d}_*"))
    if not d:
        return {}
    try:
        return json.loads((d[0] / "spec.json").read_text())
    except Exception:
        return {}


def clip(s, n):
    s = re.sub(r"\s+", " ", s).strip()
    return s if len(s) <= n else s[: n - 1].rsplit(" ", 1)[0].rstrip(",;:") + "…"


def guess_cat(title):
    for c, rx in GUESS:
        if re.search(rx, title, re.I):
            return c
    return "quests"


def load_lib():
    return json.loads(LIB.read_text()) if LIB.exists() else {"count": 0, "sheets": []}


def save_lib(lib):
    lib["sheets"].sort(key=lambda s: -s["num"])
    lib["count"] = len(lib["sheets"])
    LIB.write_text(json.dumps(lib, indent=1, ensure_ascii=False) + "\n")


def make_files(png, slug):
    """Returns True if any file was (re)written."""
    im = Image.open(png).convert("RGB")
    if im.size[0] < 540 or im.height / im.width < 1.5:
        sys.exit(f"{png}: expected a tall cheat sheet image (got {im.size}).")
    SHEETS.mkdir(parents=True, exist_ok=True)
    PRIVATE.mkdir(parents=True, exist_ok=True)
    for w in THUMBS + (PREVIEW,):
        im.resize((w, round(im.height * w / im.width)), Image.Resampling.LANCZOS).save(
            SHEETS / f"{slug}-{w}.webp", "WEBP", quality=80 if w < PREVIEW else 78, method=6)
    im.save(PRIVATE / f"{slug}.jpg", "JPEG", quality=90, optimize=True, progressive=True)


def upsert(lib, e, png, force=False):
    sha = hashlib.sha256(Path(png).read_bytes()).hexdigest()[:12]
    old = next((s for s in lib["sheets"] if s["slug"] == e["slug"]), None)
    files_ok = all((SHEETS / f"{e['slug']}-{w}.webp").exists() for w in THUMBS + (PREVIEW,)) and (PRIVATE / f"{e['slug']}.jpg").exists()
    entry = {**e, "sha": sha, "added": (old or {}).get("added") or datetime.date.today().isoformat()}
    if old == entry and files_ok and not force:
        return "unchanged", entry
    make_files(png, e["slug"])
    lib["sheets"] = [s for s in lib["sheets"] if s["slug"] != e["slug"]] + [entry]
    return ("updated" if old else "added"), entry


def build_entry(a):
    m = re.match(r"^t(\d+)-([a-z0-9-]+)$", a["slug"])
    if not m:
        sys.exit("--slug must look like t54-short-name (lowercase, hyphens).")
    num = int(m.group(1))
    sp = spec_for(num)
    title = a.get("title")
    if not title and sp.get("title_html"):
        title = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", sp["title_html"])).strip().title()
    if not title:
        sys.exit("--title is required (no guide spec found for this clip).")
    where = a.get("where") or ""
    if not where:
        g = [x["v"] for x in sp.get("glance", []) if x["l"].lower() == "where"]
        where = clip(g[0], 70) if g else ""
    cat = a.get("category") or guess_cat(title)
    if cat not in CATS:
        sys.exit(f"--category must be one of {', '.join(CATS)}")
    series = None
    if a.get("series"):
        series = {"name": a["series"], "part": int(a["part"]), "of": int(a["of"])}
    return {"id": f"t{num}", "num": num, "slug": a["slug"], "title": title, "label": a.get("label") or title,
            "where": where, "category": cat, "series": series}


def _e(t):
    return (str(t or "").replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;").replace("'", "&#39;"))


def _tile(s, first=False):
    tag = f'{s["series"]["name"]} {s["series"]["part"]}/{s["series"]["of"]}' if s.get("series") else CATS[s["category"]]
    sizes = "(min-width:1232px) 220px, (min-width:960px) 21vw, (min-width:720px) 30vw, 46vw"
    srcset = ", ".join(f"/assets/sheets/{s['slug']}-{w}.webp {w}w" for w in THUMBS)
    load = 'loading="eager" fetchpriority="high"' if first else 'loading="lazy"'
    return (f'<article class="gtile" id="sheet-{s["id"]}"><button class="gtile__thumb" type="button" data-open="{s["slug"]}" aria-label="Open {_e(s["title"])} cheat sheet">'
            f'<img src="/assets/sheets/{s["slug"]}-320.webp" srcset="{srcset}" sizes="{sizes}" alt="{_e(s["title"])} GTA 6 cheat sheet" width="320" height="569" {load} decoding="async"></button>'
            f'<span class="tag tag--pink">{_e(tag)}</span><h3>{_e(s["title"])}</h3><p class="sheet__meta">\U0001F4CD {_e(s["where"])}</p></article>')


def render_gallery(lib):
    """Static HTML for cheatsheets.html (no layout shift, crawlable). sheets.js enhances it (filters, search, lightbox)."""
    sheets = lib["sheets"]
    counts = {}
    for s in sheets:
        counts[s["category"]] = counts.get(s["category"], 0) + 1
    chips = [("all", "All", len(sheets))] + [(k, v, counts[k]) for k, v in CATS.items() if k in counts]
    filters = "".join(f'<button type="button" class="chip" data-cat="{k}" aria-pressed="{"true" if k == "all" else "false"}">{_e(v)} <small>{n}</small></button>' for k, v, n in chips)
    out, seen, idx = [], set(), 0
    for s in sheets:
        if not s.get("series"):
            out.append(_tile(s, idx < 2)); idx += 1; continue
        name = s["series"]["name"]
        if name in seen:
            continue
        seen.add(name)
        parts = sorted((x for x in sheets if x.get("series") and x["series"]["name"] == name), key=lambda x: x["series"]["part"])
        of = s["series"]["of"]
        sub = f"{of} parts, in order" if len(parts) == of else f"{len(parts)} of {of} parts"
        out.append(f'<section class="ggroup panel frame" aria-label="{_e(name)}, {len(parts)} parts"><header><span class="tag tag--teal">Quest series</span>'
                   f'<h3>{_e(name)} <small>{sub}</small></h3></header><div class="ggroup__row">{"".join(_tile(x) for x in parts)}</div></section>')
        idx += len(parts)
    return filters, f"{len(sheets)} cheat sheets \u00b7 newest first", "".join(out)


def render_home(lib):
    """Static HTML for the home page: the newest HOME_COUNT cards + matching map pins."""
    latest = lib["sheets"][:HOME_COUNT]
    cards, pins = [], []
    for i, s in enumerate(latest):
        tag = f'{s["series"]["name"]} {s["series"]["part"]}/{s["series"]["of"]}' if s.get("series") else CATS[s["category"]]
        srcset = ", ".join(f"/assets/sheets/{s['slug']}-{w}.webp {w}w" for w in THUMBS)
        cards.append(
            f'<article class="sheet panel frame" id="sheet-{s["id"]}"><button class="sheet__thumb" type="button" data-open="{s["slug"]}" aria-label="Open {_e(s["title"])} cheat sheet">'
            f'<img src="/assets/sheets/{s["slug"]}-320.webp" srcset="{srcset}" sizes="(min-width:960px) 260px, 96px" alt="{_e(s["title"])} GTA 6 cheat sheet" width="320" height="569" loading="lazy" decoding="async"></button>'
            f'<div><div class="sheet__tags"><span class="tag tag--pink">{_e(tag)}</span></div><h3>{_e(s["title"])}</h3>'
            f'<p class="sheet__meta">\U0001F4CD {_e(s["where"])}</p><div class="sheet__actions"><button class="btn btn--sm" type="button" data-open="{s["slug"]}">View sheet</button></div></div></article>')
        x, y = PIN_SLOTS[i % len(PIN_SLOTS)]
        pins.append(f'<button class="pin" type="button" data-open="{s["slug"]}" style="--x:{x}%;--y:{y}%" aria-label="Open the {_e(s["label"])} cheat sheet">'
                    f'<span class="pin__label">{_e(s["label"])}</span><span class="pin__dot"></span></button>')
    return "".join(cards), "".join(pins)


def write_aux(lib):
    n = lib["count"]
    rows = ",\n".join("  ('{}', '{}', '{}.jpg', {}, true)".format(s["slug"], s["title"].replace("'", "''"), s["slug"], s["num"]) for s in lib["sheets"])
    SEED.write_text("-- Generated by tools/add_cheatsheet.py. Run after 001_owo_members.sql, then upload the files (see backend/README.md).\n"
                    "insert into public.cheat_sheets (slug, title, storage_path, sort_order, active) values\n" + rows +
                    "\non conflict (slug) do update set title = excluded.title, storage_path = excluded.storage_path, sort_order = excluded.sort_order;\n")
    today = datetime.date.today().isoformat()
    for page in ("index.html", "cheatsheets.html"):
        f = ROOT / page
        if f.exists():
            h = f.read_text()
            h2 = re.sub(r"<!--count-->.*?<!--/count-->", f"<!--count-->{n}<!--/count-->", h)
            if page == "index.html":
                cards, pins = render_home(lib)
                h2 = re.sub(r"<!--home-sheets-->.*?<!--/home-sheets-->", lambda m: f"<!--home-sheets-->{cards}<!--/home-sheets-->", h2, flags=re.S)
                h2 = re.sub(r"<!--home-pins-->.*?<!--/home-pins-->", lambda m: f"<!--home-pins-->{pins}<!--/home-pins-->", h2, flags=re.S)
            if page == "cheatsheets.html":
                flt, cnt, gal = render_gallery(lib)
                h2 = re.sub(r"<!--filters-->.*?<!--/filters-->", lambda m: f"<!--filters-->{flt}<!--/filters-->", h2, flags=re.S)
                h2 = re.sub(r"<!--gcount-->.*?<!--/gcount-->", lambda m: f"<!--gcount-->{cnt}<!--/gcount-->", h2, flags=re.S)
                h2 = re.sub(r"<!--gallery-->.*?<!--/gallery-->", lambda m: f"<!--gallery-->{gal}<!--/gallery-->", h2, flags=re.S)
            if h2 != h:
                f.write_text(h2)
    sm = ROOT / "sitemap.xml"
    if sm.exists():
        t = sm.read_text()
        t2 = re.sub(r"(<loc>[^<]*/(?:cheatsheets\.html)?</loc><lastmod>)[^<]*", lambda m: m.group(1) + today, t)
        t2 = re.sub(r"(<loc>[^<]*cheatsheets\.html</loc><lastmod>)[^<]*", lambda m: m.group(1) + today, t2)
        if t2 != t:
            sm.write_text(t2)


def upload(entries):
    """Upload full-size JPGs to the private bucket and upsert + verify live public.cheat_sheets rows."""
    url, key = S.credentials()
    for e in entries:
        s = e["slug"]
        jpg = PRIVATE / f"{s}.jpg"
        if not jpg.exists():
            sys.exit(f"private full-size file missing: {jpg}")
        req = urllib.request.Request(f"{url}/storage/v1/object/cheat-sheets-full/{s}.jpg", data=jpg.read_bytes(), method="POST",
                                     headers={"Authorization": f"Bearer {key}", "apikey": key, "Content-Type": "image/jpeg", "x-upsert": "true"})
        try:
            urllib.request.urlopen(req).read(); print("uploaded", s)
        except urllib.error.HTTPError as ex:
            sys.exit(f"upload failed for {s}: HTTP {ex.code}")
    rows = [{"slug": e["slug"], "title": e["title"], "storage_path": f"{e['slug']}.jpg",
             "sort_order": e["num"], "active": True} for e in entries]
    S.upsert_and_verify("cheat_sheets", rows)


def remove(lib, slug):
    lib["sheets"] = [s for s in lib["sheets"] if s["slug"] != slug]
    for w in THUMBS + (PREVIEW,):
        (SHEETS / f"{slug}-{w}.webp").unlink(missing_ok=True)
    (PRIVATE / f"{slug}.jpg").unlink(missing_ok=True)
    print("removed older version", slug)


PUBLIC_COMMIT_PATHS = [
    "library.json", "assets/sheets", "backend/supabase/seed_cheat_sheets.sql",
    "sitemap.xml", "index.html", "cheatsheets.html",
]


def commit(changed, msg):
    # Stage only the public preview/catalog paths. git add of a directory is expanded
    # and then re-checked so a stray JPG/PDF under assets/sheets cannot sneak in.
    paths = [p for p in PUBLIC_COMMIT_PATHS if (ROOT / p).exists()]
    return R.commit_public(ROOT, paths, msg)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("png", nargs="?")
    ap.add_argument("--slug"); ap.add_argument("--title"); ap.add_argument("--label"); ap.add_argument("--where")
    ap.add_argument("--category"); ap.add_argument("--series"); ap.add_argument("--part"); ap.add_argument("--of")
    ap.add_argument("--manifest"); ap.add_argument("--replaces", action="append", default=[])
    ap.add_argument("--upload", action="store_true"); ap.add_argument("--no-commit", action="store_true")
    ap.add_argument("--no-push", action="store_true", help="commit locally but do not push (default is to push when on main)")
    ap.add_argument("--dry-run", action="store_true", help="print the plan only; make no public or private changes")
    ap.add_argument("--force", action="store_true", help="rebuild preview and private files even if the entry looks unchanged")
    a = ap.parse_args()
    if not a.dry_run and not a.no_commit:
        R.require_named_branch(ROOT)
    jobs = []
    if a.manifest:
        for m in json.loads(Path(a.manifest).read_text()):
            jobs.append((m.pop("png"), m))
    else:
        if not a.png or not a.slug:
            ap.error("png and --slug are required (or --manifest)")
        if not Path(a.png).exists():
            sys.exit(f"PNG not found: {a.png}")
        jobs.append((a.png, {k: v for k, v in vars(a).items() if k in ("slug", "title", "label", "where", "category", "series", "part", "of") and v}))
    lib = load_lib()
    results, touched = [], []
    planned_remove = list(a.replaces)
    planned_jobs = []
    for png, meta in jobs:
        e = build_entry(meta)
        planned_jobs.append((png, e))
    if a.dry_run:
        br = R.branch(ROOT) or "(detached?)"
        print(f"dry-run on branch {br}")
        for slug in planned_remove:
            print(f"  would remove older version {slug} (public WebPs + private JPG only; nothing from history is rewritten)")
        for png, e in planned_jobs:
            files_ok = all((SHEETS / f"{e['slug']}-{w}.webp").exists() for w in THUMBS + (PREVIEW,)) and (PRIVATE / f"{e['slug']}.jpg").exists()
            old = next((s for s in lib["sheets"] if s["slug"] == e["slug"]), None)
            sha = hashlib.sha256(Path(png).read_bytes()).hexdigest()[:12]
            if old and old.get("sha") == sha and files_ok and not a.force:
                status = "unchanged"
            elif old:
                status = "updated"
            else:
                status = "added"
            print(f"  {status:9} {e['slug']}  title={e['title']!r}")
            print(f"    public previews: assets/sheets/{e['slug']}-{{200,320,480,540}}.webp")
            print(f"    private full-size (NOT in repo): {PRIVATE / (e['slug'] + '.jpg')}")
            results.append((status, e["slug"]))
            if status != "unchanged":
                touched.append(e["slug"])
        touched.extend(planned_remove)
        print(f"  library would have {lib['count'] + sum(1 for r,_ in results if r=='added') - len(planned_remove)} cheat sheets (current {lib['count']})")
        print(f"  would upload: {bool(a.upload)}  (private bucket cheat-sheets-full/<slug>.jpg)")
        print(f"  would upsert and verify live public.cheat_sheets row: {bool(a.upload)}")
        will_commit = (not a.no_commit) and bool(touched)
        msg = f"Add cheat sheet {results[0][1]}" if len(results) == 1 else f"Add/update {len(set(touched))} cheat sheets"
        print(f"  would commit: {will_commit}" + (f"  message: {msg}" if will_commit else ""))
        print(f"  would push origin/{br}: {will_commit and R.would_push(ROOT, enabled=not a.no_push)}")
        print("  no files written, no git changes, no upload, no catalog write")
        return
    for slug in a.replaces:
        remove(lib, slug); touched.append(slug)
    for png, meta in jobs:
        res, e = upsert(lib, build_entry(meta), png, force=a.force)
        results.append((res, e["slug"]))
        if res != "unchanged":
            touched.append(e["slug"])
    save_lib(lib)
    write_aux(lib)
    for r, s in results:
        print(f"{r:9s} {s}")
    print(f"{lib['count']} cheat sheets on the site")
    if a.upload:
        slugs = [s for r, s in results if r != "unchanged"] or [s for _, s in results]
        entries = [s for s in lib["sheets"] if s["slug"] in slugs]
        missing = [s for s in slugs if s not in {e["slug"] for e in entries}]
        if missing:
            sys.exit("library.json is missing entries for: " + ", ".join(missing))
        upload(entries)
    committed = "nothing"
    if not a.no_commit and touched:
        msg = f"Add cheat sheet {results[0][1]}" if len(results) == 1 else f"Add/update {len(touched)} cheat sheets"
        committed = commit(touched, msg)
    if committed == "committed":
        R.push_main(ROOT, enabled=not a.no_push)


if __name__ == "__main__":
    main()
