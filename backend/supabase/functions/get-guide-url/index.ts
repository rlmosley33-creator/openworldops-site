// get-guide-url: PAID members (unlimited) and FREE members (up to 5 guide downloads a week, since Dec 14 2026). Returns a short-lived signed URL for one field guide PDF in the
// PRIVATE "member-guides" bucket. The PDFs are never public. Free members get one guide by email each week
// (send-weekly-pdf) on top of their 5 downloads a week.
// Body: { "slug": "<guide slug>" }. Requires the member's JWT (Authorization: Bearer ...).
// Env (Supabase defaults): SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY.
// Optional secrets: ALLOWED_ORIGINS (comma list), SIGNED_URL_SECONDS (default 120).
// Deploy with verify_jwt=false; the JWT is verified in code.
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
  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const ttl = Number(Deno.env.get("SIGNED_URL_SECONDS") || 120);

  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json(req, { ok: false, code: "auth", message: "Please log in first." }, 401);
  const { data: u, error: uErr } = await createClient(url, anon).auth.getUser(jwt);
  const user = u?.user;
  if (uErr || !user) return json(req, { ok: false, code: "auth", message: "Please log in first." }, 401);
  if (!user.email_confirmed_at) return json(req, { ok: false, code: "email_not_confirmed", message: "Please confirm your email first." }, 403);

  let slug = "";
  try { slug = String((await req.json())?.slug || ""); } catch { /* empty */ }
  if (!/^[a-z0-9][a-z0-9_-]{0,99}$/.test(slug)) return json(req, { ok: false, code: "bad_request", message: "Unknown guide." }, 400);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: r, error } = await admin.rpc("request_guide_download", { p_user: user.id, p_slug: slug });
  if (error) { console.error("request_guide_download", error.message); return json(req, { ok: false, code: "server", message: "Something went wrong. Try again." }, 500); }
  if (!r?.ok) return json(req, r, (r?.code === "members_only" || r?.code === "limit") ? 403 : 404);

  const { data: s, error: sErr } = await admin.storage.from("member-guides")
    .createSignedUrl(r.storage_path, ttl, { download: `${r.title.replace(/[^\w .-]+/g, "").slice(0, 80) || slug}.pdf` });
  if (sErr || !s?.signedUrl) { console.error("signed url", sErr?.message); return json(req, { ok: false, code: "server", message: "Couldn't fetch that file. Try again." }, 500); }
  const { storage_path: _p, ...rest } = r;
  return json(req, { ...rest, url: s.signedUrl });
});
