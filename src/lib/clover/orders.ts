import "server-only";
import { createHash } from "node:crypto";
import { checkoutDb } from "./server";
import { createServiceClient } from "@/lib/supabase/admin";
import { revalidateCatalog } from "@/lib/admin/server";

// Reuse the store's existing unique provider reference columns. Never store a hosted URL.
export function sessionKey(session:string) {
  return "clover:"+createHash("sha256").update(session).digest("hex");
}
type Line = {product_id:string;quantity:number;price:number;warranty_tier:string;
  warranty_label:string;warranty_days:number;warranty_unit_price:number};
type Details = {customer:string|null;name:string;email:string;phone:string;method:string;
  address:{line1:string;city:string;region:string;postal_code:string}|null;
  shipping:number;tax:number;total:number;items:Line[]};

export async function reserve(d:Details) {
  const db=checkoutDb();
  const {data,error}=await db.rpc("create_order_request_v2",{
    p_customer_id:d.customer,p_name:d.name,p_email:d.email,p_phone:d.phone,
    p_postal_code:d.address?.postal_code ?? null,
    p_notes:"Clover checkout pending. Verify payment before releasing parts.",p_items:d.items
  });
  const order=data?.[0];
  if (error || !order?.o_id) return null;
  const id:string=order.o_id;
  const hold="clover:hold:"+id;
  const initial=await db.from("orders").update({
    shipping_method:d.method,shipping_address:d.address,shipping_total:d.shipping/100,
    tax_total:d.tax/100,total:d.total/100,stripe_checkout_session_id:hold
  }).eq("id",id).eq("status","new").is("stripe_checkout_session_id",null).select("created_at").single();
  if (initial.error || !initial.data) return null;
  const cancel=async()=>{
    await db.from("orders").update({status:"cancelled",notes:"Checkout stopped before opening Clover."})
      .eq("id",id).eq("status","new").eq("stripe_checkout_session_id",hold);
    return null;
  };
  if (order.o_items!==d.items.length || Math.round(order.o_total*100)+d.shipping+d.tax!==d.total)
    return cancel();
  // Publish the hold before checking for overlapping sessions. Two racing requests
  // can both be rejected. Prefer that to selling a unique used part twice.
  const ids=d.items.map(i=>i.product_id);
  const overlaps=await db.from("order_items").select("order_id,orders!inner(id)")
    .in("product_id",ids).neq("order_id",id).like("orders.stripe_checkout_session_id","clover:%")
    .in("orders.status",["new","confirmed"]).gte("orders.created_at",new Date(Date.now()-18*60000).toISOString()).limit(1);
  if (overlaps.error || !overlaps.data || overlaps.data.length) return cancel();
  const stock=await db.from("products").select("id,quantity,price").in("id",ids)
    .eq("status","active").is("deleted_at",null);
  if (stock.error || !d.items.every(i=>stock.data?.some(p=>p.id===i.product_id &&
    p.quantity>=i.quantity && Math.round(p.price*100)===i.price))) return cancel();
  return {id,number:String(order.o_number),hold,cancel,created:Date.parse(initial.data.created_at)};
}

export async function settle(session:string,paymentId:string,cents:number) {
  const db=checkoutDb();
  const key=sessionKey(session);
  const pid="clover:"+paymentId;
  const result=await db.from("orders").select("id,status,total,currency,deleted_at,created_at,stripe_payment_intent_id")
    .eq("stripe_checkout_session_id",key).maybeSingle();
  if (result.error) throw new Error("Order lookup failed");
  const o=result.data;
  if (!o) return "unknown";
  if (o.stripe_payment_intent_id===pid) return "duplicate";
  const event=async(message:string)=>{
    const saved=await db.from("order_events").insert({order_id:o.id,kind:"payment",message:message+" "+pid});
    if (saved.error) console.error("Clover timeline needs review",o.id);
  };
  if (o.deleted_at || o.status!=="new" || o.stripe_payment_intent_id || o.currency!=="USD" ||
      cents<=0 || Math.round(Number(o.total)*100)!==cents || Date.now()-Date.parse(o.created_at)>18*60000) {
    await event("Review Clover approval and stock before fulfillment.");
    return "review";
  }
  const items=await db.from("order_items").select("product_id,quantity").eq("order_id",o.id);
  if (items.error || !items.data?.length) throw new Error("Missing order lines");
  // A single conditional update wins even if Clover delivers the event twice.
  const claim=await db.from("orders").update({stripe_payment_intent_id:pid,
    notes:"Clover approved. Verify stock if this order remains New."})
    .eq("id",o.id).eq("status","new").eq("total",o.total).is("deleted_at",null)
    .is("stripe_payment_intent_id",null).select("id").maybeSingle();
  if (claim.error) throw new Error("Cannot claim payment");
  if (!claim.data) return "duplicate";
  const slugs:string[]=[];
  for (const item of items.data) {
    const {data:p}=await db.from("products").select("quantity,slug").eq("id",item.product_id)
      .eq("status","active").is("deleted_at",null).single();
    const remaining=p ? p.quantity-item.quantity : -1;
    const saved=remaining<0 || !p ? null : await db.from("products")
      .update({quantity:remaining,status:remaining===0?"sold":"active"})
      .eq("id",item.product_id).eq("quantity",p.quantity).eq("status","active").is("deleted_at",null)
      .select("slug").single();
    if (!saved?.data) {
      await event("Payment approved. Reconcile inventory manually. Already deducted: "+(slugs.join(", ")||"none"));
      return "review";
    }
    slugs.push(saved.data.slug);
  }
  const done=await db.from("orders").update({status:"paid",notes:"Paid through Clover."})
    .eq("id",o.id).eq("status","new").eq("total",o.total).eq("stripe_payment_intent_id",pid)
    .is("deleted_at",null).select("id").single();
  await event(done.data?"Clover payment received.":"Review payment. Stock already deducted.");
  const service=createServiceClient();
  if (service) await revalidateCatalog(service,{productSlugs:slugs});
  return done.data?"paid":"review";
}
