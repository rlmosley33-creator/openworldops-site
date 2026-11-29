# Open World Ops website

Live: https://openworldops.com/ (also https://openworldops-site.onrender.com/ until DNS is pointed)
Repo: https://github.com/rlmosley33-creator/openworldops-site

Static HTML/CSS/JS. Preview: `cd /workspace/owo-site && python3 -m http.server 8765` then open http://127.0.0.1:8765/

## Files
- index.html (home), cheatsheets.html (gallery of every cheat sheet), members.html (field guides + accounts), terms.html, privacy.html,
  styles.css, app.js (forms), robots.txt, sitemap.xml
- assets/ (WebP art at several widths, favicons, og-image.jpg, self-hosted fonts in assets/fonts, nav.js = mobile menu,
  vendor/supabase.js = self-hosted supabase-js, owo-auth.js = shared sign-up/log-in layer, sheets.js = cheat sheet tiles/gallery/lightbox,
  members.js = field guide page, gallery.css/members.css, sheets/ = public cheat sheet thumbnails (200/320/480) + 540px preview)
- library.json = the cheat sheet library (home tiles, map pins, gallery). Written by tools/add_cheatsheet.py; do not hand-edit.
- **Full-size cheat sheets are NOT in this repo.** They live in `$OWO_PRIVATE_DIR/cheatsheets` (default `/workspace/owo-private`) and in the
  private Supabase bucket `cheat-sheets-full`; free members get a 2-minute signed link from the `get-cheatsheet-url` function.

## Who gets what
| | Cheat sheets | Field guide PDFs |
|---|---|---|
| Anyone | thumbnail + 540px preview | cover + sample page preview |
| Free account | full-size download | **one guide emailed every Monday** (their pick, else newest they haven't had) |
| Member ($4.99/mo) | full-size download | unlimited downloads on the site |

## Add a new cheat sheet (one command per clip)
    python3 tools/add_cheatsheet.py /path/to/tips54_name_cheatsheet.png \
        --slug t54-short-name --title "Name · Safe 1234" --where "Place · Area" --category safes
Optional: `--label` (map pin text), `--series "Alien Quest" --part 2 --of 3` (multi-part quests are grouped in order),
`--replaces t21-old-slug` (a newer in-depth version supersedes an older sheet), `--no-commit`, `--upload`.
It writes the responsive WebP sizes into assets/sheets, keeps the full-size JPG private, updates library.json (newest first, home tiles,
map pins, "N cheat sheets" counters, sitemap lastmod) and backend/supabase/seed_cheat_sheets.sql, then **commits on the current local branch**
(it refuses `main`/`master` and never pushes). Running it again with the same PNG and details changes nothing. Bulk: `--manifest tools/cheatsheet_manifest.json`.
`--upload` also pushes the private JPG to Supabase (needs `OWO_SUPABASE_URL` + `OWO_SUPABASE_SERVICE_ROLE_KEY` in the environment, never in git).
Guides: `python3 tools/add_member_guides.py` (members/guides.json + previews + seed SQL; `--upload` once the backend exists).

## Add ONE new member PDF (paid library) - `tools/add_member_pdf.py`
    python3 tools/add_member_pdf.py /workspace/gaming-channel/member_pdfs/pdfs/OWO_Member_Guide_t54_name.pdf
Makes the cover + blurred preview, adds the guide to members/guides.json (newest first) and the seed SQL, and commits on the current local branch
(refuses main/master, never pushes, idempotent). `--no-upload` is the default. Once the backend exists, add `--upload` (PDF -> private `member-guides` bucket)
and `--announce` (the "new PDF just dropped" email; disabled until launch, never twice per PDF). `--announce-dry` only lists who would be emailed.

## Clip routine order
1. Before posting the clip: `python3 tools/add_member_pdf.py <that clip's member PDF>`
2. Right after posting: `python3 tools/add_cheatsheet.py <standalone cheat sheet PNG> --slug tNN-short-name --title "..." --where "..." --category ...`
Both commit locally on a feature branch. Publishing (merge/push to `main`) stays a separate, manual step.
Brand images are resized by tools/build_site_images.py (run after replacing an original in assets/).
Colors: sunset orange = site UI; pink/teal frame (`.frame`) = guide and cheat-sheet cards.

## Still to do
- Forms are wired to Formspree: newsletter `https://formspree.io/f/mwlojogv`, contract `https://formspree.io/f/mrpqvqnp`. Errors still offer a TikTok @OpenWorldOps DM fallback.
- `SHOW_REVIEW_FLAGS` is already false for launch.
- Contract request form is live. Sample package prices and the Gear Up affiliate shop are hidden until those are ready.
- Accounts (branch `cheatsheets`, not merged): see "Who gets what". Backend in `backend/` (backend/README.md). The live config in
  `assets/member-config.js` has `enabled` and `unlimitedCheckout` on; membership and full-size downloads are live.
  **BLOCKER for the weekly + "new PDF" emails:** the Resend API key (`RESEND_API_KEY`); sending domain mail.openworldops.com is verified per Rory. Built and tested, disabled.
  Local click-through with a fake backend: http://127.0.0.1:8765/cheatsheets.html?mock=1 and /members.html?mock=1
  (members page shows a "Simulate Monday 8 AM email job" button in mock mode).
- Social: tiktok.com/@openworldops, instagram.com/openworldops/, youtube.com/@OpenWorldOps
- Map pins are stylized (not real map coordinates). Cheat sheet images are the delivered PNGs (they carry their own CC BY line; creator names are not repeated anywhere else on the site).
- Fonts are self-hosted (assets/fonts). Absolute asset paths mean the site expects to be served from the domain root.
