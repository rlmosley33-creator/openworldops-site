// LOCAL PREVIEW ONLY (loaded only on localhost with ?mock=1). Fakes Supabase + Stripe in localStorage
// with the same rules as the real backend, so the pages can be clicked through before the backend exists.
// Rules mirrored (Dec 14 2026): cheat sheets = free, unlimited full-size downloads for everyone, no account;
// free account = 5 guide PDF downloads a week on the site (resets Monday) + ONE random guide emailed at sign-up (not counted);
// paid = unlimited guide PDFs on the site; free also = ONE guide emailed each Monday; unsubscribe = no email.
(() => {
  const K = "owo-mock-db";
  const load = () => JSON.parse(localStorage.getItem(K) || '{"users":{},"dl":[],"sheetDl":[],"sends":[],"session":null}');
  const save = (d) => localStorage.setItem(K, JSON.stringify(d));
  const listeners = [];
  const emit = (ev, s) => listeners.forEach((f) => f(ev, s));
  const sess = (u) => u ? { access_token: "mock", user: { id: u.id, email: u.email, email_confirmed_at: u.confirmed, user_metadata: u.meta } } : null;
  const num = (s) => +((s.match(/^t(\d+)/) || [])[1] || 0);
  const nextMonday8 = () => { // next Monday 08:00 America/Los_Angeles (approximate via local-tz math)
    const now = new Date(); const p = new Date(now.toLocaleString("en-US", { timeZone: "America/Los_Angeles" })); const off = now - p;
    const day = (p.getDay() + 6) % 7; const m = new Date(p); m.setHours(8, 0, 0, 0); m.setDate(p.getDate() - day);
    if (p >= m) m.setDate(m.getDate() + 7); return new Date(m.getTime() + off).toISOString();
  };
  const weekStart = () => { const p = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles" })); const day = (p.getDay() + 6) % 7; p.setHours(0, 0, 0, 0); p.setDate(p.getDate() - day); return p.getTime() - (new Date(new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles" })) - new Date()); };
  const usedThisWeek = (d, u) => d.dl.filter((x) => x.u === u.id && (x.src || "site") === "site" && new Date(x.t).getTime() >= weekStart()).length;
  const status = (d, u) => {
    const sent = d.sends.filter((x) => x.u === u.id && !x.gift).sort((a, b) => b.t.localeCompare(a.t))[0];
    const paid = u.membership === "unlimited";
    const used = usedThisWeek(d, u);
    return { ok: true, first_name: u.meta.first_name, membership: u.membership, can_download_sheets: true, can_download_guides: paid || used < 5,
      free_guide_limit: 5, free_guides_used: paid ? null : used, free_guides_remaining: paid ? null : Math.max(5 - used, 0), free_guides_reset_at: new Date(weekStart() + 7 * 864e5).toISOString(),
      weekly_email: u.optIn !== false && !paid, weekly_pick: u.pick || null, next_weekly_at: nextMonday8(), last_weekly_slug: sent?.s || null,
      cancel_at_period_end: !!u.cancelAt, renews_or_ends_at: u.paidUntil || null, has_billing: !!u.cus, newsletter_opt_in: u.optIn !== false };
  };
  const me = (d) => d.users[d.session];
  window.OWO_MOCK_CLIENT = {
    auth: {
      async getSession() { const d = load(); return { data: { session: sess(d.users[d.session]) } }; },
      onAuthStateChange(f) { listeners.push(f); },
      async signUp({ email, password, options }) {
        const d = load(); if (Object.values(d.users).some((u) => u.email === email)) return { error: { message: "User already registered" } };
        const id = crypto.randomUUID(); d.users[id] = { id, email, password, meta: options.data, membership: "free", optIn: !!options.data.newsletter_opt_in, confirmed: new Date().toISOString() };
        d.session = id;
        const guides = (await (await fetch("/members/guides.json")).json()).guides;   // sign-up gift: one random guide, emailed
        const g = guides[Math.floor(Math.random() * guides.length)]; const token = crypto.randomUUID();
        d.sends.push({ u: id, s: g.slug, token, t: new Date().toISOString(), gift: true });
        d.giftLog = (d.giftLog || []).concat(`MOCK EMAIL to ${email}: "Your free Open World Ops guide: ${g.title}". Link: members.html?mock=1&pdf=${token}`);
        save(d); return { data: { session: sess(d.users[id]) } };
      },
      async signInWithPassword({ email, password }) {
        const d = load(); const u = Object.values(d.users).find((x) => x.email === email && x.password === password);
        if (!u) return { error: { message: "Invalid login credentials" } }; d.session = u.id; save(d); return { data: { session: sess(u) } };
      },
      async signOut() { const d = load(); d.session = null; save(d); emit("SIGNED_OUT", null); return {}; },
      async resend() { return {}; }, async resetPasswordForEmail() { return {}; }, async updateUser() { return {}; },
    },
    async rpc(name, args = {}) {
      const d = load(); const u = me(d);
      const pollOptions = [
        { id: "rdr2", label: "Red Dead Redemption 2", subtitle: "New Hanover · The Heartlands", sort_order: 1 },
        { id: "gtav", label: "Grand Theft Auto V", subtitle: "Los Santos · San Andreas", sort_order: 2 },
        { id: "cyberpunk", label: "Cyberpunk 2077", subtitle: "Night City", sort_order: 3 },
        { id: "spiderman2", label: "Marvel's Spider-Man 2", subtitle: "New York", sort_order: 4 },
        { id: "ghostsushima", label: "Ghost of Tsushima", subtitle: "Izuhara · Tsushima", sort_order: 5 },
        { id: "totk", label: "Zelda: Tears of the Kingdom", subtitle: "Hyrule · The Depths", sort_order: 6 },
      ];
      const pollSnapshot = () => {
        d.pollVotes = d.pollVotes || {};
        const counts = {};
        Object.values(d.pollVotes).forEach((id) => { counts[id] = (counts[id] || 0) + 1; });
        return { ok: true, id: "next-featured-game", question: "Which game should Open World Ops feature next?",
          status: "open", total_votes: Object.keys(d.pollVotes).length, my_vote: u ? (d.pollVotes[u.id] || null) : null,
          options: pollOptions.map((o) => ({ ...o, votes: counts[o.id] || 0 })) };
      };
      if (name === "get_next_game_poll") return { data: pollSnapshot() };
      if (!u) return { error: { message: "auth" } };
      if (name === "get_download_status") return { data: status(d, u) };
      if (name === "set_weekly_pick") { u.pick = args.p_slug || null; save(d); return { data: { ok: true, weekly_pick: u.pick } }; }
      if (name === "set_newsletter_opt_in") { u.optIn = !!args.p_opt_in; save(d); return { data: null }; }
      if (name === "cast_next_game_vote") {
        if (!pollOptions.some((o) => o.id === args.p_option_id)) return { data: { ok: false, code: "bad_option", message: "That isn't a valid choice." } };
        d.pollVotes = d.pollVotes || {}; d.pollVotes[u.id] = args.p_option_id; save(d); return { data: pollSnapshot() };
      }
      return { error: { message: "unknown rpc " + name } };
    },
    // Simulates the Monday 08:00 PT edge function for the signed-in free member (what plan_weekly_sends + send-weekly-pdf do).
    async __runWeekly() {
      const d = load(); const u = me(d); if (!u) return "Log in first.";
      const st = status(d, u); if (!st.weekly_email) return u.membership === "unlimited" ? "Members aren't in the free weekly email." : "You're unsubscribed, so no email is sent.";
      const guides = (await (await fetch("/members/guides.json")).json()).guides;
      const had = d.sends.filter((x) => x.u === u.id && !x.gift).map((x) => x.s);
      let slug = u.pick && guides.some((g) => g.slug === u.pick) && !had.includes(u.pick) ? u.pick : null;
      if (!slug) slug = guides.filter((g) => !had.includes(g.slug)).sort((a, b) => num(b.slug) - num(a.slug))[0]?.slug;
      if (!slug) return "Nothing left to send: you've had every guide.";
      const token = crypto.randomUUID(); d.sends.push({ u: u.id, s: slug, token, t: new Date().toISOString() }); if (u.pick === slug) u.pick = null; save(d);
      const title = guides.find((g) => g.slug === slug).title;
      return `MOCK EMAIL to ${u.email}: “Your free Open World Ops guide this week: ${title}”. Link: members.html?mock=1&pdf=${token}`;
    },
    // Simulates "new PDF just dropped" for the signed-in member: paid -> direct PDF link, free -> notice + weekly-pick link.
    async __runDrop() {
      const d = load(); const u = me(d); if (!u) return "Log in first.";
      if (u.optIn === false) return "You're unsubscribed, so no new-PDF email is sent.";
      const guides = (await (await fetch("/members/guides.json")).json()).guides;
      const g = [...guides].sort((a, b) => num(b.slug) - num(a.slug))[0];
      d.drops = d.drops || []; if (d.drops.some((x) => x.u === u.id && x.s === g.slug)) return "Already emailed about this PDF (never twice).";
      const token = crypto.randomUUID(); d.drops.push({ u: u.id, s: g.slug, token }); d.sends.push({ u: u.id, s: g.slug, token, t: new Date(0).toISOString() }); save(d);
      return u.membership === "unlimited"
        ? `MOCK EMAIL (member): “New field guide just dropped: ${g.title}”. Direct link: members.html?mock=1&pdf=${token}`
        : `MOCK EMAIL (free): “New field guide just dropped: ${g.title} (make it your weekly pick)”. Link: members.html?mock=1&pick=${g.slug}#guide-${g.slug}`;
    },
    functions: {
      async invoke(fn, { body }) {
        const d = load(); const u = me(d);
        if (fn === "redeem-weekly-pdf") {
          const s = d.sends.find((x) => x.token === body.token);
          return { data: s ? { ok: true, title: s.s, url: "#mock-weekly-download-" + s.s } : { ok: false, message: "That link isn't valid." } };
        }
        if (fn === "get-cheatsheet-url") {   // free and unlimited for everyone, signed in or not
          d.sheetDl.push({ u: u ? u.id : null, s: body.slug, t: new Date().toISOString() }); save(d);
          return { data: { ok: true, title: body.slug, url: "#mock-sheet-download-" + body.slug } };
        }
        if (!u) return { data: { ok: false, code: "auth", message: "Please log in first." } };
        if (fn === "get-guide-url") {
          const paid = u.membership === "unlimited"; const used = usedThisWeek(d, u);
          if (!paid && used >= 5) return { data: { ok: false, code: "limit", used, remaining: 0, limit: 5, resets_at: new Date(weekStart() + 7 * 864e5).toISOString(), message: "You've used all 5 free guide downloads for this week. They reset Monday. Become a member for $4.99/mo to download any guide, any time." } };
          d.dl.push({ u: u.id, s: body.slug, t: new Date().toISOString(), src: "site" }); save(d);
          return { data: paid ? { ok: true, title: body.slug, url: "#mock-download-" + body.slug } : { ok: true, title: body.slug, url: "#mock-download-" + body.slug, used: used + 1, remaining: 4 - used, limit: 5 } };
        }
        if (fn === "create-checkout-session") {
          if (!confirm("MOCK Stripe Checkout (test mode): pay $4.99/mo with test card 4242 4242 4242 4242?")) return { data: { message: "Checkout canceled." } };
          u.membership = "unlimited"; u.cus = "cus_mock"; u.paidUntil = new Date(Date.now() + 30 * 864e5).toISOString(); save(d);
          return { data: { url: "/members.html?mock=1&upgraded=1" } };
        }
        if (fn === "create-portal-session") {
          if (confirm("MOCK Stripe portal: cancel the subscription now (simulates the period ending)?")) { u.membership = "free"; u.cancelAt = null; u.paidUntil = null; save(d); }
          return { data: { url: "/members.html?mock=1" } };
        }
      },
    },
  };
})();
