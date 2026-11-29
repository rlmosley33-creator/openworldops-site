// deno test -A backend/tests/webhook_test.ts   (no network calls to Stripe; fake secret, fake DB)
import Stripe from "npm:stripe@17.7.0";
import { assertEquals } from "jsr:@std/assert@1";
import { APP, type Db, handle } from "../supabase/functions/stripe-webhook/handler.ts";

const PRICE = "price_test_owo";
function fakeDb() {
  const rows = new Map<string, any>([["u1", { id: "u1", membership: "free", stripe_customer_id: null }]]);
  const db: Db = {
    byCustomer: async (c) => [...rows.values()].find((r) => r.stripe_customer_id === c) ?? null,
    byId: async (id) => rows.get(id) ?? null,
    update: async (id, p) => { rows.set(id, { ...rows.get(id), ...p }); },
  };
  return { db, rows };
}
const sub = (status: string, extra: any = {}) => ({ id: "sub_1", customer: "cus_1", status, metadata: { app: APP, supabase_user_id: "u1" },
  items: { data: [{ price: { id: PRICE }, current_period_end: 1800000000 }] }, ...extra });
let t = 1764000000;
const ev = (type: string, object: any) => ({ id: `evt_${t}`, type, created: t++, data: { object } });
const noLookup = async () => null;

Deno.test("signature: valid accepted, tampered rejected", async () => {
  const secret = "whsec_test_fake";
  const body = JSON.stringify(ev("ping", {}));
  const crypto = Stripe.createSubtleCryptoProvider();
  const header = await Stripe.webhooks.generateTestHeaderStringAsync({ payload: body, secret, cryptoProvider: crypto } as any);
  const e = await Stripe.webhooks.constructEventAsync(body, header, secret, undefined, crypto);
  assertEquals(e.type, "ping");
  let bad = false;
  try { await Stripe.webhooks.constructEventAsync(body + " ", header, secret, undefined, crypto); } catch { bad = true; }
  assertEquals(bad, true);
});

Deno.test("checkout completed -> unlimited immediately; cancel -> free", async () => {
  const { db, rows } = fakeDb();
  let r = await handle(db, ev("checkout.session.completed", { mode: "subscription", payment_status: "paid", customer: "cus_1", subscription: "sub_1", client_reference_id: "u1", metadata: { app: APP } }), PRICE, noLookup);
  assertEquals(r.membership, "unlimited"); assertEquals(rows.get("u1").membership, "unlimited");
  r = await handle(db, ev("customer.subscription.updated", sub("active", { cancel_at_period_end: true })), PRICE, noLookup);
  assertEquals(rows.get("u1").membership, "unlimited"); assertEquals(rows.get("u1").cancel_at_period_end, true);
  r = await handle(db, ev("customer.subscription.deleted", sub("canceled")), PRICE, noLookup);
  assertEquals(rows.get("u1").membership, "free");
});

Deno.test("failed payment (past_due/unpaid) -> free; recovered -> unlimited", async () => {
  const { db, rows } = fakeDb();
  await handle(db, ev("checkout.session.completed", { mode: "subscription", payment_status: "paid", customer: "cus_1", subscription: "sub_1", client_reference_id: "u1", metadata: { app: APP } }), PRICE, noLookup);
  await handle(db, ev("customer.subscription.updated", sub("past_due")), PRICE, noLookup);
  assertEquals(rows.get("u1").membership, "free");
  await handle(db, ev("customer.subscription.updated", sub("active")), PRICE, noLookup);
  assertEquals(rows.get("u1").membership, "unlimited");
});

Deno.test("unpaid checkout, other products, foreign apps are ignored", async () => {
  const { db, rows } = fakeDb();
  const r1 = await handle(db, ev("checkout.session.completed", { mode: "subscription", payment_status: "unpaid", customer: "cus_1", client_reference_id: "u1", metadata: { app: APP } }), PRICE, noLookup);
  assertEquals(r1.ignored, "unpaid");
  const r2 = await handle(db, ev("customer.subscription.created", { ...sub("active"), items: { data: [{ price: { id: "price_other" } }] } }), PRICE, noLookup);
  assertEquals(r2.ignored, "other_product");
  const r3 = await handle(db, ev("checkout.session.completed", { mode: "subscription", payment_status: "paid", customer: "cus_x", client_reference_id: "u1", metadata: { app: "btc-website" } }), PRICE, noLookup);
  assertEquals(r3.ignored, "no_matching_member");
  assertEquals(rows.get("u1").membership, "free");
});

Deno.test("refund and dispute -> free; stale events ignored", async () => {
  const { db, rows } = fakeDb();
  await handle(db, ev("checkout.session.completed", { mode: "subscription", payment_status: "paid", customer: "cus_1", subscription: "sub_1", client_reference_id: "u1", metadata: { app: APP } }), PRICE, noLookup);
  await handle(db, ev("charge.refunded", { customer: "cus_1", refunded: true, amount: 499, amount_refunded: 499, created: Math.floor(Date.now() / 1000) }), PRICE, noLookup);
  assertEquals(rows.get("u1").membership, "free"); assertEquals(rows.get("u1").billing_flag, "refunded");
  const old = { id: "evt_old", type: "customer.subscription.updated", created: 1000, data: { object: sub("active") } };
  assertEquals((await handle(db, old, PRICE, noLookup)).ignored, "stale");
  await handle(db, ev("charge.dispute.created", { charge: "ch_1" }), PRICE, async () => "cus_1");
  assertEquals(rows.get("u1").billing_flag, "disputed");
});
