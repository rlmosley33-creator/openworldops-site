# Open World Ops website

Live: https://openworldops.com/ (also https://openworldops-site.onrender.com/ until DNS is pointed)
Repo: https://github.com/rlmosley33-creator/openworldops-site

Static HTML/CSS/JS. Preview: `cd /workspace/owo-site && python3 -m http.server 8765` then open http://127.0.0.1:8765/

## Files
- index.html (home), cheatsheets.html (gallery of every cheat sheet), library.html (PDF Library: every full in-depth PDF guide,
  rendered by assets/members.js from members/guides.json so new guides added by tools/add_member_pdf.py appear automatically;
  assets/library.js adds search + the matching cheat sheet location), members.html (field guides + accounts), terms.html, privacy.html,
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
| Anyone | thumbnail + 540px preview + **free, unlimited full-size downloads (no account)** | cover + sample page preview |
| Free account | same | **5 guide downloads a week** (resets Monday) + one random guide emailed at sign-up, plus one guide emailed every Monday (their pick, else newest they haven't had) |
| Member ($4.99/mo) | same | unlimited downloads on the site |

## Next-game poll
Members (free or paid accounts) vote on which game is featured next on the channel. GTA 6 stays the current mission. Results are public on the home page (`/#next-game`) and the members page (`/members.html#next-game`); one vote per confirmed account, changeable while the poll is open. Schema + RPCs: `backend/supabase/migrations/003_next_game_poll.sql` (`get_next_game_poll`, `cast_next_game_vote`). There is no vote-count threshold.

## Add a new cheat sheet (one command per clip)
    python3 tools/add_cheatsheet.py /path/to/tips54_name_cheatsheet.png \
        --slug t54-short-name --title "Name · Safe 1234" --where "Place · Area" --category safes
Optional: `--label` (map pin text), `--series "Alien Quest" --part 2 --of 3` (multi-part quests are grouped in order),
`--replaces t21-old-slug` (a newer in-depth version supersedes an older sheet), `--no-commit`, `--no-push`, `--upload`, `--dry-run`.
It writes the responsive WebP sizes into assets/sheets, keeps the full-size JPG private (`$OWO_PRIVATE_DIR/cheatsheets`, never the repo),
updates library.json (newest first, home tiles, map pins, "N cheat sheets" counters, sitemap lastmod) and
backend/supabase/seed_cheat_sheets.sql, then **commits those public files and, on `main`, pushes to origin** so Render deploys.
Other branches are committed locally and not pushed. `--dry-run` prints the plan and changes nothing. Running it again with the
same PNG and details changes nothing. Bulk: `--manifest tools/cheatsheet_manifest.json`.
`--upload` also puts the private JPG in the Supabase `cheat-sheets-full` bucket and upserts the live `public.cheat_sheets` row, then checks that the row exists (the seed SQL in the repo is not applied by itself). Credentials: `OWO_SUPABASE_URL` (optional; defaults to the OWO project) and `OWO_SUPABASE_SERVICE_ROLE_KEY`, or `SUPABASE_ACCESS_TOKEN_OWO` which fetches the service role key from the Management API. Never print or commit those.
Guides: `python3 tools/add_member_guides.py` (members/guides.json + previews + seed SQL; `--upload` once the backend exists).

## Add ONE new member PDF (paid library) - `tools/add_member_pdf.py`
    python3 tools/add_member_pdf.py /workspace/gaming-channel/member_pdfs/pdfs/OWO_Member_Guide_t54_name.pdf
Makes the cover + blurred preview, adds the guide to members/guides.json (newest first) and the seed SQL, and **commits those public
files, then pushes when on `main`**. The PDF itself is never copied into the repo. Idempotent. `--no-upload` is the default; `--no-commit`
/ `--no-push` skip git steps; `--dry-run` prints the plan and changes nothing (no email). Add `--upload` (PDF -> private `member-guides` bucket)
and `--announce` (the "new PDF just dropped" email for this new PDF only; never the backlog, never twice per PDF). `--announce-dry` only lists who would be emailed.
`--upload` upserts the live `public.guides` row and checks that it exists. Credentials: `OWO_SUPABASE_URL` + `OWO_SUPABASE_SERVICE_ROLE_KEY`, or `SUPABASE_ACCESS_TOKEN_OWO` (fetches the service role key; never printed). `OWO_CRON_SECRET` is still required for `--announce`. Never commit those.

## Clip routine order (run from `/workspace/owo-site` on `main`)
Needs `OWO_SUPABASE_URL` + `OWO_SUPABASE_SERVICE_ROLE_KEY`, or `SUPABASE_ACCESS_TOKEN_OWO` (fetches the service role key; never printed), and (for step 1) `OWO_CRON_SECRET`. Never commit those.
1. Before posting the clip:
   `python3 tools/add_member_pdf.py /workspace/gaming-channel/member_pdfs/pdfs/OWO_Member_Guide_tNN_name.pdf --upload --announce`
2. Right after posting:
   `python3 tools/add_cheatsheet.py <standalone cheat sheet PNG> --slug tNN-short-name --title "..." --where "..." --category ... --upload`
Both commit public previews/catalog only and push `main` so Render deploys. Do not use `--announce` for older/backlog PDFs. Do not push the stale `cheatsheets` branch.
Brand images are resized by tools/build_site_images.py (run after replacing an original in assets/).
Colors: sunset orange = site UI; pink/teal frame (`.frame`) = guide and cheat-sheet cards.

## Visitor counter (anonymous, no cookies)
`assets/analytics.js` (on every public page) logs one row per page load through the `log_page_view` RPC into `public.page_views`
(path, referrer host, mobile/desktop, UTM tags; no ID, IP or cookie; skips Do Not Track, localhost, bots). Schema: `backend/supabase/migrations/004_page_views.sql`.
Read the numbers: `python3 tools/traffic_report.py [--days 7]` (needs `SUPABASE_ACCESS_TOKEN_OWO` in the environment; read only).

## Still to do
- Forms are wired to Formspree: newsletter `https://formspree.io/f/mwlojogv`, contract `https://formspree.io/f/mrpqvqnp`. Errors still offer a TikTok @OpenWorldOps DM fallback.
- `SHOW_REVIEW_FLAGS` is already false for launch.
- Contract request form is live. Sample package prices and the Gear Up affiliate shop are hidden until those are ready.
- Accounts and membership are live on `main`. Backend in `backend/` (backend/README.md). The live config in
  `assets/member-config.js` has `enabled` and `unlimitedCheckout` on. Weekly Monday emails and `--announce` drop emails are enabled
  (`DROP_EMAILS_ENABLED=true`). The leftover local `cheatsheets` branch is stale (it still has full-size JPGs in history); leave it, do not push or delete it.
  Local click-through with a fake backend: http://127.0.0.1:8765/cheatsheets.html?mock=1 and /members.html?mock=1
  (members page shows a "Simulate Monday 8 AM email job" button in mock mode).
- Social: tiktok.com/@openworldops, youtube.com/@OpenWorldOps
- Map pins are stylized (not real map coordinates). Cheat sheet images are the delivered PNGs (they carry their own CC BY line; creator names are not repeated anywhere else on the site).
- Fonts are self-hosted (assets/fonts). Absolute asset paths mean the site expects to be served from the domain root.
