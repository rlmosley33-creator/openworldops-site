// redeem-weekly-pdf: the "Download the PDF" link in the weekly email carries a secret token
// (members.html?pdf=<token>). The page posts it here; we return a short-lived signed URL for that week's guide.
// Works without logging in (the token is the credential), valid 7 days after sending, then expires.
// Body: { "token": "<uuid>" }. Deploy with verify_jwt=false.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") || "https://openworldops-site.onrender.com").split(",").map((s) => s.trim());
const cors = (req: Request) => {
  const o = req.headers.get("origin") || "";
  return {
    "Access-Control-Allow-Origin": ORIGINS.includes(o) ? o : ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
};
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return json(req, { error: "method_not_allowed" }, 405);
  let token = "";
  try { token = String((await req.json())?.token || ""); } catch { /* empty */ }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token)) return json(req, { ok: false, code: "bad_request", message: "That link isn't valid." }, 400);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: r, error } = await admin.rpc("redeem_weekly_pdf", { p_token: token });
  if (error) { console.error("redeem_weekly_pdf", error.message); return json(req, { ok: false, code: "server", message: "Something went wrong. Try again." }, 500); }
  if (!r?.ok) return json(req, r, r?.code === "expired" ? 410 : 404);
  const { data: s, error: sErr } = await admin.storage.from("member-guides")
    .createSignedUrl(r.storage_path, Number(Deno.env.get("SIGNED_URL_SECONDS") || 120), { download: `${r.title.replace(/[^\w .-]+/g, "").slice(0, 80) || "guide"}.pdf` });
  if (sErr || !s?.signedUrl) { console.error("signed url", sErr?.message); return json(req, { ok: false, code: "server", message: "Couldn't fetch that file. Try again." }, 500); }
  return json(req, { ok: true, title: r.title, url: s.signedUrl });
});
