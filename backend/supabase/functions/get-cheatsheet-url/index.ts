// get-cheatsheet-url: anyone (signed out, free or paid) gets a short-lived signed URL for the
// FULL-SIZE cheat sheet in the PRIVATE "cheat-sheets-full" bucket. Cheat sheets are free and unlimited (Dec 14 2026).
// Previews on the site are small public images. Body: { "slug": "<cheat sheet slug>" }. No login required. Deploy with verify_jwt=false (JWT checked here).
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

  // Optional login: if a member is signed in, the download is logged against their account; otherwise it's anonymous.
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  let userId: string | null = null;
  if (jwt && jwt !== anon) {
    const { data: u } = await createClient(url, anon).auth.getUser(jwt);
    userId = u?.user?.id ?? null;
  }

  let slug = "";
  try { slug = String((await req.json())?.slug || ""); } catch { /* empty */ }
  if (!/^[a-z0-9][a-z0-9_-]{0,99}$/.test(slug)) return json(req, { ok: false, code: "bad_request", message: "Unknown cheat sheet." }, 400);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: r, error } = await admin.rpc("request_cheat_sheet_download", { p_user: userId, p_slug: slug });
  if (error) { console.error("request_cheat_sheet_download", error.message); return json(req, { ok: false, code: "server", message: "Something went wrong. Try again." }, 500); }
  if (!r?.ok) return json(req, r, 404);

  const { data: s, error: sErr } = await admin.storage.from("cheat-sheets-full")
    .createSignedUrl(r.storage_path, ttl, { download: `Open World Ops - ${r.title.replace(/[^\w .-]+/g, "").slice(0, 80) || slug}.jpg` });
  if (sErr || !s?.signedUrl) { console.error("signed url", sErr?.message); return json(req, { ok: false, code: "server", message: "Couldn't fetch that file. Try again." }, 500); }
  const { storage_path: _p, ...rest } = r;
  return json(req, { ...rest, url: s.signedUrl });
});
