// stripe-webhook: keeps public.members.membership in sync with Stripe (Open World Ops account only).
// Deploy with verify_jwt=false: Stripe signs the body and we verify the signature.
// Secrets: STRIPE_WEBHOOK_SECRET (whsec_), STRIPE_PRICE_ID, STRIPE_SECRET_KEY (dispute lookups only).
// Subscribe the endpoint to: checkout.session.completed, checkout.session.async_payment_succeeded,
// customer.subscription.created, customer.subscription.updated, customer.subscription.deleted,
// charge.refunded, charge.dispute.created, charge.dispute.closed.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import Stripe from "npm:stripe@17.7.0";
import { type Db, handle } from "./handler.ts";

const crypto = Stripe.createSubtleCryptoProvider();
const res = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return res({ error: "method_not_allowed" }, 405);
  const whSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  const priceId = Deno.env.get("STRIPE_PRICE_ID");
  if (!whSecret || !priceId) return res({ error: "not_configured" }, 503);
  const sig = req.headers.get("stripe-signature");
  if (!sig) return res({ error: "missing_signature" }, 400);
  const body = await req.text();
  let event: any;
  try { event = await Stripe.webhooks.constructEventAsync(body, sig, whSecret, undefined, crypto); }
  catch { return res({ error: "bad_signature" }, 400); }

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const ins = await admin.from("stripe_events").insert({ id: event.id, type: event.type });
  if (ins.error) {
    if ((ins.error as any).code === "23505") return res({ received: true, duplicate: true });
    return res({ error: "server_error" }, 500);
  }
  const db: Db = {
    byCustomer: async (c) => (await admin.from("members").select("*").eq("stripe_customer_id", c).maybeSingle()).data,
    byId: async (id) => (await admin.from("members").select("*").eq("id", id).maybeSingle()).data,
    update: async (id, patch) => { const { error } = await admin.from("members").update(patch).eq("id", id); if (error) throw error; },
  };
  const customerOfCharge = async (chargeId: string) => {
    const key = Deno.env.get("STRIPE_SECRET_KEY");
    if (!key) return null;
    try {
      const ch = await new Stripe(key, { httpClient: Stripe.createFetchHttpClient(), apiVersion: "2025-03-31.basil" }).charges.retrieve(chargeId);
      return typeof ch.customer === "string" ? ch.customer : ch.customer?.id ?? null;
    } catch (e) {
      const code = (e as any)?.statusCode;
      if (typeof code === "number" && code >= 400 && code < 500) return null;
      throw e;
    }
  };
  try {
    return res({ received: true, ...(await handle(db, event, priceId, customerOfCharge)) });
  } catch (e) {
    console.error("webhook failed", event.type, (e as Error)?.message);
    await admin.from("stripe_events").delete().eq("id", event.id);
    return res({ error: "handler_failed" }, 500);
  }
});
