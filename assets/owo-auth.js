/* Open World Ops: shared account layer for members.html and cheatsheets.html.
   Cheat sheets -> free and unlimited for everyone. Free account -> 5 field guide downloads a week + one random guide emailed at sign-up.
   Member ($4.99/mo) -> unlimited field guide PDFs on the site.
   Needs member-config.js (+ vendor/supabase.js). Exposes window.OWOAuth. */
(() => {
  const C = window.OWO_MEMBERS || {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
  const params = new URLSearchParams(location.search);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const A = { C, $, $$, esc, sb: null, session: null, status: null, listeners: [], afterLogin: null, pageActions: {} };
  window.OWOAuth = A;

  A.configured = () => !!(C.enabled && A.sb);
  A.fmtWhen = (iso) => !iso ? "Monday" : new Date(iso).toLocaleString("en-US", { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Los_Angeles", timeZoneName: "short" });
  A.fmtDate = (iso) => iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" }) : "";
  A.notice = (msg, kind = "") => {
    const n = $("#notice"); if (!n) return;
    if (!msg) { n.hidden = true; return; }
    n.className = "notice " + kind; n.textContent = msg; n.hidden = false;
  };
  A.syncLock = () => {
    const on = $$("dialog[open]").length > 0;
    document.documentElement.classList.toggle("owo-modal-open", on);
    document.body.classList.toggle("owo-modal-open", on);
  };
  A.open = (id) => {
    const d = $(id);
    if (!d || d.open) return;
    d.showModal();
    A.syncLock();
  };
  A.closeAll = () => { $$("dialog[open]").forEach((d) => d.close()); A.syncLock(); };
  A.on = (fn) => A.listeners.push(fn);
  A.signedIn = () => !!(A.session && A.status?.ok);

  A.invoke = async (fn, body) => {
    const { data, error } = await A.sb.functions.invoke(fn, { body: body || {} });
    if (error) {
      let payload = null;
      try { payload = await error.context?.json(); } catch { /* ignore */ }
      return payload || { ok: false, error: "network", message: "Something went wrong. Try again." };
    }
    return data;
  };

  A.renderAcct = () => {
    const a = $("#acct"); if (!a) return;
    if (!A.configured()) { a.innerHTML = `<span class="tag tag--warn">Coming soon</span>`; return; }
    if (!A.session) { a.innerHTML = `<button class="btn btn--sm btn--ghost" data-action="login">Log in</button><button class="btn btn--sm" data-action="signup">Sign up free</button>`; return; }
    const name = A.status?.first_name || A.session.user?.user_metadata?.first_name || "member";
    a.innerHTML = `<span class="acct__who">Signed in as <b>${esc(name)}</b></span><button class="btn btn--sm btn--ghost" data-action="logout">Log out</button>`;
  };

  A.refresh = async () => {
    A.status = null;
    if (A.sb && A.session) {
      const { data, error } = await A.sb.rpc("get_download_status");
      if (!error) A.status = data;
    }
    A.renderAcct();
    A.listeners.forEach((f) => f());
  };

  async function signup(form) {
    const f = Object.fromEntries(new FormData(form));
    const msg = form.querySelector(".form-msg");
    const say = (t, k = "err") => { msg.textContent = t; msg.className = "form-msg " + k; };
    if (!f.first_name?.trim() || !f.last_name?.trim()) return say("Please add your first and last name.");
    if (!/^\S+@\S+\.\S+$/.test(f.email || "")) return say("Please enter a valid email.");
    if ((f.password || "").length < 8) return say("Password needs at least 8 characters.");
    if (!form.terms.checked) return say("Please agree to the Terms to create an account.");
    say("Creating your account…", "");
    const now = new Date().toISOString();
    const { data, error } = await A.sb.auth.signUp({
      email: f.email.trim(), password: f.password,
      options: {
        emailRedirectTo: C.redirectUrl,
        data: { first_name: f.first_name.trim(), last_name: f.last_name.trim(), newsletter_opt_in: form.newsletter.checked, terms_accepted_at: now, terms_version: C.termsVersion },
      },
    });
    if (error) return say(/registered|exists/i.test(error.message) ? "That email already has an account. Try logging in." : error.message);
    if (data?.session) { A.session = data.session; A.closeAll(); A.notice(`Welcome to the crew, ${f.first_name.trim()}! You can download full-size cheat sheets now.`, "ok"); }
    else { A.closeAll(); A.notice(`Almost there: we sent a confirmation link to ${f.email.trim()}. Click it, then come back to download.`, "ok"); }
    form.reset(); form.newsletter.checked = true;
    await A.refresh(); runAfterLogin();
  }

  async function login(form) {
    const f = Object.fromEntries(new FormData(form));
    const msg = form.querySelector(".form-msg");
    msg.textContent = "Logging in…"; msg.className = "form-msg";
    const { data, error } = await A.sb.auth.signInWithPassword({ email: (f.email || "").trim(), password: f.password || "" });
    if (error) { msg.textContent = /confirm/i.test(error.message) ? "Please confirm your email first (check your inbox)." : "Wrong email or password."; msg.className = "form-msg err"; return; }
    A.session = data.session; A.closeAll(); form.reset(); msg.textContent = "";
    await A.refresh(); runAfterLogin();
  }
  function runAfterLogin() { const f = A.afterLogin; A.afterLogin = null; if (f && A.signedIn()) f(); }

  /* Gate for anything that needs a free account. why = sentence shown in the sign-up dialog. Returns true if allowed now. */
  A.requireAccount = (why, then) => {
    if (!A.configured()) return false;
    if (!A.session) {
      A.afterLogin = then || null;
      const w = $("#signup-why"); if (w) w.textContent = why || "Create a free account to continue.";
      A.open("#dlg-signup"); return false;
    }
    if (!A.status?.ok) { A.notice("Please confirm your email first (check your inbox), then try again.", "err"); return false; }
    return true;
  };

  A.init = async () => {
    if (A._init) return A._init;
    A._init = A._doInit();
    return A._init;
  };
  A._doInit = async () => {
    if (isLocal && params.get("mock") === "1") {
      await new Promise((ok) => { const s = document.createElement("script"); s.src = "/assets/dev/members-mock.js"; s.onload = ok; document.head.append(s); });
      A.sb = window.OWO_MOCK_CLIENT; C.enabled = true; C.unlimitedCheckout = true; A.mock = true;
    } else if (C.enabled && C.supabaseUrl && C.supabaseKey && window.supabase) {
      A.sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "owo-members-auth" },
      });
    }
    wire();
    if (A.sb) {
      const { data } = await A.sb.auth.getSession();
      A.session = data?.session || null;
      A.sb.auth.onAuthStateChange(async (ev, s) => {
        A.session = s;
        if (ev === "PASSWORD_RECOVERY") {
          const pw = prompt("Choose a new password (at least 8 characters):");
          if (pw && pw.length >= 8) {
            const { error } = await A.sb.auth.updateUser({ password: pw });
            A.notice(error ? "Couldn't update the password. Try the reset link again." : "Password updated. You're signed in.", error ? "err" : "ok");
          }
        }
        A.refresh();
      });
    }
    await A.refresh();
  };

  function wire() {
    document.addEventListener("click", async (e) => {
      const t = e.target.closest("[data-action],[data-close]"); if (!t) return;
      if (t.dataset.close !== undefined) { if (t.matches("a")) e.preventDefault(); return t.closest("dialog").close(); }
      const a = t.dataset.action;
      if (t.matches("a")) e.preventDefault();
      if (A.pageActions[a]) return A.pageActions[a](t);
      if (!A.configured() && a !== "refresh") return;
      if (a === "signup") { A.closeAll(); const w = $("#signup-why"); if (w && !t.closest("dialog")) w.textContent = "Free: 5 field guide downloads a week + a random guide emailed when you sign up. Cheat sheets are free for everyone."; A.open("#dlg-signup"); }
      else if (a === "login") { A.closeAll(); A.open("#dlg-login"); }
      else if (a === "logout") { await A.sb.auth.signOut(); A.session = null; A.notice(""); A.refresh(); }
      else if (a === "refresh") A.refresh();
      else if (a === "resend") {
        const { error } = await A.sb.auth.resend({ type: "signup", email: A.session.user.email, options: { emailRedirectTo: C.redirectUrl } });
        A.notice(error ? "Couldn't resend yet. Wait a minute and try again." : "Sent. Check your inbox (and spam).", error ? "err" : "ok");
      }
    });
    $("#form-signup")?.addEventListener("submit", (e) => { e.preventDefault(); signup(e.target); });
    $("#form-login")?.addEventListener("submit", (e) => { e.preventDefault(); login(e.target); });
    $("#forgot")?.addEventListener("click", async (e) => {
      e.preventDefault();
      const email = $("#form-login").email.value.trim(), msg = $("#form-login .form-msg");
      if (!email) { msg.textContent = "Type your email above first."; msg.className = "form-msg err"; return; }
      await A.sb.auth.resetPasswordForEmail(email, { redirectTo: C.redirectUrl });
      msg.textContent = "If that email has an account, a reset link is on its way."; msg.className = "form-msg ok";
    });
    $$("dialog.mdialog").forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) d.close(); }));
    $$("dialog").forEach((d) => d.addEventListener("close", () => A.syncLock()));
  };

  // Start on every page that loads this file so homepage vote/download can open the same modal.
  A.init();
})();
