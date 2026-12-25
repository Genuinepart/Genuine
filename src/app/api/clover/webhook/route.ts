import { authentic, payment } from "@/lib/clover/core.mjs";
import { settle } from "@/lib/clover/orders";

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
    try {
      const result=await settle(paid.session,paid.id,paid.cents);
      if (result==="review") console.error("Review payment in Orders",paid.id);
    } catch {
      console.error("Check payment and inventory in Orders",paid.id);
      return new Response(null,{status:503});
    }
  }
  return new Response(null,{status:200});
}
