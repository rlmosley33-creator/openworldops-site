// Pure webhook logic (no Deno/Stripe globals) so it can be unit-tested with a fake database.
// Membership rules:
//   checkout.session.completed (paid)            -> unlimited right away
//   customer.subscription.created/updated        -> unlimited while active|trialing; past_due/unpaid/canceled -> free
//   customer.subscription.deleted                -> free
//   charge.refunded (full, recent)               -> free + billing_flag=refunded
//   charge.dispute.created / closed(won)         -> free + flag / flag cleared
// Only subscriptions that contain STRIPE_PRICE_ID count (defensive, in case the account ever sells more).
export const APP = "owo-website";
const GOOD = new Set(["active", "trialing"]);
const idOf = (x: any): string | null => (typeof x === "string" ? x : x?.id ?? null);
const periodEnd = (sub: any): string | null => {
  const t = sub?.items?.data?.[0]?.current_period_end ?? sub?.current_period_end;
  return typeof t === "number" ? new Date(t * 1000).toISOString() : null;
};
const hasOurPrice = (sub: any, priceId: string) => (sub?.items?.data ?? []).some((i: any) => i?.price?.id === priceId);
const isStale = (row: any, at: string) =>
  !!row.stripe_last_event_at && new Date(at).getTime() < new Date(row.stripe_last_event_at).getTime();

export interface Db {
  byCustomer(customerId: string): Promise<any | null>;
  byId(userId: string): Promise<any | null>;
  update(userId: string, patch: Record<string, unknown>): Promise<void>;
}

async function findMember(db: Db, customerId: string | null, userId: string | null, fromApp: boolean) {
  if (customerId) {
    const r = await db.byCustomer(customerId);
    if (r) return r;
  }
  if (userId && fromApp) {
    const r = await db.byId(userId);
    if (r && (!r.stripe_customer_id || r.stripe_customer_id === customerId)) return r;
  }
  return null;
}

export async function handle(db: Db, event: any, priceId: string, customerOfCharge: (id: string) => Promise<string | null>) {
  const at = new Date((event.created ?? Math.floor(Date.now() / 1000)) * 1000).toISOString();
  const obj = event.data?.object;

  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    if (obj?.mode !== "subscription") return { ignored: "not_subscription" };
    if (obj?.payment_status !== "paid" && obj?.payment_status !== "no_payment_required") return { ignored: "unpaid" };
    const customerId = idOf(obj.customer);
    const subId = idOf(obj.subscription);
    const row = await findMember(db, customerId, obj?.client_reference_id ?? obj?.metadata?.supabase_user_id ?? null, obj?.metadata?.app === APP);
    if (!row) return { ignored: "no_matching_member" };
    if (isStale(row, at)) return { ignored: "stale" };
    const flag = row.billing_flag && subId && row.stripe_subscription_id && subId !== row.stripe_subscription_id ? null : row.billing_flag ?? null;
    await db.update(row.id, {
      membership: flag ? "free" : "unlimited", billing_flag: flag, stripe_customer_id: customerId,
      stripe_subscription_id: subId, stripe_subscription_status: "active", stripe_last_event_at: at,
    });
    return { user: row.id, membership: flag ? "free" : "unlimited" };
  }

  if (event.type.startsWith("customer.subscription.")) {
    const sub = obj;
    if (!hasOurPrice(sub, priceId)) return { ignored: "other_product" };
    const customerId = idOf(sub.customer);
    const row = await findMember(db, customerId, sub?.metadata?.supabase_user_id ?? null, sub?.metadata?.app === APP);
    if (!row) return { ignored: "no_matching_member" };
    if (isStale(row, at)) return { ignored: "stale" };
    const status = event.type === "customer.subscription.deleted" ? "canceled" : String(sub.status);
    if (status === "incomplete") return { ignored: "incomplete" };
    const good = GOOD.has(status);
    if (row.stripe_subscription_id && row.stripe_subscription_id !== sub.id && !good) return { ignored: "different_subscription" };
    const flag = row.billing_flag && good && row.stripe_subscription_id && row.stripe_subscription_id !== sub.id ? null : row.billing_flag ?? null;
    const member = good && !flag;
    await db.update(row.id, {
      membership: member ? "unlimited" : "free", billing_flag: flag, stripe_customer_id: customerId,
      stripe_subscription_id: sub.id, stripe_subscription_status: status,
      cancel_at_period_end: !!sub.cancel_at_period_end || !!sub.cancel_at, paid_until: periodEnd(sub), stripe_last_event_at: at,
    });
    return { user: row.id, membership: member ? "unlimited" : "free", status };
  }

  if (event.type === "charge.refunded") {
    const row = await findMember(db, idOf(obj?.customer), null, false);
    if (!row) return { ignored: "no_matching_member" };
    const full = obj?.refunded === true || (Number(obj?.amount_refunded) > 0 && Number(obj?.amount_refunded) >= Number(obj?.amount));
    if (!full) return { ignored: "partial_refund" };
    if (!((Date.now() / 1000 - Number(obj?.created ?? 0)) / 86400 <= 40)) return { ignored: "old_charge" };
    await db.update(row.id, { membership: "free", billing_flag: "refunded" });
    return { user: row.id, membership: "free", flag: "refunded" };
  }

  if (event.type === "charge.dispute.created" || event.type === "charge.dispute.closed") {
    const chargeId = idOf(obj?.charge);
    if (!chargeId) return { ignored: "no_charge" };
    const customerId = await customerOfCharge(chargeId);
    const row = customerId ? await findMember(db, customerId, null, false) : null;
    if (!row) return { ignored: "no_matching_member" };
    if (event.type === "charge.dispute.created") {
      await db.update(row.id, { membership: "free", billing_flag: "disputed" });
      return { user: row.id, membership: "free", flag: "disputed" };
    }
    if ((obj?.status === "won" || obj?.status === "warning_closed") && row.billing_flag === "disputed") {
      const member = GOOD.has(String(row.stripe_subscription_status));
      await db.update(row.id, { membership: member ? "unlimited" : "free", billing_flag: null });
      return { user: row.id, membership: member ? "unlimited" : "free", flag: null };
    }
    return { ignored: "dispute_not_won" };
  }
  return { ignored: "unhandled_type" };
}
