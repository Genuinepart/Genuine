# Immediate Clover checkout for the existing store

Use this update on the clover-checkout branch that already contains the checkout form, core.mjs and the existing tests. It replaces the earlier approach. No new Supabase tables or functions are required. Do not apply the proposed 20261225000800_clover.sql migration. Remove that unexecuted proposal from the feature branch before merging if it has never been applied. If already applied, consult the database owner before changing migration history.

## What customers see

An eligible cart offers Pay with Clover for pickup or shipping. The server checks availability, product prices, warranties, shipping and the configured tax rules. The customer reviews the final amount on Clover and pays without staff approval. Freight and unconfigured destinations retain the request form. A browser return alone cannot mark an order paid.

## Before a preview test

1. Merge the enclosed files into the root of clover-checkout. Do not put the ZIP itself into GitHub. Keep main unchanged. Check the diff against the current branch and verify the Vercel Preview build.
2. Run node tests/clover.test.mjs and node tests/clover-orders.test.mjs on Node 24. Run npm ci, npm run typecheck and npm run build in the project environment. Mock checks do not establish that a live merchant or Supabase project works.
3. Confirm that the store already has create_order_request_v2 from migration 0700, the service role variable, and the two unused unique Stripe reference columns in orders. This version reuses stripe_checkout_session_id for a prefixed session digest and stripe_payment_intent_id for a prefixed payment reference. Do not enable if another integration consumes those fields without checking the prefix. No Stripe service is called.
4. Use separate staging data for payment tests. Do not point sandbox payments at live inventory. Verify preview Vercel variables for the database first. Use an HTTPS NEXT_PUBLIC_SITE_URL matching that deployment. Provide sandbox-only CLOVER_MERCHANT_ID, CLOVER_API_TOKEN and CLOVER_WEBHOOK_SECRET with CLOVER_MODE set to sandbox. Keep every credential server-only. Set the sandbox merchant callback to the preview origin followed by /api/clover/webhook. It must be reachable by Clover. Disable extra taxes and tips on Clover, and check support for email-only customer prefill. Keep all keys out of GitHub.
5. Set CLOVER_TAX_RULES to JSON with approved pickup and shipping rules. Keys are pickup, a two-letter state, or a state and five-digit ZIP joined by a hyphen. Values contain parts, shipping and warranty rates as integer basis points. A ZIP rule takes precedence over state. A sandbox-only example follows. These are arbitrary test values.

    {"pickup":{"parts":800,"warranty":0,"shipping":0},"AZ-85001":{"parts":800,"warranty":0,"shipping":0}}

Use only approved rules that cover all addresses and items within an enabled area. This is not an address or jurisdiction lookup. Confirm shipping pricing, warranty treatment, rounding, and reporting before launch. The store must have confirmed shipping rates for delivery checkout. Tax appears as a separate amount on the Clover item list.
6. Test pickup, shipping, declines, returned sessions, concurrent carts, insufficient stock, expired holds, duplicate callbacks, delayed callbacks, total mismatch and signed approval in staging. Compare Clover receipts, the admin timeline and actual stock. Verify a real signed event supplies the expected amount in cents and session ID. Verify the default checkout form supports the contact fields used by this merchant.
7. Only after approval and successful staging tests, use the matching production secrets, production callback, production tax configuration and CLOVER_MODE set to live on Vercel Production. The dashboard URL observed was https://www.genuinepartstore.com/admin. Confirm the canonical domain before configuring any callback. To disable new sessions remove CLOVER_TAX_RULES and redeploy while keeping the webhook active.

## Operations and limitations

Orders appear under New while pending. One pending Clover checkout per product is allowed for up to 18 minutes, even for multi-unit stock. This is an application check, not a transactional database lock or a reservation across eBay, POS and other stock edits. Stale New orders remain for review. Never send a second payment link or manually change an active order until reconciled.

Signed matching approvals claim the order once before decrementing stock. The individual database writes are not one transaction. A crash or stock conflict can leave a paid transaction under New or partial stock deductions. Review the Clover payment, order notes, events and all stock quantities before taking action. Avoid using the manual Paid action after any automatic stock deductions. Check delayed payments and refunds separately. Reconcile against Clover before fulfillment. No automatic refund processing or staff email is included.

References
https://docs.clover.com/dev/docs/creating-a-hosted-checkout-session
https://docs.clover.com/dev/docs/ecomm-hosted-checkout-webhook
