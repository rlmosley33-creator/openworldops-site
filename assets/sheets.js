/* Open World Ops cheat sheets: home tiles + map pins (body[data-sheets="home"]) and the full gallery
   (body[data-sheets="gallery"]). Data: /library.json (written by tools/add_cheatsheet.py).
   Public: thumbnails + a 540px preview. Full-size download needs a free account (get-cheatsheet-url, private bucket). */
(() => {
  const mode = document.body.dataset.sheets;
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const CATS = { safes: "Safes & heists", cars: "Cars & vehicles", weapons: "Weapons", quests: "Quests & easter eggs", money: "Money tips" };
  const PINS = [[10, 22], [27, 22], [44, 22], [61, 22], [78, 22], [91, 22], [18, 50], [35, 50], [52, 50], [69, 50], [86, 50], [10, 78], [27, 78], [44, 78], [61, 78], [78, 78]];
  const thumbs = (s) => [200, 320, 480].map((w) => `/assets/sheets/${s.slug}-${w}.webp ${w}w`).join(", ");
  const idle = (fn) => ("requestIdleCallback" in window ? requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 200));
  let SHEETS = [], GUIDES = [], view = [], cur = -1;
  const A = () => window.OWOAuth;

  const guideFor = (s) => GUIDES.find((g) => g.slug.startsWith(`t${String(s.num).padStart(2, "0")}-`));
  const tagFor = (s) => s.series ? `${s.series.name} ${s.series.part}/${s.series.of}` : CATS[s.category];

  /* ---------- lightbox ---------- */
  const lb = $("#lightbox");
  function saveState() {
    const dl = $("#lightbox-dl"), a = A();
    if (!a) { dl.textContent = "Free download"; return; }       // home: sends to the gallery page, which handles the account
    if (!a.configured()) { dl.disabled = true; dl.textContent = "Free accounts coming soon"; return; }
    dl.disabled = false;
    dl.textContent = a.signedIn() ? "Download full size" : "Free download";
  }
  function show(i) {
    if (!view.length) return;
    cur = (i + view.length) % view.length;
    const s = view[cur];
    const img = $("#lightbox-img");
    img.src = `/assets/sheets/${s.slug}-540.webp`;
    img.alt = `${s.title} GTA 6 cheat sheet`;
    $("#lightbox-title").textContent = s.title;
    $("#lightbox-where").textContent = "📍 " + s.where;
    $("#lightbox-dl").dataset.slug = s.slug;
    const g = guideFor(s), gl = $("#lightbox-guide");
    gl.hidden = !g; if (g) gl.href = `/members.html#guide-${g.slug}`;
    $$(".lightbox__nav").forEach((b) => b.hidden = view.length < 2);
    saveState();
    if (!lb.open) lb.showModal ? lb.showModal() : lb.setAttribute("open", "");
  }
  function openSlug(slug, list) {
    view = list || (mode === "gallery" ? view : SHEETS);
    let i = view.findIndex((s) => s.slug === slug);
    if (i < 0) { view = SHEETS; i = view.findIndex((s) => s.slug === slug); }
    if (i >= 0) show(i);
  }
  async function downloadFull() {
    const slug = $("#lightbox-dl").dataset.slug, s = SHEETS.find((x) => x.slug === slug);
    const a = A();
    if (a?.init) await a.init();
    if (!a) { location.href = `/cheatsheets.html?save=${encodeURIComponent(slug)}`; return; }
    if (!a.configured()) return;
    const go = async () => {
      const btn = $("#lightbox-dl"); btn.disabled = true; btn.textContent = "Getting it…";
      const r = await a.invoke("get-cheatsheet-url", { slug });
      saveState();
      if (r?.ok && r.url) { a.notice(`Downloading “${s.title}” (full size).`, "ok"); location.href = r.url; return; }
      lb.close(); a.notice(r?.message || "Couldn't download that sheet. Try again.", "err");
    };
    if (!a.session) { lb.close(); a.requireAccount(`Create a free account to download the full-size “${s.title}” cheat sheet.`, () => { openSlug(slug); go(); }); return; }
    if (!a.status?.ok) { lb.close(); a.notice("Please confirm your email first (check your inbox), then try again.", "err"); return; }
    go();
  }
  $("#lightbox-dl").addEventListener("click", downloadFull);
  $(".lightbox__close").onclick = () => lb.close();
  lb.addEventListener("click", (e) => { if (e.target === lb) lb.close(); });
  $$(".lightbox__nav").forEach((b) => b.addEventListener("click", () => show(cur + +b.dataset.step)));
  lb.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") show(cur - 1); if (e.key === "ArrowRight") show(cur + 1); });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-open]"); if (b) openSlug(b.dataset.open);
  });

  /* ---------- home ---------- */
  function home() {
    // Cards, pins and the "See all N" button are static HTML (tools/add_cheatsheet.py). Pins also highlight their card.
    document.addEventListener("click", (e) => {
      const p = e.target.closest(".pin"); if (!p) return;
      $$(".sheet").forEach((c) => c.classList.remove("is-hit"));
      const s = SHEETS.find((x) => x.slug === p.dataset.open);
      const c = s && document.getElementById("sheet-" + s.id); if (c) c.classList.add("is-hit");
    });
  }

  /* ---------- gallery ---------- */
  const state = { cat: "all", q: "" };
  function tile(s) {
    return `
      <article class="gtile" id="sheet-${s.id}">
        <button class="gtile__thumb" type="button" data-open="${s.slug}" aria-label="Open ${esc(s.title)} cheat sheet">
          <img src="/assets/sheets/${s.slug}-320.webp" srcset="${thumbs(s)}" sizes="(min-width:1232px) 220px, (min-width:960px) 21vw, (min-width:720px) 30vw, 46vw" alt="${esc(s.title)} GTA 6 cheat sheet" width="320" height="569" loading="lazy" decoding="async">
        </button>
        <span class="tag tag--pink">${esc(tagFor(s))}</span>
        <h3>${esc(s.title)}</h3>
        <p class="sheet__meta">📍 ${esc(s.where)}</p>
      </article>`;
  }
  function filtered() {
    const q = state.q.trim().toLowerCase();
    return SHEETS.filter((s) => (state.cat === "all" || s.category === state.cat) &&
      (!q || `${s.title} ${s.where} ${s.label} ${s.series?.name || ""} ${CATS[s.category]}`.toLowerCase().includes(q)));
  }
  function renderGallery() {
    const list = filtered();
    const seen = new Set(), out = [], order = [];
    for (const s of list) {            // newest first; a series sits where its newest part is, parts in order
      if (!s.series) { out.push(tile(s)); order.push(s); continue; }
      if (seen.has(s.series.name)) continue; seen.add(s.series.name);
      const parts = list.filter((x) => x.series?.name === s.series.name).sort((a, b) => a.series.part - b.series.part);
      out.push(`<section class="ggroup panel frame" aria-label="${esc(s.series.name)}, ${parts.length} parts">
        <header><span class="tag tag--teal">Quest series</span><h3>${esc(s.series.name)} <small>${parts.length === s.series.of ? `${s.series.of} parts, in order` : `${parts.length} of ${s.series.of} parts`}</small></h3></header>
        <div class="ggroup__row">${parts.map(tile).join("")}</div></section>`);
      order.push(...parts);
    }
    view = order;
    $("#gallery").innerHTML = out.join("") || `<p class="gallery__empty">No cheat sheets match that. <a href="#" data-reset>Show all</a></p>`;
    $("#gallery-count").textContent = list.length === SHEETS.length ? `${SHEETS.length} cheat sheets · newest first` : `${list.length} of ${SHEETS.length} cheat sheets`;
  }
  function gallery() {
    // The tiles, chips and count are already in the HTML (written by tools/add_cheatsheet.py): no layout shift, works before JS.
    view = $$("#gallery .gtile__thumb").map((b) => SHEETS.find((s) => s.slug === b.dataset.open)).filter(Boolean);
    $("#filters").addEventListener("click", (e) => {
      const b = e.target.closest("[data-cat]"); if (!b) return;
      state.cat = b.dataset.cat; $$(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c === b))); renderGallery();
    });
    $("#q").addEventListener("input", (e) => { state.q = e.target.value; renderGallery(); });
    document.addEventListener("click", (e) => {
      if (!e.target.closest("[data-reset]")) return; e.preventDefault();
      state.cat = "all"; state.q = ""; $("#q").value = ""; $$(".chip").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.cat === "all"))); renderGallery();
    });
    const a = A();
    a.on(saveState);
    a.pageActions.unlimited = () => { location.href = "/members.html"; };
    const want = new URLSearchParams(location.search).get("save");
    if (want) { history.replaceState(null, "", location.pathname); openSlug(want, SHEETS); }
  }

  async function main() {
    try { SHEETS = (await (await fetch("/library.json")).json()).sheets || []; } catch { SHEETS = []; }
    if (mode === "gallery") await A().init();
    if (mode === "home") home(); else gallery();
    idle(async () => { try { GUIDES = (await (await fetch("/members/guides.json")).json()).guides || []; } catch { GUIDES = []; } });
  }
  main();
})();
