"use server";

import { reserve, sessionKey } from "@/lib/clover/orders";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { clover, checkoutDb, policies } from "@/lib/clover/server";
import { pricing, trustedCheckout } from "@/lib/clover/core.mjs";
import { readCart } from "@/lib/cart/cookie";
import { buildCartSnapshot } from "@/lib/cart/snapshot";
import { getFlags } from "@/lib/settings/server";
import { checkSpam } from "@/lib/forms/spam";
import { getCustomer } from "@/lib/auth/session";

const field = z.string().trim().min(1).max(100);
const schema = z.object({
  name:field, email:z.email().max(254),phone:z.string().trim().min(7).max(32),
  delivery:z.enum(["pickup","ship"]),startedAt:z.string(),website:z.string().optional()
});
const address = z.object({line1:field,city:field,region:z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
  postal_code:z.string().trim().regex(/^[0-9]{5}$/)});
const cents = (x:number) => Math.round(x*100);

async function begin(form:FormData) {
  const config=clover();
  const fields=Object.fromEntries(form);
  const parsed=schema.safeParse(fields);
  if (!config || !parsed.success || !(await getFlags()).checkoutEnabled) return null;
  const d=parsed.data;
  if (await checkSpam("clover",d)!=="ok") return null;
  const shipping=d.delivery==="ship";
  const addr=shipping ? address.parse(fields) : null;
  const rules=policies();
  const rule=addr ? rules[addr.region+"-"+addr.postal_code] ?? rules[addr.region] : rules.pickup;
  const cart=await readCart();
  const view=await buildCartSnapshot(cart);
  if (!view.units || view.error || view.unavailable || view.lines.some(l=>l.isFreight) ||
      view.lines.some(l=>cart.find(i=>i.productId===l.productId)?.quantity!==l.quantity)) return null;
  const freight=shipping ? view.shipping.kind==="quote" ? cents(view.shipping.amount) : -1 : 0;
  const price=pricing(cents(view.subtotal),cents(view.warrantyTotal),freight,rule);
  if (!price) return null;
  const customer=await getCustomer();
  const db=checkoutDb();
  const order=await reserve({
    customer:customer?.customer.userId ?? null,name:d.name, email:d.email,phone:d.phone,method:d.delivery,
    address:addr,shipping:freight,tax:price.tax,total:price.total,
    items:view.lines.map(l=>({product_id:l.productId,quantity:l.quantity,price:cents(l.price),
      warranty_tier:l.warranty.id,warranty_label:l.warranty.label,warranty_days:l.warranty.days,
      warranty_unit_price:l.warranty.unitPrice}))
  });
  if (!order) return null;
  const {id:reference,number}=order;
  try {
  const lines=view.lines.map(l=>({name:l.sku+" - "+l.title.slice(0,55),unitQty:l.quantity,
    price:cents(l.price)+cents(l.warranty.unitPrice),note:number+" / "+l.warranty.label+" warranty"}));
  if (freight) lines.push({name:"Shipping",unitQty:1,price:freight,note:number});
  if (price.tax) lines.push({name:"Tax",unitQty:1,price:price.tax,note:number});
  if (lines.reduce((s,l)=>s+l.unitQty*l.price,0)!==price.total) return order.cancel();
  const result=await fetch(config.base+"/invoicingcheckoutservice/v1/checkouts",{
    method:"POST",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000),
    headers:{"Content-Type":"application/json","X-Clover-Merchant-Id":config.merchant,
      Authorization:"Bearer "+config.token},
    body:JSON.stringify({customer:{email:d.email},tips:{enabled:false},shoppingCart:{lineItems:lines},
      redirectUrls:{success:config.origin+"/api/clover/return/"+reference,
        failure:config.origin+"/cart?clover=failed"}})
  });
  if (!result.ok) return order.cancel();
  const {href,checkoutSessionId}=await result.json();
  if (typeof checkoutSessionId!=="string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(checkoutSessionId) ||
      typeof href!=="string" || !trustedCheckout(href) || !(Date.now()-order.created<60000)) return order.cancel();
  const linked=await db.from("orders").update({stripe_checkout_session_id:sessionKey(checkoutSessionId)})
    .eq("id",reference).eq("status","new").eq("stripe_checkout_session_id",order.hold)
    .eq("total",price.total/100).is("deleted_at",null).select("id").single();
  if (linked.error || !linked.data) return order.cancel();
  (await cookies()).set("clover_cart",reference+"."+createHash("sha256").update(JSON.stringify(cart)).digest("hex"),
    {secure:true,httpOnly:true,sameSite:"lax",path:"/",maxAge:3600});
  return href;
  } catch { return order.cancel(); }
}

export async function startClover(form:FormData) {
  const url=await begin(form).catch(()=>null);
  redirect(url ?? "/cart?clover=unavailable#checkout");
}


