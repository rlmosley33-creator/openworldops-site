// send-weekly-pdf: the Monday-morning job. Called hourly on Mondays by pg_cron (see migration 002), acts only in
// the Monday 08:00-08:59 America/Los_Angeles window. For each FREE member with email consent it picks ONE guide
// (their pick, else the newest they haven't been sent), records it in weekly_sends (one row per member per week,
// so it can never double-send), and emails a link to /members.html?pdf=<token> via Resend. The link is redeemed by
// redeem-weekly-pdf into a short-lived signed URL; the PDF itself is never attached or public.
//
// *** NOT ACTIVE: needs a verified sending domain + Resend account (RESEND_API_KEY, EMAIL_FROM). ***
// Until those secrets exist this function returns { sent: 0, reason: "email_not_configured" } and writes nothing.
//
// Auth: header x-cron-secret must equal the CRON_SECRET secret (verify_jwt=false).
// Query/body options: ?dry=1 lists who would get what, sends nothing and writes nothing; ?force=1 skips the time window.
// Secrets: RESEND_API_KEY, EMAIL_FROM (e.g. "Open World Ops <guides@yourdomain>"), SITE_URL, CRON_SECRET.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { buildEmail, inSendWindow, type Send } from "./lib.ts";

const j = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return j({ error: "unauthorized" }, 401);
  const q = new URL(req.url).searchParams;
  const dry = q.get("dry") === "1";
  const force = q.get("force") === "1";
  if (!inSendWindow(new Date(), force || dry)) return j({ sent: 0, reason: "outside_send_window" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const resendKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("EMAIL_FROM");
  const site = Deno.env.get("SITE_URL") || "https://openworldops-site.onrender.com";

  if (dry) {
    const { data, error } = await admin.rpc("plan_weekly_sends", { p_dry: true });
    return error ? j({ error: error.message }, 500) : j(data);
  }
  if (!resendKey || !from) return j({ sent: 0, reason: "email_not_configured" });

  const { data: plan, error } = await admin.rpc("plan_weekly_sends", { p_dry: false });
  if (error) { console.error("plan_weekly_sends", error.message); return j({ error: "plan_failed" }, 500); }
  const fnBase = `${url}/functions/v1`;
  let sent = 0, failed = 0;
  for (const s of (plan.sends || []) as Send[]) {
    const mail = buildEmail(s, site, fnBase);
    try {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json", "Idempotency-Key": `owo-weekly-${s.send_id}` },
        body: JSON.stringify({
          from, to: [s.email], subject: mail.subject, html: mail.html, text: mail.text,
          headers: { "List-Unsubscribe": `<${mail.unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
        }),
      });
      const body = await r.json().catch(() => ({}));
      if (r.ok) { sent++; await admin.rpc("mark_weekly_send", { p_id: s.send_id, p_ok: true, p_provider_id: body?.id ?? null }); }
      else { failed++; await admin.rpc("mark_weekly_send", { p_id: s.send_id, p_ok: false, p_error: `${r.status} ${body?.message ?? ""}` }); }
    } catch (e) {
      failed++; await admin.rpc("mark_weekly_send", { p_id: s.send_id, p_ok: false, p_error: String(e) });
    }
  }
  return j({ week_start: plan.week_start, sent, failed, skipped_no_guide_left: plan.skipped_no_guide_left });
});
