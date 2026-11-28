/* Open World Ops site — no framework. */

/* =====================================================================
   CONFIG — form backends (Formspree free plan).
   FORM_ENDPOINTS.newsletter / .contract:
     ""                      -> that form shows a coming-soon / DM us on TikTok message (no fake success)
     "mailto:you@example.com"-> opens the visitor's email app with the form filled in
     "https://..."           -> POSTs JSON {form, ...fields} with Accept: application/json
   Success copy is shown only after a successful response. Errors fall back to TikTok DM.
   SHOW_REVIEW_FLAGS: true shows the yellow "Placeholder / TODO / Confirm" chips. Set false before launch.
   ===================================================================== */
const FORM_ENDPOINTS = {
  newsletter: "https://formspree.io/f/mwlojogv",
  contract:   "https://formspree.io/f/mrpqvqnp",
};
const SHOW_REVIEW_FLAGS = false;

/* Cheat sheets — facts copied only from /workspace/gaming-channel/pilots/tipsNN/cheatsheet_spec.json */
const SHEETS = [
  { id:"tips50", title:"Kingpin Bowling Safe · Code 0300",
    where:"Kingpin Bowling · Port Gellhorn · Ch. 2+",
    facts:["<b>Code 0300</b>: same for everyone. Up to $3,840 cash.","Ch. 2 job “Coffee Break”. Not missable.","Bonus: Gutterball Moreland 850 shotgun + Orca watch."],
    payoff:"Safe + shotgun + watch", img:"assets/cs-tips50.webp", full:"assets/cheatsheets/tips50_kingpin_bowling_cheatsheet.jpg" },
  { id:"tips51", title:"Lucia's Prologue Gun · Free",
    where:"Little Cuba · Vice City · Ch. 3+",
    facts:["<b>Low Point Nipper .38</b> on a round roof vent.","Payday Loans store roof, by Rosita's Cuban Cafe.","Easiest from Ch. 3. Not missable. Unlocks for Lucia + Jason."],
    payoff:"Free unique pistol", img:"assets/cs-tips51.webp", full:"assets/cheatsheets/tips51_lucia_prologue_gun_cheatsheet.jpg" },
  { id:"tips52", title:"Leonida Carrier Warehouse · Code 9256",
    where:"Leonida Carrier Warehouse · W Vice City",
    facts:["<b>Code 9256</b>: same in every guide. Backup: laptop next door.","No chapter lock (easiest from Ch. 3). Respawns.","Bonus: GRX 556 rifle, Crowex Midas watch, Kamacho truck."],
    payoff:"Safe + rifle + watch + truck", img:"assets/cs-tips52.webp", full:"assets/cheatsheets/tips52_leonida_carrier_safe_9256_cheatsheet.jpg" },
  { id:"tips53", title:"Druthers State Bank · Up to $45K",
    where:"Druthers State Bank · Belville · Ch. 3+",
    facts:["<b>Safe: no fixed code</b>. Threaten staff for it, or sticky bomb.","Ch. 3 “Credit Check” (Dye Pack Jammer). High security.","Fence the marked bills with Yasmani."],
    payoff:"Drawers + safe = $15K–$45K", img:"assets/cs-tips53.webp", full:"assets/cheatsheets/tips53_druthers_state_bank_cheatsheet.jpg" },
];

