import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { stripTypeScriptTypes } from "node:module";
import assert from "node:assert/strict";
import test from "node:test";

const src=stripTypeScriptTypes(readFileSync("src/lib/clover/orders.ts","utf8"))
  .replace(/^import .*$/gm,"").replace(/^export /gm,"");
function setup() {
  const state={orders:[],products:[{id:"sku",price:60,quantity:1,slug:"test",status:"active",deleted_at:null}],
    order_items:[],order_events:[]};
  const db={
    rpc:async (name,args)=>{
      assert.equal(name,"create_order_request_v2");
      const id="order"+state.orders.length;
      state.orders.push({id,created_at:new Date().toISOString(),status:"new",currency:"USD",deleted_at:null,
        stripe_checkout_session_id:null,stripe_payment_intent_id:null});
      state.order_items.push(...args.p_items.map(i=>({...i,order_id:id})));
      return {data:[{o_id:id,o_number:"GA-1",o_items:1,o_total:60}]};
    },
    from(table) {
      let rows=state[table],patch;
      const read=(r,k)=>k.startsWith("orders.")?state.orders.find(o=>o.id===r.order_id)[k.slice(7)]:r[k];
      const filter=(k,f)=>{ rows=rows.filter(r=>f(read(r,k)));return builder; };
      const run=()=>{if(patch) for(const r of rows) Object.assign(r,patch);return rows.map(r=>({...r}));};
      const builder={
        select:()=>builder,update:p=>{patch=p;return builder;},
        insert:r=>{rows.push(r);return {error:null};},
        eq:(k,v)=>filter(k,x=>x===v),is:(k,v)=>filter(k,x=>x===v),neq:(k,v)=>filter(k,x=>x!==v),
        in:(k,v)=>filter(k,x=>v.includes(x)),gte:(k,v)=>filter(k,x=>x>=v),
        like:(k,v)=>filter(k,x=>x?.startsWith(v.slice(0,-1))),limit:()=>builder,
        single:()=>({data:run()[0]}),maybeSingle:()=>({data:run()[0]}),
        then:resolve=>resolve({data:run()})
      };
      return builder;
    }
  };
  const api=new Function("checkoutDb","createHash","createServiceClient","revalidateCatalog",
    src+";return {reserve,settle,sessionKey}")(()=>db,createHash,()=>null,()=>{});
  const cart={items:[{product_id:"sku",quantity:1,price:6000}],shipping:500,tax:400,total:6900};
  return {state,api,cart};
}
async function opened(){
  const data=setup();
  const order=await data.api.reserve(data.cart);
  assert.ok(order);
  data.state.orders[0].stripe_checkout_session_id=data.api.sessionKey("session");
  return data;
}
test("pending session prevents a competing checkout",async()=>{
  const {state,api,cart}=await opened();
  assert.equal(await api.reserve(cart),null);
  assert.equal(state.orders[1].status,"cancelled");
});
test("approval updates order and stock once",async()=>{
  const {state,api}=await opened();
  assert.equal(await api.settle("session","pay",6900),"paid");
  assert.equal(await api.settle("session","pay",6900),"duplicate");
  assert.equal(state.orders[0].status,"paid");
  assert.equal(state.products[0].quantity,0);
  assert.equal(state.products[0].status,"sold");
  assert.equal(state.order_events.length,1);
});
test("mismatched payment never releases an order",async()=>{
  const {state,api}=await opened();
  assert.equal(await api.settle("session","pay",6901),"review");
  assert.equal(state.orders[0].status,"new");
  assert.equal(state.products[0].quantity,1);
});
test("changed inventory requires review",async()=>{
  const {state,api}=await opened();
  state.products[0].quantity=0;
  assert.equal(await api.settle("session","pay",6900),"review");
  assert.equal(state.orders[0].status,"new");
});
test("price change blocks checkout",async()=>{
  const {state,api,cart}=setup();
  state.products[0].price=61;
  assert.equal(await api.reserve(cart),null);
});
test("late payment requires review",async()=>{
  const {state,api}=await opened();
  state.orders[0].created_at=new Date(Date.now()-20*60000).toISOString();
  assert.equal(await api.settle("session","pay",6900),"review");
});
