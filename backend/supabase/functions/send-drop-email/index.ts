// send-drop-email: "new PDF just dropped". Run once when a guide is published (tools/add_member_pdf.py --upload --announce
// calls it). Paid members get a direct link to the PDF; free members get a notice and a link to make it their weekly pick.
// Only members with email consent get it; every email has a one-click unsubscribe. One row per guide per member
// (drop_sends, unique), so re-running never emails anyone twice about the same PDF; failed sends are retried.
//
// *** DISABLED until launch. It does nothing unless ALL of these secrets exist: DROP_EMAILS_ENABLED=true, RESEND_API_KEY,
//     EMAIL_FROM (e.g. "Open World Ops <drops@mail.openworldops.com>"). Without them it answers { sent: 0, reason: ... }. ***
//
// Auth: header x-cron-secret must equal CRON_SECRET (verify_jwt=false). Body or query: { "slug": "<guide slug>" }; ?dry=1 lists
// who would get which kind, sends nothing and writes nothing.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { buildDropEmail, type DropSend } from "./lib.ts";

const j = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return j({ error: "unauthorized" }, 401);
  const q = new URL(req.url).searchParams;
  let slug = q.get("slug") || "";
  if (!slug) { try { slug = String((await req.json())?.slug || ""); } catch { /* empty */ } }
  if (!/^[a-z0-9][a-z0-9_-]{0,99}$/.test(slug)) return j({ error: "bad_slug" }, 400);
  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  if (q.get("dry") === "1") {
    const { data, error } = await admin.rpc("plan_drop_sends", { p_slug: slug, p_dry: true });
    return error ? j({ error: error.message }, 500) : j(data);
  }
  const resendKey = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("EMAIL_FROM");
  if (Deno.env.get("DROP_EMAILS_ENABLED") !== "true") return j({ sent: 0, reason: "drop_emails_disabled" });
  if (!resendKey || !from) return j({ sent: 0, reason: "email_not_configured" });
  const site = Deno.env.get("SITE_URL") || "https://openworldops-site.onrender.com";

  const { data: plan, error } = await admin.rpc("plan_drop_sends", { p_slug: slug, p_dry: false });
  if (error || !plan?.ok) { console.error("plan_drop_sends", error?.message || plan?.code); return j({ error: "plan_failed" }, error ? 500 : 404); }
  const guide = { slug: plan.slug as string, title: plan.title as string };
  const fnBase = `${url}/functions/v1`;
  let sent = 0, failed = 0;
  for (const s of (plan.sends || []) as DropSend[]) {
    const mail = buildDropEmail(s, guide, site, fnBase);
    try {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json", "Idempotency-Key": `owo-drop-${s.send_id}` },
        body: JSON.stringify({ from, to: [s.email], subject: mail.subject, html: mail.html, text: mail.text,
          headers: { "List-Unsubscribe": `<${mail.unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } }),
      });
      const body = await r.json().catch(() => ({}));
      if (r.ok) { sent++; await admin.rpc("mark_drop_send", { p_id: s.send_id, p_ok: true, p_provider_id: body?.id ?? null }); }
      else { failed++; await admin.rpc("mark_drop_send", { p_id: s.send_id, p_ok: false, p_error: `${r.status} ${body?.message ?? ""}` }); }
    } catch (e) { failed++; await admin.rpc("mark_drop_send", { p_id: s.send_id, p_ok: false, p_error: String(e) }); }
  }
  await admin.rpc("finish_drop", { p_slug: slug });
  return j({ slug, sent, failed });
});
