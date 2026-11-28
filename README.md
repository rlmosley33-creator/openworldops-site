# Open World Ops website

Live: https://openworldops-site.onrender.com/
Repo: https://github.com/rlmosley33-creator/openworldops-site

Static HTML/CSS/JS. Preview: `cd /workspace/owo-site && python3 -m http.server 8765` then open http://127.0.0.1:8765/

## Files
- index.html, styles.css, app.js
- assets/ (web-size WebP art, favicons, og-image.jpg; cheatsheets/ = full-size JPGs for "Save")

## Still to do
- Forms are wired to Formspree: newsletter `https://formspree.io/f/mwlojogv`, contract `https://formspree.io/f/mrpqvqnp`. Errors still offer a TikTok @OpenWorldOps DM fallback.
- `SHOW_REVIEW_FLAGS` is already false for launch.
- Contract package prices $25/$45/$99 and their contents are PLACEHOLDERS.
- Gear Up affiliate links are `#todo-affiliate`.
- Membership "Join the Crew $4.99/mo" is "coming soon" (no billing wired).
- Social URLs are placeholders to confirm: tiktok.com/@openworldops, instagram.com/openworldops/, youtube.com/@OpenWorldOps
- Map pins are stylized (not real map coordinates). Cheat sheet facts come only from pilots/tipsNN/cheatsheet_spec.json.
- Fonts load from Google Fonts (Orbitron, Rajdhani); self-host if you want zero third-party requests.
