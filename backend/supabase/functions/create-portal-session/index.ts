// create-portal-session: Stripe Customer Portal (cancel, update card, invoices) for the signed-in member.
// Secrets: STRIPE_SECRET_KEY, SITE_URL, optional STRIPE_PORTAL_CONFIGURATION_ID, ALLOWED_ORIGINS.
// Deploy with verify_jwt=false; the JWT is verified in code.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import Stripe from "npm:stripe@17.7.0";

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
  const key = Deno.env.get("STRIPE_SECRET_KEY");
  const portalConfig = Deno.env.get("STRIPE_PORTAL_CONFIGURATION_ID");
  const site = (Deno.env.get("SITE_URL") || "https://openworldops-site.onrender.com").replace(/\/$/, "");
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json(req, { error: "auth_required", message: "Please log in first." }, 401);
  const { data: u, error: uErr } = await createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!).auth.getUser(jwt);
  const user = u?.user;
  if (uErr || !user) return json(req, { error: "auth_required", message: "Please log in first." }, 401);
  if (!key) return json(req, { error: "not_configured", message: "Subscription settings aren't switched on yet." }, 503);
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: row } = await admin.from("members").select("stripe_customer_id").eq("id", user.id).maybeSingle();
  if (!row?.stripe_customer_id) return json(req, { error: "no_subscription", message: "You don't have a subscription to manage yet." }, 404);
  try {
    const stripe = new Stripe(key, { httpClient: Stripe.createFetchHttpClient(), apiVersion: "2025-03-31.basil" });
    const s = await stripe.billingPortal.sessions.create({
      customer: row.stripe_customer_id,
      return_url: `${site}/members.html`,
      ...(portalConfig ? { configuration: portalConfig } : {}),
    });
    return json(req, { url: s.url });
  } catch (e) {
    console.error("portal failed", (e as Error)?.message);
    return json(req, { error: "stripe_error", message: "We couldn't open subscription settings. Try again." }, 502);
  }
});
