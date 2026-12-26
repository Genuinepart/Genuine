const API = "https://apisandbox.dev.clover.com/invoicingcheckoutservice/v1/checkouts";
const TEST_MERCHANT = "TG3SSJTN19EB1";

const headers = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};

function enabled() {
  return process.env.VERCEL_ENV === "preview" &&
    process.env.VERCEL_GIT_COMMIT_REF === "clover-checkout" &&
    process.env.CLOVER_MERCHANT_ID === TEST_MERCHANT &&
    Boolean(process.env.CLOVER_API_TOKEN?.trim());
}

function page(message: string, showForm = true, status = 200) {
  return new Response(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Clover Sandbox Test</title>
<style>
body{font:20px system-ui;background:#f3f4f5;color:#172019}
main{max-width:640px;margin:8vh auto;padding:32px;background:white;border-radius:12px}
button,a{display:inline-block;background:#167d39;color:white;padding:16px 24px;font:700 20px system-ui;border:0;border-radius:8px;cursor:pointer;text-decoration:none}
</style>
</head>
<body><main>
<h1>Clover Sandbox Test</h1>
<p><strong>TEST ONLY — no real payment or inventory changes.</strong></p>
<p>${message}</p>
${showForm ? '<form method="post"><button type="submit">Open $1.00 test checkout</button></form>' : ''}
</main></body></html>`, {status, headers});
}

export async function GET() {
  if (!enabled()) return new Response("Not found", {status:404});
  return page("Use sandbox test card details only.");
}

export async function POST(request: Request) {
  if (!enabled()) return new Response("Not found", {status:404});

  const allowedOrigins = [
    process.env.VERCEL_URL,
    process.env.VERCEL_BRANCH_URL
  ].filter(Boolean).map(host => `https://${host}`);

  const origin = request.headers.get("origin");

  if (!origin || !allowedOrigins.includes(origin)) {
    return page("Open the test page directly.", false, 403);
  }

  try {
    const result = await fetch(API, {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: {
        "Accept": "application/json",
        "Content-Type": "application/json",
        "Authorization": "Bearer " + process.env.CLOVER_API_TOKEN!,
        "X-Clover-Merchant-Id": TEST_MERCHANT
      },
      body: JSON.stringify({
        customer: {},
        tips: {enabled:false},
        shoppingCart: {
          lineItems: [{
            name:"Demo auto part — sandbox only",
            note:"Not a real order",
            price:100,
            unitQty:1
          }]
        }
      })
    });

    if (!result.ok) {
      return page(`Clover returned HTTP ${result.status}.`, true, 502);
    }

    const {href, checkoutSessionId} = await result.json();

    if (typeof href !== "string" || typeof checkoutSessionId !== "string" || !checkoutSessionId) {
      return page("No checkout URL returned.", true, 502);
    }

    const url = new URL(href);

    if (url.protocol !== "https:" || url.username || url.password || url.port || !url.hostname.endsWith(".clover.com")) {
      return page("Untrusted checkout URL.", true, 502);
    }

    const safeLink = url.href.replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

    return page(
      `✅ Connected successfully!<br><br><a href="${safeLink}" rel="noreferrer">Continue to Clover Checkout</a>`,
      false
    );
  } catch {
    return page("Unable to connect to Clover Sandbox.", true, 502);
  }
}
