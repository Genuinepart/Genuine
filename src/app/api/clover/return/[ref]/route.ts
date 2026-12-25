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
  if (!key || !key.startsWith(ref+".")) return new Response("Check your Clover receipt or contact the store before paying again.",{headers});
  const {data}=await checkoutDb().from("clover_sessions").select("state,order_number").eq("ref",ref).single();
  const paid=data?.state==="paid";
  if (paid && key===ref+"."+createHash("sha256").update(JSON.stringify(await readCart())).digest("hex"))
    await writeCart([]);
  const number = /^GA-[0-9]+$/.test(data?.order_number ?? "") ? (data?.order_number ?? "") : "";
  return new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Genuine Auto &amp; Truck Parts</title><main style="max-width:36rem;margin:10vh auto;padding:2rem;font:18px system-ui">
    <strong>GENUINE AUTO &amp; TRUCK PARTS</strong><h1>${paid?"Payment received":"Checking payment"}</h1>
    <p>Order ${number}</p><p>${paid?"Thank you. Keep your Clover receipt for your records.":
    "Please do not pay again. Refresh this page in a minute. If still pending, contact us with your order number."}</p>
    <a href="/contact">Contact us</a> &nbsp; <a href="/">Return to store</a></main>`,{headers});
}
