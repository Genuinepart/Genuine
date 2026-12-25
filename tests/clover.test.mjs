import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { pricing, authentic, payment, trustedCheckout } from "../src/lib/clover/core.mjs";

test("separate rates and rounding in cents",()=>{
  assert.deepEqual(pricing(10005,1000,850,{parts:1000,warranty:500,shipping:0}),{tax:1051,total:12906});
  assert.deepEqual(pricing(2000,0,0,{parts:0,warranty:0,shipping:0}),{tax:0,total:2000});
});
test("missing coverage, unknown shipping and invalid rates fail closed",()=>{
  for(const p of [null,{}, {parts:-1,warranty:0,shipping:0}]) assert.equal(pricing(100,0,0,p),null);
  assert.equal(pricing(100,0,-1,{parts:0,warranty:0,shipping:0}),null);
});
test("signature binds original body and timestamp",()=>{
  const raw='{"test":1}';
  const now=1000000;
  const header="t=1000,v1="+createHmac("sha256","demo").update("1000."+raw).digest("hex");
  assert.ok(authentic(raw,header,"demo",now));
  assert.ok(!authentic(raw+" ",header,"demo",now));
  assert.ok(!authentic(raw,header,"other",now));
  assert.ok(!authentic(raw,header,"demo",now+301000));
  assert.ok(!authentic(raw,"","demo",now));
});
test("only matching approved payments are considered",()=>{
  const e={MerchantId:"demo",Status:"APPROVED",Type:"PAYMENT",Data:"session-1",Id:"pay-1",Message:"Approved for 100"};
  assert.deepEqual(payment(e,"demo"),{session:"session-1",id:"pay-1",cents:100});
  assert.equal(payment(e,"other"),null);
  assert.equal(payment({...e,Status:"DECLINED"},"demo"),null);
  assert.equal(payment({...e,Message:"Unknown"},"demo").cents,-1);
});
test("redirect destination",()=>{
  assert.ok(trustedCheckout("https://checkout.clover.com/example"));
  assert.ok(!trustedCheckout("https://checkout.clover.com.example.org/"));
  assert.ok(!trustedCheckout("http://checkout.clover.com/"));
});