document.addEventListener("DOMContentLoaded", () => {
  if (!SHOW_REVIEW_FLAGS) document.body.classList.add("no-review");
  // Loading screen -> one scan sweep
  const ready = () => document.body.classList.add("ready");
  if (document.readyState === "complete") setTimeout(ready, 900);
  else window.addEventListener("load", () => setTimeout(ready, 600));
  setTimeout(ready, 2500); // never block on slow assets

  // Render cheat sheet cards
  const wrap = document.getElementById("sheets");
  wrap.innerHTML = SHEETS.map(s => `
    <article class="sheet panel" id="sheet-${s.id}">
      <button class="sheet__thumb" type="button" data-open="${s.id}" aria-label="Open ${s.title} cheat sheet">
        <img src="${s.img}" alt="${s.title} cheat sheet" width="720" height="1280" loading="lazy">
      </button>
      <div>
        <h3>${s.title}</h3>
        <p class="sheet__meta">📍 ${s.where}</p>
        <ul class="sheet__facts">${s.facts.map(f => `<li>${f}</li>`).join("")}</ul>
        <div class="sheet__actions">
          <button class="btn btn--sm" type="button" data-open="${s.id}">View sheet</button>
          <a class="btn btn--sm btn--ghost" href="${s.full}" download>Save</a>
        </div>
      </div>
    </article>`).join("");

  // Lightbox
  const lb = document.getElementById("lightbox");
  const open = id => {
    const s = SHEETS.find(x => x.id === id); if (!s) return;
    document.getElementById("lightbox-img").src = s.full;
    document.getElementById("lightbox-img").alt = s.title + " cheat sheet";
    document.getElementById("lightbox-title").textContent = s.title;
    document.getElementById("lightbox-dl").href = s.full;
    lb.showModal ? lb.showModal() : lb.setAttribute("open", "");
  };
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-open]"); if (b) open(b.dataset.open);
  });
  lb.querySelector(".lightbox__close").onclick = () => lb.close();
  lb.addEventListener("click", e => { if (e.target === lb) lb.close(); });

  // Map pins -> highlight card + open sheet
  document.querySelectorAll(".pin").forEach(p => p.addEventListener("click", () => {
    const card = document.getElementById("sheet-" + p.dataset.sheet);
    document.querySelectorAll(".sheet").forEach(c => c.classList.remove("is-hit"));
    card.classList.add("is-hit");
    open(p.dataset.sheet);
  }));

  // Package "Choose" -> preselect budget
  document.querySelectorAll("[data-pkg]").forEach(a => a.addEventListener("click", () => {
    document.getElementById("budget").value = a.dataset.pkg;
  }));

  // TODO affiliate links: don't jump to top
  document.querySelectorAll("[data-todo]").forEach(a => a.addEventListener("click", e => {
    e.preventDefault(); a.querySelector(".gear__cta").firstChild.textContent = "Link coming soon ";
  }));

  // Forms
  document.querySelectorAll("form[data-form]").forEach(form => form.addEventListener("submit", async e => {
    e.preventDefault();
    const msg = form.querySelector(".form-msg");
    msg.className = "form-msg"; msg.textContent = "";
    if (!form.checkValidity()) { form.reportValidity(); return; }
    const data = Object.fromEntries(new FormData(form));
    if (data.company) return;            // honeypot: bots fill this, humans don't
    delete data.company;
    data.form = form.dataset.form;       // "newsletter" or "contract"
    const btn = form.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      const endpoint = FORM_ENDPOINTS[data.form] || "";
      if (!endpoint) {
        msg.classList.add("is-err");
        msg.textContent = data.form === "newsletter"
          ? "Sign-up is coming soon. DM us on TikTok @OpenWorldOps and we'll get you in."
          : "The contract form is coming soon. DM us on TikTok @OpenWorldOps and we'll take it from there.";
        return;
      }
      await submitForm(data, endpoint);
      msg.classList.add("is-ok");
      msg.textContent = data.form === "newsletter"
        ? "You're in the crew. 📸 Watch your inbox for the next cheat sheet."
        : "Contract received. We'll get back to you within a few days.";
      form.reset();
    } catch (err) {
      msg.classList.add("is-err");
      msg.textContent = "Couldn't send that. Try again in a minute, or DM us on TikTok @OpenWorldOps.";
    } finally { btn.disabled = false; }
  }));
});

async function submitForm(data, endpoint) {
  if (!endpoint) throw new Error("NO_ENDPOINT");
  if (endpoint.startsWith("mailto:")) {
    const subject = data.form === "newsletter" ? "Join the Crew" : "New contract: " + (data.promote || "");
    const body = Object.entries(data).map(([k, v]) => `${k}: ${v}`).join("\n");
    window.location.href = `${endpoint}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    return;
  }
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  const payload = await res.json().catch(() => ({}));
  if (payload && payload.ok === false) throw new Error("Form rejected");
}
