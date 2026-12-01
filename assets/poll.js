/* Next-game poll: public results, one vote per signed-in confirmed account.
   Uses OWOAuth.sb when present (members page); otherwise a client from member-config.js
   with the same storage key, so a session from the members page still counts on the home page. */
(() => {
  const POLL_ID = "next-featured-game";
  const C = window.OWO_MEMBERS || {};
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const pad = (n) => String(n).padStart(2, "0");

  let sb = null;
  let root = null;
  let state = null;
  let signedIn = false;
  let busy = false;
  let msg = "";
  let msgKind = "";

  function client() {
    if (window.OWOAuth?.sb) return window.OWOAuth.sb;
    if (C.supabaseUrl && C.supabaseKey && window.supabase) {
      return window.supabase.createClient(C.supabaseUrl, C.supabaseKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: "owo-members-auth" },
      });
    }
    return null;
  }

  function voteHref() {
    return "/members.html#next-game";
  }

  function say(text, kind) { msg = text || ""; msgKind = kind || ""; }

  function render() {
    if (!root) return;
    if (!state) {
      root.innerHTML = `<p class="poll__meta">Loading the poll…</p>`;
      return;
    }
    if (!state.ok) {
      root.innerHTML = `<p class="poll__meta">The poll isn't available right now. Try again in a bit.</p>`;
      return;
    }
    const total = state.total_votes || 0;
    const open = state.status === "open";
    const opts = state.options || [];
    const lead = Math.max(0, ...opts.map((o) => o.votes || 0));
    const list = opts.map((o, i) => {
      const votes = o.votes || 0;
      const pct = total ? Math.round((votes / total) * 100) : 0;
      const mine = state.my_vote === o.id;
      const classes = ["poll__opt"];
      if (mine) classes.push("is-mine");
      if (total && votes === lead && votes > 0) classes.push("is-lead");
      const title = mine ? "Your vote" : (open && signedIn ? `Vote for ${o.label}` : o.label);
      return `<button class="${classes.join(" ")}" type="button" data-option="${esc(o.id)}" style="--pct:${pct}%" ${!open || busy ? "disabled" : ""} aria-pressed="${mine ? "true" : "false"}" title="${esc(title)}">
        <span class="poll__bar" aria-hidden="true"></span>
        <span class="poll__top">
          <span class="poll__no">${pad(i + 1)}</span>
          <span class="poll__name"><b>${esc(o.label)}</b><small>${esc(o.subtitle || "")}</small></span>
          <span class="poll__count">${total ? pct + "%" : "—"}<em>${votes} vote${votes === 1 ? "" : "s"}</em></span>
        </span>
      </button>`;
    }).join("");

    let cta = "";
    if (!open) {
      cta = `<p class="poll__cta">This poll is closed. The results above stand.</p>`;
    } else if (signedIn) {
      cta = state.my_vote
        ? `<p class="poll__cta">Your vote is in. You can change it any time while the poll is open.</p>`
        : `<p class="poll__cta">Tap a game to cast your vote. One vote per account.</p>`;
    } else {
      cta = `<p class="poll__cta">Results are live. <a href="${voteHref()}" data-action="signup">Sign in with a free account to vote</a> — one vote per account. Paid members can vote too.</p>`;
    }
    const status = `<p class="poll__meta">${total} vote${total === 1 ? "" : "s"} so far · GTA 6 stays the current mission</p>`;
    const live = msg ? `<p class="poll__msg ${esc(msgKind)}" role="status" aria-live="polite">${esc(msg)}</p>` : `<p class="poll__msg" role="status" aria-live="polite"></p>`;
    root.innerHTML = `<p class="poll__q">${esc(state.question)}</p>${status}<div class="poll__options" role="list">${list}</div>${live}${cta}`;
  }

  async function refresh() {
    if (!sb) return;
    const { data: sess } = await sb.auth.getSession();
    signedIn = !!(sess && sess.session);
    const { data, error } = await sb.rpc("get_next_game_poll", { p_poll_id: POLL_ID });
    if (error || !data) {
      state = { ok: false };
    } else {
      state = data;
    }
    render();
  }

  async function vote(optionId) {
    if (busy || !state || state.status !== "open") return;
    if (!signedIn) {
      if (typeof window.OWOAuth?.requireAccount === "function") {
        const ok = window.OWOAuth.requireAccount("Create a free account to vote on the next game we feature.", () => vote(optionId));
        if (!ok) return;
      } else {
        location.href = voteHref();
        return;
      }
    }
    busy = true;
    say("");
    render();
    const { data, error } = await sb.rpc("cast_next_game_vote", { p_option_id: optionId, p_poll_id: POLL_ID });
    busy = false;
    if (error || !data?.ok) {
      const code = data?.code || "";
      if (code === "auth") {
        if (typeof window.OWOAuth?.requireAccount === "function") {
          window.OWOAuth.requireAccount("Create a free account to vote on the next game we feature.", () => vote(optionId));
        } else {
          location.href = voteHref();
        }
        say("");
        render();
        return;
      }
      say(data?.message || "Couldn't save your vote. Try again.", "err");
      await refresh();
      return;
    }
    state = data;
    signedIn = true;
    say("Vote saved.", "ok");
    render();
  }

  async function mount(el) {
    root = el;
    if (!root) return;
    sb = client();
    if (!sb) {
      root.innerHTML = `<p class="poll__meta">The poll isn't wired on this preview. <a href="${voteHref()}">Open the Field Guides page</a> to vote when accounts are on.</p>`;
      return;
    }
    root.addEventListener("click", (e) => {
      const t = e.target.closest("[data-option]");
      if (!t || !root.contains(t)) return;
      vote(t.dataset.option);
    });
    if (window.OWOAuth?.on) window.OWOAuth.on(() => { say(""); refresh(); });
    await refresh();
  }

  window.OWOPoll = { mount, refresh };

  document.addEventListener("DOMContentLoaded", () => {
    const el = document.getElementById("next-game-poll");
    if (!el) return;
    // members.js mounts this after OWOAuth.init() so the same client/session is reused.
    if (document.body.classList.contains("members-page")) return;
    const start = () => mount(el);
    if (window.OWOAuth?.init) window.OWOAuth.init().then(start, start);
    else start();
  });
})();
