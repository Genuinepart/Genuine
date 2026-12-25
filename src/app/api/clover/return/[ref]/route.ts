import { cookies } from "next/headers";
import { createHash } from "node:crypto";
import { checkoutDb } from "@/lib/clover/server";
import { readCart, writeCart } from "@/lib/cart/cookie";

export async function GET(_request:Request, context:{params:Promise<{ref:string}>}) {
  const {ref}=await context.params;
  const jar=await cookies();
  const key=jar.get("clover_cart")?.value;
  const headers={"Content-Type":"text/html; charset=utf-8","Cache-Control":"private, no-store",
    "Referrer-Policy":"no-referrer"};
  if (!/^[a-f0-9-]{36}$/.test(ref) || !key || !key.startsWith(ref+".")) return new Response("Check your Clover receipt or contact the store before paying again.",{headers});
  const {data}=await checkoutDb().from("orders").select("status,order_number,stripe_payment_intent_id").eq("id",ref).is("deleted_at",null).single();
  const paid=Boolean(data?.stripe_payment_intent_id?.startsWith("clover:") && ["paid","shipped","completed"].includes(data?.status ?? ""));
  if (paid && key===ref+"."+createHash("sha256").update(JSON.stringify(await readCart())).digest("hex"))
    await writeCart([]);
  const orderNumber: unknown = data?.order_number;
  const number = typeof orderNumber === "string" && /^GA-[0-9]+$/.test(orderNumber) ? orderNumber : "";
  return new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Genuine Auto &amp; Truck Parts</title><main style="max-width:36rem;margin:10vh auto;padding:2rem;font:18px system-ui">
    <strong>GENUINE AUTO &amp; TRUCK PARTS</strong><h1>${paid?"Payment received":"Checking payment"}</h1>
    ${number ? "<p>Order "+number+"</p>" : ""}<p>${paid?"Thank you. Keep your Clover receipt for your records.":
    "Please do not pay again. Refresh this page in a minute. If still pending, contact us with your order number."}</p>
    <a href="/contact">Contact us</a> &nbsp; <a href="/">Return to store</a></main>`,{headers});
}
