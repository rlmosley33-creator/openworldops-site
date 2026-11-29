// create-checkout-session: Stripe Checkout (subscription) for "Open World Ops Members" ($4.99/mo).
// Secrets: STRIPE_SECRET_KEY (OWO account; sk_test_/rk_test_ until go-live), STRIPE_PRICE_ID, SITE_URL,
// optional STRIPE_AUTOMATIC_TAX=true (needs Stripe Tax active; the price is tax-INCLUSIVE so the
// member always pays $4.99 total), optional ALLOWED_ORIGINS.
// Deploy with verify_jwt=false; the JWT is verified in code.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import Stripe from "npm:stripe@17.7.0";
// Stripe sandboxes (Managed Payments) need API version 2025-03-31.basil or later.

const APP = "owo-website";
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
  const key = Deno.env.get("STRIPE_SECRET_KEY");
  const priceId = Deno.env.get("STRIPE_PRICE_ID");
  const autoTax = (Deno.env.get("STRIPE_AUTOMATIC_TAX") || "").toLowerCase() === "true";
  const site = (Deno.env.get("SITE_URL") || "https://openworldops-site.onrender.com").replace(/\/$/, "");

  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json(req, { error: "auth_required", message: "Please log in first." }, 401);
  const { data: u, error: uErr } = await createClient(url, anon).auth.getUser(jwt);
  const user = u?.user;
  if (uErr || !user) return json(req, { error: "auth_required", message: "Please log in first." }, 401);
  if (!user.email_confirmed_at) return json(req, { error: "email_not_confirmed", message: "Please confirm your email first." }, 403);
  if (!key || !priceId) return json(req, { error: "not_configured", message: "Membership isn't switched on yet. Check back soon." }, 503);

  const admin = createClient(url, service, { auth: { persistSession: false } });
  const { data: row, error: rowErr } = await admin.from("members")
    .select("id, first_name, last_name, email, membership, stripe_customer_id").eq("id", user.id).maybeSingle();
  if (rowErr) return json(req, { error: "server_error", message: "Something went wrong. Try again." }, 500);
  if (!row) return json(req, { error: "no_profile", message: "Your account isn't ready yet. Log out and back in." }, 409);
  if (row.membership === "unlimited") return json(req, { error: "already_unlimited", message: "You're already a member." }, 409);

  const stripe = new Stripe(key, { httpClient: Stripe.createFetchHttpClient(), apiVersion: "2025-03-31.basil" });
  try {
    let customer = row.stripe_customer_id as string | null;
    if (!customer) {
      const c = await stripe.customers.create({
        email: row.email || user.email!,
        name: `${row.first_name || ""} ${row.last_name || ""}`.trim() || undefined,
        metadata: { app: APP, supabase_user_id: user.id },
      }, { idempotencyKey: `${APP}-customer-${user.id}` });
      customer = c.id;
      const { data: upd } = await admin.from("members").update({ stripe_customer_id: customer })
        .eq("id", user.id).is("stripe_customer_id", null).select("stripe_customer_id").maybeSingle();
      if (!upd) {
        const { data: again } = await admin.from("members").select("stripe_customer_id").eq("id", user.id).maybeSingle();
        if (again?.stripe_customer_id) customer = again.stripe_customer_id;
      }
    }
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customer!,
      client_reference_id: user.id,
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${site}/members.html?upgraded=1`,
      cancel_url: `${site}/members.html`,
      allow_promotion_codes: false,
      metadata: { app: APP, supabase_user_id: user.id },
      subscription_data: { metadata: { app: APP, supabase_user_id: user.id } },
      ...(autoTax ? {
        automatic_tax: { enabled: true },
        billing_address_collection: "required" as const,
        customer_update: { address: "auto" as const, name: "auto" as const },
      } : {}),
    });
    return json(req, { url: session.url, id: session.id });
  } catch (e) {
    console.error("checkout failed", (e as Error)?.message);
    return json(req, { error: "stripe_error", message: "We couldn't start checkout. Try again." }, 502);
  }
});
