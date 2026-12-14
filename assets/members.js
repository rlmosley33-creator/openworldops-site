/* Open World Ops members page: field guide library.
   Paid members ($4.99/mo): unlimited PDF downloads here. Free account: 5 guide downloads a week (resets Monday), plus ONE guide emailed each week (their pick,
   or the newest they haven't had) + full-size cheat sheets on /cheatsheets.html. Account basics live in owo-auth.js. */
(() => {
  const A = window.OWOAuth, C = A.C, { $, $$, esc, notice, open } = A;
  const params = new URLSearchParams(location.search);
  let guides = [];
  const guideNum = (g) => +((g.slug.match(/^t(\d+)/) || [])[1] || 0);
  const titleOf = (slug) => guides.find((g) => g.slug === slug)?.title || slug;
  const isMember = () => A.status?.membership === "unlimited";

  async function loadGuides() {
    try { guides = (await (await fetch("/members/guides.json", { cache: "no-cache" })).json()).guides || []; }
    catch { guides = []; }
    guides.sort((a, b) => guideNum(b) - guideNum(a));
    $("#guide-count").textContent = guides.length ? `${guides.length} guide${guides.length > 1 ? "s" : ""} · new ones added as each topic drops` : "Guides are on the way.";
    $("#guide-grid").innerHTML = guides.map((g) => `
      <article class="guide panel frame" id="guide-${esc(g.slug)}" data-slug="${esc(g.slug)}">
        <button class="guide__cover" type="button" data-peek="${esc(g.slug)}" aria-label="Preview ${esc(g.title)}">
          <img src="/${esc(g.cover)}" alt="" loading="lazy" decoding="async" width="520" height="673"><span class="guide__peek">Preview</span>
        </button>
        <div class="guide__body">
          <h3>${esc(g.title)}</h3>
          <p class="mono">${g.pages} PAGES · PDF</p>
          <div class="guide__row">
            <button class="btn btn--sm" type="button" data-dl="${esc(g.slug)}">Get this guide</button>
            <button class="btn btn--sm btn--ghost" type="button" data-peek="${esc(g.slug)}">Preview</button>
          </div>
          <span class="guide__got tag tag--ok" hidden>Your pick for Monday</span>
        </div>
      </article>`).join("");
    const hit = location.hash && document.getElementById(location.hash.slice(1));
    if (hit && hit.classList.contains("guide")) { hit.classList.add("is-hit"); hit.scrollIntoView({ block: "center" }); }
  }

  // The label on each guide button depends on who is looking.
  function actionLabel() {
    if (!A.configured()) return "Coming soon";
    if (!A.session) return "Get it free by email";
    return "Download";
  }

  function renderStatus() {
    const el = $("#status");
    const tierBtns = $$(".tier .btn");
    const dlBtns = [...$$("[data-dl]"), $("#peek-dl")];
    const label = actionLabel();
    dlBtns.forEach((b) => { b.disabled = !A.configured(); b.textContent = b.id === "peek-dl" && label === "Download" ? "Download PDF" : label; });
    $("#peek-members").hidden = !A.configured() || isMember();
    $("#mock-tools").hidden = !A.mock;
    if (!A.configured()) {
      el.hidden = false;
      el.innerHTML = `<b>Accounts are coming soon.</b> Preview every guide below. Free accounts will get 5 guide downloads a week, and members can download any guide.`;
      tierBtns.forEach((b) => { b.disabled = true; b.textContent = "Coming soon"; });
      return;
    }
    const [freeBtn, unlBtn] = tierBtns;
    unlBtn.disabled = !C.unlimitedCheckout; unlBtn.textContent = C.unlimitedCheckout ? "Become a member" : "Members coming soon";
    $$(".guide").forEach((c) => c.querySelector(".guide__got").hidden = !(A.status?.ok && !isMember() && A.status.weekly_pick === c.dataset.slug));
    if (!A.session) {
      el.hidden = false; el.innerHTML = `Sign up free to download <b>5 field guides a week</b> and get a random guide emailed to you. Cheat sheets are free for everyone. Already have an account? <a href="#" data-action="login">Log in</a>.`;
      freeBtn.disabled = false; freeBtn.textContent = "Sign up free";
      return;
    }
    freeBtn.disabled = true; freeBtn.textContent = "You're signed in";
    const s = A.status;
    if (!s?.ok) {
      el.hidden = false;
      el.innerHTML = A.session.user?.email_confirmed_at
        ? `Setting up your account… <a href="#" data-action="refresh">Refresh</a>`
        : `Check your inbox to confirm <b>${esc(A.session.user.email)}</b>, then come back here. <a href="#" data-action="resend">Resend email</a>`;
      return;
    }
    el.hidden = false;
    if (isMember()) {
      unlBtn.disabled = true; unlBtn.textContent = "You're a member";
      const when = s.renews_or_ends_at ? (s.cancel_at_period_end ? ` · ends ${A.fmtDate(s.renews_or_ends_at)}` : ` · renews ${A.fmtDate(s.renews_or_ends_at)}`) : "";
      el.innerHTML = `<span class="tag tag--ok">Member</span> Download any guide, as often as you like${esc(when)}. <a href="#" data-action="manage">Manage subscription</a>` +
        `<br><label class="check status__check"><input type="checkbox" id="weekly-toggle" ${s.newsletter_opt_in ? "checked" : ""}> Email me when a new PDF drops</label>`;
      return;
    }
    const next = A.fmtWhen(s.next_weekly_at);
    const lim = s.free_guide_limit ?? 5;
    const left = s.free_guides_remaining ?? lim;
    const resets = s.free_guides_reset_at ? A.fmtDate(s.free_guides_reset_at) : "Monday";
    const pick = s.weekly_pick ? `Your pick: <b>${esc(titleOf(s.weekly_pick))}</b> <a href="#" data-action="clear-pick">Use the newest instead</a>`
                               : `No pick yet, so you'll get the <b>newest guide you haven't had</b>.`;
    el.innerHTML = `<span class="tag">Free</span> <b>${left} of ${lim}</b> free guide downloads left this week · resets ${esc(resets)}.<br>` + (s.weekly_email
      ? `Your free weekly guide arrives by email <b>${esc(next)}</b>. ${pick}`
      : `Weekly guide emails are <b>off</b>.`) +
      `<br><label class="check status__check"><input type="checkbox" id="weekly-toggle" ${s.newsletter_opt_in ? "checked" : ""}> Email me my free weekly guide + new PDF alerts</label>` +
      (s.last_weekly_slug ? `<span class="status__last">Last sent: ${esc(titleOf(s.last_weekly_slug))}</span>` : "") +
      (C.unlimitedCheckout ? ` <a href="#" data-action="unlimited">Become a member to download any guide, any time</a>` : "") +
      (s.has_billing ? ` · <a href="#" data-action="manage">Manage subscription</a>` : "");
  }

  async function guideAction(slug) {
    if (!A.configured()) return;
    if (!A.session) return A.requireAccount(`Create a free account to download 5 field guides a week, including “${titleOf(slug)}”.`, () => guideAction(slug));
    if (!A.status?.ok) return notice("Please confirm your email first (check your inbox), then try again.", "err");
    return download(slug);
  }

  async function pickWeekly(slug) {
    const { data, error } = await A.sb.rpc("set_weekly_pick", { p_slug: slug });
    if (error || !data?.ok) return notice(data?.message || "Couldn't save that. Try again.", "err");
    if (!A.status.weekly_email) await A.sb.rpc("set_newsletter_opt_in", { p_opt_in: true });
    await A.refresh();
    notice(`Done. “${titleOf(slug)}” goes out ${A.fmtWhen(A.status?.next_weekly_at)}.`, "ok");
    document.getElementById("status")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  async function download(slug) {
    const btns = $$(`[data-dl="${slug}"]`); btns.forEach((b) => { b.disabled = true; b.textContent = "Getting it…"; });
    const r = await A.invoke("get-guide-url", { slug });
    btns.forEach((b) => { b.disabled = false; b.textContent = actionLabel(); });
    if (r?.ok && r.url) {
      notice(r.remaining == null ? `Downloading “${r.title}”.` : `Downloading “${r.title}”. ${r.remaining} of ${r.limit} free downloads left this week.`, "ok");
      if (r.remaining != null) A.refresh();
      location.href = r.url; return;
    }
    if (r?.code === "limit" || r?.code === "members_only") {
      $("#members-pick").dataset.slug = slug;
      $("#members-pick").hidden = !A.status?.weekly_email;
      if (r.resets_at && $("#limit-reset")) $("#limit-reset").textContent = A.fmtDate(r.resets_at);
      return open("#dlg-members");
    }
    notice(r?.message || "Couldn't download that guide. Try again.", "err");
  }

  async function goUnlimited() {
    if (!A.configured() || !C.unlimitedCheckout) return;
    if (!A.session) return A.requireAccount("Create a free account first, then become a member.", goUnlimited);
    const r = await A.invoke("create-checkout-session");
    if (r?.url) location.href = r.url; else notice(r?.message || "Couldn't start checkout. Try again.", "err");
  }
  async function manage() {
    const r = await A.invoke("create-portal-session");
    if (r?.url) location.href = r.url; else notice(r?.message || "Couldn't open subscription settings.", "err");
  }
  async function pollUpgrade() {
    notice("Payment received. Unlocking your membership…", "ok");
    for (let i = 0; i < 10; i++) {
      await A.refresh();
      if (isMember()) { notice("You're a member. Download any guide, as often as you like.", "ok"); break; }
      await new Promise((r) => setTimeout(r, 2000));
    }
    history.replaceState(null, "", location.pathname);
  }

  // Link from the weekly email: members.html?pdf=<token>
  async function redeem(token) {
    if (!A.sb) { notice("Guide downloads open when accounts go live.", "err"); return; }
    notice("Getting your guide…", "");
    const r = await A.invoke("redeem-weekly-pdf", { token });
    history.replaceState(null, "", location.pathname);
    if (r?.ok && r.url) { notice(`Downloading “${r.title}”.`, "ok"); location.href = r.url; return; }
    notice(r?.message || "That link isn't valid.", "err");
  }

  // Link from the "new PDF just dropped" email: members.html?pick=<slug>#guide-<slug>
  function newDrop(slug) {
    const g = guides.find((x) => x.slug === slug); if (!g) return;
    const card = document.getElementById("guide-" + slug); if (card) { card.classList.add("is-hit"); card.scrollIntoView({ block: "center" }); }
    notice(isMember() ? `New guide: “${g.title}”. Tap Download.` : `New guide: “${g.title}”. Tap Download to grab it (free accounts get 5 downloads a week).`, "ok");
  }

  function peek(slug) {
    const g = guides.find((x) => x.slug === slug); if (!g) return;
    $("#peek-title").textContent = g.title;
    $("#peek-cover").src = "/" + g.cover; $("#peek-inside").src = "/" + g.preview;
    $("#peek-dl").dataset.slug = slug; $("#peek-members").dataset.slug = slug; open("#peek");
  }

  Object.assign(A.pageActions, {
    unlimited: () => { A.closeAll(); goUnlimited(); },
    manage,
    "clear-pick": async () => { await A.sb.rpc("set_weekly_pick", { p_slug: null }); A.refresh(); },
    "pick-instead": async (t) => { A.closeAll(); pickWeekly(t.dataset.slug || $("#members-pick").dataset.slug); },
    "mock-weekly": async () => { const r = await A.sb.__runWeekly(); notice(r, "ok"); A.refresh(); },
    "mock-drop": async () => { const r = await A.sb.__runDrop(); notice(r, "ok"); A.refresh(); },
  });

  async function main() {
    await A.init();
    if (window.OWOPoll && $("#next-game-poll")) window.OWOPoll.mount($("#next-game-poll"));
    await loadGuides();
    A.on(renderStatus);
    renderStatus();
    document.addEventListener("click", (e) => {
      const t = e.target.closest("[data-dl],[data-peek]"); if (!t) return;
      if (t.dataset.peek) return peek(t.dataset.peek);
      if (t.dataset.dl) return guideAction(t.dataset.dl);
    });
    document.addEventListener("change", async (e) => {
      if (e.target.id !== "weekly-toggle") return;
      await A.sb.rpc("set_newsletter_opt_in", { p_opt_in: e.target.checked });
      await A.refresh();
      notice(e.target.checked ? "Emails are on." : "Emails are off (no weekly guide, no new-PDF alerts). You can turn them back on any time.", "ok");
    });
    $("#peek-dl").addEventListener("click", () => { const s = $("#peek-dl").dataset.slug; $("#peek").close(); guideAction(s); });
    if (params.get("upgraded") === "1") pollUpgrade();
    if (params.get("pdf")) redeem(params.get("pdf"));
    if (params.get("pick")) newDrop(params.get("pick"));
  }
  main();
})();
