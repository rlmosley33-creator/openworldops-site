#!/usr/bin/env python3
"""Create the Open World Ops Members product/price, portal config and webhook in OWO's OWN Stripe account.

  OWO_STRIPE_SECRET_KEY=sk_test_... python3 backend/stripe_setup.py            # dry run: shows the account, creates nothing
  OWO_STRIPE_SECRET_KEY=sk_test_... python3 backend/stripe_setup.py --apply    # creates (idempotent: reuses by lookup_key)

Needs --webhook-url https://<OWO ref>.supabase.co/functions/v1/stripe-webhook with --apply.
Writes ids to backend/stripe_ids.<test|live>.json and the webhook signing secret to
/home/box/secrets/owo-stripe-webhook.<mode>.secret (chmod 600). Never prints secrets.
Refuses to run against the Before They Crash Stripe account.
"""
import argparse, json, os, sys, urllib.parse, urllib.request, urllib.error
from pathlib import Path

BTC_ACCOUNTS = {"acct_1UbSZiIas4dbr19U"}
LOOKUP = "owo_members_monthly"
EVENTS = ["checkout.session.completed", "checkout.session.async_payment_succeeded", "customer.subscription.created",
          "customer.subscription.updated", "customer.subscription.deleted", "charge.refunded",
          "charge.dispute.created", "charge.dispute.closed"]
KEY = os.environ.get("OWO_STRIPE_SECRET_KEY", "")


def api(method, path, data=None):
    body = urllib.parse.urlencode(data, doseq=True).encode() if data else None
    req = urllib.request.Request(f"https://api.stripe.com/v1/{path}", data=body, method=method,
                                 headers={"Authorization": f"Bearer {KEY}", "Stripe-Version": "2025-03-31.basil"})
    try:
        return json.loads(urllib.request.urlopen(req).read())
    except urllib.error.HTTPError as e:
        sys.exit(f"Stripe {method} {path} -> HTTP {e.code}: {json.loads(e.read()).get('error', {}).get('message')}")


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--apply", action="store_true"); ap.add_argument("--webhook-url")
    ap.add_argument("--tax-code", default="txcd_10302002")  # digital goods / downloadable publications, subscription
    a = ap.parse_args()
    if not KEY.startswith(("sk_", "rk_")):
        sys.exit("Set OWO_STRIPE_SECRET_KEY to the Open World Ops account's secret or restricted key (sk_/rk_).")
    mode = "live" if "_live_" in KEY else "test"
    acct = api("GET", "account")
    print(f"Stripe account {acct['id']} · {acct.get('settings', {}).get('dashboard', {}).get('display_name')} · mode={mode}")
    if acct["id"] in BTC_ACCOUNTS:
        sys.exit("Refusing: this is the Before They Crash account. Open World Ops needs its own Stripe account.")
    prices = api("GET", f"prices?lookup_keys[]={LOOKUP}&active=true")["data"]
    print("existing price:", prices[0]["id"] if prices else "none")
    if not a.apply:
        print("Dry run. Re-run with --apply --webhook-url ... to create objects."); return
    if not a.webhook_url or "/functions/v1/stripe-webhook" not in a.webhook_url:
        sys.exit("--webhook-url https://<OWO ref>.supabase.co/functions/v1/stripe-webhook is required")
    if prices:
        price = prices[0]; product_id = price["product"]
    else:
        prod = api("POST", "products", {"name": "Open World Ops Members", "tax_code": a.tax_code,
                   "description": "Unlimited downloads for members of every Open World Ops GTA 6 field guide (PDF).", "metadata[app]": "owo-website"})
        product_id = prod["id"]
        price = api("POST", "prices", {"product": product_id, "unit_amount": 499, "currency": "usd", "recurring[interval]": "month",
                    "tax_behavior": "inclusive", "lookup_key": LOOKUP, "metadata[app]": "owo-website"})
    portal = api("POST", "billing_portal/configurations", {
        "business_profile[headline]": "Open World Ops Members",
        "features[subscription_cancel][enabled]": "true", "features[subscription_cancel][mode]": "at_period_end",
        "features[payment_method_update][enabled]": "true", "features[invoice_history][enabled]": "true",
        "default_return_url": "https://openworldops-site.onrender.com/members.html"})
    hooks = [h for h in api("GET", "webhook_endpoints?limit=100")["data"] if h["url"] == a.webhook_url]
    secret_path = Path(f"/home/box/secrets/owo-stripe-webhook.{mode}.secret")
    if hooks:
        hook = hooks[0]; print("webhook exists (secret already saved earlier):", hook["id"])
    else:
        hook = api("POST", "webhook_endpoints", {"url": a.webhook_url, "enabled_events[]": EVENTS, "metadata[app]": "owo-website"})
        secret_path.parent.mkdir(parents=True, exist_ok=True)
        secret_path.write_text(hook["secret"]); secret_path.chmod(0o600)
        print("webhook created:", hook["id"], "secret saved to", secret_path)
    ids = {"account": acct["id"], "mode": mode, "product": product_id, "price": price["id"], "portal_configuration": portal["id"], "webhook": hook["id"]}
    out = Path(__file__).with_name(f"stripe_ids.{mode}.json"); out.write_text(json.dumps(ids, indent=2) + "\n")
    print(json.dumps(ids, indent=2))


if __name__ == "__main__":
    main()
