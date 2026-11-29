// unsubscribe: one-click unsubscribe for the weekly guide email. GET ?t=<unsubscribe_token> shows a confirmation page
// (and unsubscribes); POST with the same query does it for mail clients using List-Unsubscribe-Post (RFC 8058).
// No login needed; the token is a random UUID unique to the member. Deploy with verify_jwt=false.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const page = (title: string, msg: string, site: string) => new Response(
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<body style="margin:0;background:#0b0b14;color:#eaeaf2;font-family:Arial,sans-serif;display:grid;place-items:center;min-height:100vh;text-align:center;padding:24px">
<main><h1 style="font-size:24px">${title}</h1><p style="max-width:420px;line-height:1.5">${msg}</p><p><a style="color:#ff4fa3" href="${site}/members.html">Back to Open World Ops</a></p></main></body>`,
  { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  const site = (Deno.env.get("SITE_URL") || "https://openworldops-site.onrender.com").replace(/\/$/, "");
  const t = new URL(req.url).searchParams.get("t") || "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)) return page("Link not valid", "That unsubscribe link isn't valid. You can also turn the weekly email off from the members page.", site);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { error } = await admin.rpc("unsubscribe_by_token", { p_token: t });
  if (error) { console.error("unsubscribe", error.message); return page("Something went wrong", "Please try again, or turn the weekly email off from the members page.", site); }
  if (req.method === "POST") return new Response("ok");
  return page("You're unsubscribed", "No more weekly guide emails. You can turn them back on any time from the members page.", site);
});
