# Genuine Auto & Truck Parts | Clover Hosted Checkout

This is a staging implementation for the supplied Next.js store. It defaults to off. The existing request form stays available. No credentials are included. Never paste real keys into GitHub, client-side code, or a chat.

## Installation

1. Start a branch from the supplied main revision. Merge src/app/(site)/cart/page.tsx and add src/app/(site)/cart/clover.ts, src/lib/clover, src/app/api/clover, tests/clover.test.mjs, docs/CLOVER.md and the migration ending in 0800_clover.sql. Preserve any newer store changes. Do not upload a ZIP as a repository file.
2. On a development machine with Node 24 and npm run npm ci, node tests/clover.test.mjs, npm run typecheck, npm run lint and npm run build. The local checks completed here were the five Node tests and syntax parsing of the four new TypeScript files. Full build, database and provider tests remain required.
3. Use an isolated Supabase staging project with migrations through 0700. Back up first and apply supabase/migrations/20261225000800_clover.sql once through the SQL Editor. Keep service role access server-side. The migration creates a protected session table and two service-role routines. No automatic removal of orders.
4. Set up a Vercel preview with its own HTTPS NEXT_PUBLIC_SITE_URL, staging Supabase keys, FORM_RATE_LIMIT_SALT and sandbox merchant. Keep live secrets in Production only. Under Clover Hosted checkout preference, set the webhook URL to the preview origin plus /api/clover/webhook. Use a publicly reachable HTTPS endpoint. Generate the signing secret and store it as CLOVER_WEBHOOK_SECRET in Vercel. Do not overwrite an existing integration. If another service uses this callback, resolve routing before continuing.
5. Set CLOVER_API_TOKEN and CLOVER_MERCHANT_ID to the matching sandbox credentials. Set CLOVER_MODE to sandbox. Keep Clover tipping, extra shipping charges and automatic extra taxes off for this checkout. Use email-only customer prefill support. If your Clover configuration requires first and last name separately, adapt the form and request before activation.
6. Confirm actual shipping tiers in admin settings, enable checkout and set CLOVER_TAX_RULES as a server-only JSON object. Each key is pickup, a US state code, or a state and five-digit ZIP such as AZ-85001. Exact ZIP overrides state. Each value MUST contain parts, warranty and shipping as integer basis points. For example 825 represents 8.25 percent. Sandbox fixture ONLY, not a tax recommendation

    {"pickup":{"parts":825,"warranty":0,"shipping":0},"AZ-85001":{"parts":825,"warranty":0,"shipping":0}}

Use only merchant-approved rates for locations where the rule applies to the full area and product class. There is no address validation, automatic jurisdiction lookup or tax filing. For varying rates within a ZIP, use a proper tax service before enabling that destination. Unsupported destinations, unconfirmed shipping, and freight should use the existing quote form. Shipping uses the store's weight rules, including default weights. This is not live carrier pricing. Tax is a separate line, so verify Clover reporting and receipts before launch.
7. Deploy preview. Test with sandbox cards and compare parts, quantities, warranties, shipping, tax and receipt totals. Verify a real signed callback, merchant ID, session ID, amount format and payment ID. Confirm the order shows paid once, stock drops once, and the return page clears only the matching cart. Test decline, redirect without payment, duplicate notifications, tampered signature, pending refresh, concurrent checkout for the last unit, expired session, pickup and freight. Verify no credentials appear in client responses.
8. After testing, apply the migration to the backed-up production database. Use the production site origin and its matching Clover callback and signing secret. Set approved production rules. Switch CLOVER_MODE to live only on Vercel Production and deploy. Verify the first order against Clover before fulfillment.

## Operations

An order begins as New with a Clover pending note. Online checkout holds stock against other Clover checkouts for 18 minutes. Abandoned orders stay in New for staff reconciliation. Failed session creation can also leave a temporary hold. No automated cleanup, staff email, external marketplace inventory lock, or refund sync is included. Check Clover before cancelling any pending order. Do not issue a second payment link for a pending transaction. Do not edit totals or stock during a hold. Handle refunds through Clover and reconcile separately.

Only signed approved events with the expected amount can automatically mark an order paid. An unrecognized amount, late approval, or stock conflict requires manual review in Supabase clover_sessions and the order timeline. Check logs for unmatched payment IDs. Reconcile pending orders against Clover daily and before releasing parts. A browser redirect is never proof of payment.

To pause new online orders, remove CLOVER_TAX_RULES and redeploy. Keep the webhook, secret and merchant ID active for outstanding payments.

Official references
- https://docs.clover.com/dev/docs/creating-a-hosted-checkout-session
- https://docs.clover.com/dev/docs/ecomm-hosted-checkout-webhook
- https://docs.clover.com/dev/docs/redirecting-customers
