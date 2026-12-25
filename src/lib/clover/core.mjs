import { createHmac, timingSafeEqual } from "node:crypto";

export function pricing(parts, warranty, shipping, policy) {
  const costs = [parts,warranty,shipping];
  const rates = [policy?.parts,policy?.warranty,policy?.shipping];
  if (!costs.every(x => Number.isSafeInteger(x) && x >= 0) ||
      !rates.every(x => Number.isInteger(x) && x >= 0 && x <= 10000)) return null;
  const tax = Math.round(costs.reduce((v,c,i) => v+c*rates[i],0)/10000);
  const total = parts+warranty+shipping+tax;
  return parts > 0 && total < 1e9 ? {tax,total} : null;
}

export function authentic(raw, header, secret, now = Date.now()) {
  const tags = header.split(",").map(s => s.trim());
  const time = tags.find(s => /^t=\d+$/.test(s))?.slice(2);
  if (!secret || !time || Math.abs(now/1000-Number(time)) > 300) return false;
  const expected = createHmac("sha256",secret).update(time+".").update(raw).digest();
  return tags.some(s => /^v1=[\da-f]{64}$/i.test(s) &&
    timingSafeEqual(expected,Buffer.from(s.slice(3),"hex")));
}

export function payment(event, merchant) {
  const x = Object.fromEntries(Object.entries(event ?? {}).map(([k,v])=>[k.toLowerCase(),v]));
  if (!merchant || x.merchantid !== merchant || x.type !== "PAYMENT" || x.status !== "APPROVED" ||
      ![x.id,x.data].every(v=>typeof v==="string" && /^[\w-]{1,128}$/.test(v))) return null;
  const match = /^approved for (\d+)$/i.exec(String(x.message ?? "").trim());
  const amount = x.amount ?? (match ? Number(match[1]) : null);
  return {session:x.data,id:x.id,cents:Number.isSafeInteger(amount) && amount>0 ? amount : -1};
}

export function trustedCheckout(url) {
  const target = new URL(url);
  return target.protocol === "https:" && !target.username && !target.password && !target.port &&
    target.hostname.endsWith(".clover.com");
}
