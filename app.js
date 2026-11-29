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

/* Cheat sheets (home tiles, map pins, lightbox) live in assets/sheets.js; data comes from library.json. */
document.addEventListener("DOMContentLoaded", () => {
  if (!SHOW_REVIEW_FLAGS) document.body.classList.add("no-review");
  // Short loading screen -> one scan sweep (transform-only, so it can't cause layout shift)
  const ready = () => document.body.classList.add("ready");
  if (document.readyState === "complete") setTimeout(ready, 150);
  else window.addEventListener("load", () => setTimeout(ready, 150));
  setTimeout(ready, 1200); // never block on slow assets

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
        ? "You’re signed up. 📸 Watch your inbox for the next cheat sheet."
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
    const subject = data.form === "newsletter" ? "Get free cheat sheets" : "New contract: " + (data.promote || "");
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
