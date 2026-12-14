// send-signup-guide: the sign-up gift (Rory, Dec 14 2026). Each NEW free member gets ONE random guide PDF emailed
// right after their email is confirmed. The members-table trigger owo_signup_guide_email calls this with
// { "user_id": "<uuid>" }; the retry cron (owo-signup-guide-email-retry, every 15 min) calls ?sweep=1 to retry
// anything still pending/failed. plan_signup_guide_send picks the random guide once per member (unique user_id),
// so nobody gets the gift twice. The link is members.html?pdf=<token>, redeemed by redeem-weekly-pdf, valid 7 days.
// The gift never counts toward the 5 free site downloads a week.
//
// Auth: header x-cron-secret must equal CRON_SECRET (verify_jwt=false).
// ?dry=1 lists what would be sent and writes nothing. ?to=<address> (with a user_id or sweep) sends to that address
// instead, for testing against the bot inbox.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { buildSignupEmail, type Send } from "./lib.ts";

const j = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return j({ error: "unauthorized" }, 401);
  const q = new URL(req.url).searchParams;
  let userId: string | null = null;
  try { userId = String((await req.json())?.user_id || "") || null; } catch { /* no body */ }
  if (userId && !/^[0-9a-f-]{36}$/i.test(userId)) return j({ error: "bad_user_id" }, 400);
  const sweep = q.get("sweep") === "1";
  const dry = q.get("dry") === "1";
  if (!userId && !sweep && q.get("test") !== "1") return j({ error: "user_id_or_sweep_required" }, 400);
  const testTo = q.get("to") || "";
  // Test helper: send ONE sample gift email (random guide, preview link that can't be redeemed) to the bot inbox only.
  if (q.get("test") === "1") {
    if (testTo !== "rlmosley33-pm42xe@mail.grokbot.com") return j({ error: "test_recipient_not_allowed" }, 400);
    const url0 = Deno.env.get("SUPABASE_URL")!;
    const adm = createClient(url0, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data: gs } = await adm.from("guides").select("slug,title").eq("active", true);
    if (!gs?.length) return j({ error: "no_guides" }, 500);
    const g = gs[Math.floor(Math.random() * gs.length)];
    const rk = Deno.env.get("RESEND_API_KEY"), fr = Deno.env.get("EMAIL_FROM");
    if (!rk || !fr) return j({ sent: 0, reason: "email_not_configured" });
    const sample = { send_id: "test", token: "00000000-0000-4000-8000-000000000000", guide_slug: g.slug, title: g.title,
      email: testTo, first_name: "Test", unsubscribe_token: "00000000-0000-4000-8000-000000000000" } as Send;
    const mail = buildSignupEmail(sample, Deno.env.get("SITE_URL") || "https://openworldops.com", `${url0}/functions/v1`);
    const r = await fetch("https://api.resend.com/emails", { method: "POST",
      headers: { Authorization: `Bearer ${rk}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: fr, to: [testTo], subject: `[TEST] ${mail.subject}`, html: mail.html, text: mail.text }) });
    const body = await r.json().catch(() => ({}));
    return j({ test: true, guide: g.slug, ok: r.ok, status: r.status, id: body?.id ?? null, error: r.ok ? null : body }, r.ok ? 200 : 502);
  }

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: plan, error } = await admin.rpc("plan_signup_guide_send", { p_user: sweep ? null : userId, p_dry: dry });
  if (error) { console.error("plan_signup_guide_send", error.message); return j({ error: "plan_failed" }, 500); }
  if (dry) return j(plan);

  const resendKey = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("EMAIL_FROM");
  if (!resendKey || !from) return j({ sent: 0, reason: "email_not_configured" });
  const site = Deno.env.get("SITE_URL") || "https://openworldops.com";
  const fnBase = `${url}/functions/v1`;
  let sent = 0, failed = 0;
  for (const s of (plan.sends || []) as Send[]) {
    if (!s.send_id) continue;
    const mail = buildSignupEmail(s, site, fnBase);
    try {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json", "Idempotency-Key": `owo-signup-${s.send_id}` },
        body: JSON.stringify({ from, to: [testTo || s.email], subject: mail.subject, html: mail.html, text: mail.text,
          headers: { "List-Unsubscribe": `<${mail.unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }),
      });
      const body = await r.json().catch(() => ({}));
      if (r.ok) { sent++; if (!testTo) await admin.rpc("mark_signup_guide_send", { p_id: s.send_id, p_ok: true, p_provider_id: body?.id ?? null }); }
      else { failed++; if (!testTo) await admin.rpc("mark_signup_guide_send", { p_id: s.send_id, p_ok: false, p_error: `${r.status} ${body?.message ?? ""}` }); }
    } catch (e) {
      failed++; if (!testTo) await admin.rpc("mark_signup_guide_send", { p_id: s.send_id, p_ok: false, p_error: String(e) });
    }
  }
  return j({ sent, failed });
});
