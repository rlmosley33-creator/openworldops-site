# Open World Ops Stripe mode IDs

Public object IDs only — no secret keys or webhook signing secrets.

The site and Edge Functions currently use one Stripe mode at a time, via the
Supabase secrets `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, `STRIPE_WEBHOOK_SECRET`,
and `STRIPE_PORTAL_CONFIGURATION_ID` on project `wspwdyyimjijxlygmcpk`.
Both modes point the webhook at:

`https://wspwdyyimjijxlygmcpk.supabase.co/functions/v1/stripe-webhook`

To switch back to test/sandbox for testing, restore the sandbox secret key and
the sandbox price, webhook signing secret, and portal configuration IDs below.
Do not mix a live key with sandbox price IDs (or the reverse).

## Sandbox (test)

- Account: `acct_1Uh4mwEgRlvT4XUa` (display name "Open world ops sandbox")
- Product: `prod_ViVvA2b9U18YqK` ("Open World Ops Unlimited")
- Price: `price_1Uh4tGEgRlvT4XUax2c8Os1k` ($4.99 USD / month, tax-inclusive)
- Webhook: `we_1Uh4tHEgRlvT4XUaFcsuJ9ss`
- Portal configuration: `bpc_1Uh4tIEgRlvT4XUagCkn8w3w`

## Live

- Account: `acct_1Uh4mkIiTU0LyFpM` (display name "Open world ops")
- Product: `prod_ViVvA2b9U18YqK` ("Open World Ops Unlimited")
- Price: `price_1Uh53tIiTU0LyFpMk641ontR` ($4.99 USD / month, tax-inclusive)
- Webhook: `we_1Uh57JIiTU0LyFpM6fujhUNk`
- Portal configuration: `bpc_1Uh57LIiTU0LyFpM6OpZUOGq`
