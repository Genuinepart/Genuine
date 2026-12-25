import { authentic, payment } from "@/lib/clover/core.mjs";
import { checkoutDb } from "@/lib/clover/server";

export async function POST(request: Request) {
  const secret = process.env.CLOVER_WEBHOOK_SECRET;
  if (!secret) return new Response(null,{status:503});
  const raw = await request.text();
  if (!authentic(raw,request.headers.get("clover-signature") ?? "",secret))
    return new Response(null,{status:401});
  let body;
  try { body=JSON.parse(raw); } catch { return new Response(null,{status:400}); }
  const paid = payment(body,process.env.CLOVER_MERCHANT_ID);
  if (paid) {
    const {error,data} = await checkoutDb().rpc("clover_paid",{
      sid:paid.session, pid:paid.id, cents:paid.cents
    });
    if (error) return new Response(null,{status:503});
    if (data !== "paid") console.error("Clover payment requires manual review",paid.id);
  }
  return new Response(null,{status:200});
}
