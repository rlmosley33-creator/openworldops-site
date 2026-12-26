/* Open World Ops PDF Library (/library.html): search + a one-line "where" for each full PDF guide.
   The guide cards themselves are rendered by members.js from /members/guides.json (updated by tools/add_member_pdf.py whenever a new
   guide is added), so new guides show up here automatically. The matching cheat sheet's location comes from /library.json, matched by topic number. */
(() => {
  const grid = document.getElementById("guide-grid"), q = document.getElementById("library-q"), none = document.getElementById("library-none");
  if (!grid) return;
  const num = (slug) => (String(slug).match(/^t(\d+)/) || [])[1];
  let where = new Map();

  function decorate() {
    highlightLinked();
    grid.querySelectorAll(".guide").forEach((card) => {
      if (card.querySelector(".guide__where")) return;
      const w = where.get(String(+num(card.dataset.slug)));
      if (!w) return;
      const p = document.createElement("p");
      p.className = "guide__where";
      p.textContent = "📍 " + w;
      card.querySelector(".guide__body h3")?.after(p);
    });
  }
  function filter() {
    const term = (q?.value || "").trim().toLowerCase();
    let shown = 0;
    grid.querySelectorAll(".guide").forEach((card) => {
      const hit = !term || card.textContent.toLowerCase().includes(term) || (card.dataset.slug || "").includes(term);
      card.hidden = !hit;
      if (hit) shown++;
    });
    if (none) none.hidden = !(term && shown === 0 && grid.querySelector(".guide"));
  }
  new MutationObserver(() => { decorate(); filter(); }).observe(grid, { childList: true });
  q?.addEventListener("input", filter);

  fetch("/library.json", { cache: "no-cache" }).then((r) => r.json()).then((lib) => {
    (lib.sheets || []).forEach((s) => { const n = String(+num(s.slug)); if (s.where && !where.has(n)) where.set(n, s.where); });
    decorate();
  }).catch(() => {});

  // Deep link from a cheat sheet's "Full PDF guide" button: /library.html#guide-<slug> (cards render after guides.json loads)
  let linked = false;
  function highlightLinked() {
    if (linked || !location.hash) return;
    const hit = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (hit && hit.classList.contains("guide")) { linked = true; hit.classList.add("is-hit"); hit.scrollIntoView({ block: "center" }); }
  }
})();
