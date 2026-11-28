# Open World Ops website (LOCAL DRAFT, not published)

Static HTML/CSS/JS. Preview: `cd /workspace/owo-site && python3 -m http.server 8765` then open http://127.0.0.1:8765/

## Files
- index.html, styles.css, app.js
- assets/ (web-size WebP art, favicons, og-image.jpg; cheatsheets/ = full-size JPGs for "Save")

## TODO before launch
- app.js `FORM_ENDPOINT` = "" (no-op success). Set to a Formspree/Supabase/Buttondown endpoint, or "mailto:...".
- app.js `SHOW_REVIEW_FLAGS = true` shows the yellow Placeholder/TODO/Confirm chips. Set to false for launch.
- Contract package prices $25/$45/$99 and their contents are PLACEHOLDERS.
- Gear Up affiliate links are `#todo-affiliate`.
- Membership "Join the Crew $4.99/mo" is "coming soon" (no billing wired).
- Social URLs are placeholders to confirm: tiktok.com/@openworldops, instagram.com/openworldops/, youtube.com/@OpenWorldOps
- Map pins are stylized (not real map coordinates). Cheat sheet facts come only from pilots/tipsNN/cheatsheet_spec.json.
- og:image uses a relative path; make it an absolute URL once the domain is known.
- Fonts load from Google Fonts (Orbitron, Rajdhani); self-host if you want zero third-party requests.
