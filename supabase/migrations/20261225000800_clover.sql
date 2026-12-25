begin;
create table public.clover_sessions(
  ref uuid primary key, session_id text unique, payment_id text unique,
  order_id uuid unique not null references public.orders(id) on delete restrict,
  order_number text not null, amount integer not null check(amount>0),
  expires_at timestamptz not null default (now()+interval '18 minutes'),
  state text not null default 'pending' check(state in ('pending','review','paid'))
);
alter table public.clover_sessions enable row level security;
revoke all on public.clover_sessions from public,anon,authenticated;
grant select,update,insert on public.clover_sessions to service_role;
create index clover_pending on public.clover_sessions(expires_at) where state='pending';

create function public.clover_reserve(ref uuid, details jsonb) returns text
language plpgsql security invoker set search_path='' as $$
declare r record; rowitem jsonb; available int; held int;
  fees integer := (details->>'shipping')::int + (details->>'tax')::int;
begin
  if (select count(distinct x->>'product_id') from jsonb_array_elements(details->'items') x)
    <> jsonb_array_length(details->'items') then raise exception 'Duplicate item'; end if;
  for rowitem in select value from jsonb_array_elements(details->'items') order by value->>'product_id' loop
    select quantity into available from public.products where id=(rowitem->>'product_id')::uuid
      and price*100=(rowitem->>'price')::integer and status='active' and deleted_at is null for update;
    if not found then raise exception 'Part changed'; end if;
    select coalesce(sum(i.quantity),0) into held from public.order_items i
      join public.clover_sessions c on c.order_id=i.order_id
      where i.product_id=(rowitem->>'product_id')::uuid and c.state='pending' and c.expires_at>now();
    if available-held < (rowitem->>'quantity')::int then raise exception 'Part held'; end if;
  end loop;
  select * into strict r from public.create_order_request_v2((details->>'customer')::uuid,
    details->>'email',details->>'name',details->>'phone',details#>>'{address,postal_code}',
    'Clover pending - '||(details->>'method')||'. Do not send a second payment link.',details->'items');
  if r.o_items<>jsonb_array_length(details->'items') or r.o_total*100+fees<>(details->>'total')::int
    then raise exception 'Total changed'; end if;
  update public.orders set shipping_total=(details->>'shipping')::numeric/100,
    tax_total=(details->>'tax')::numeric/100,total=(details->>'total')::numeric/100,
    shipping_address=nullif(details->'address','null'::jsonb),shipping_method=details->>'method'
    where id=r.o_id;
  insert into public.clover_sessions(ref,order_id,order_number,amount)
    values ($1,r.o_id,r.o_number,(details->>'total')::int);
  return r.o_number;
end $$;

create function public.clover_paid(sid text,pid text,cents integer) returns text
language plpgsql security invoker set search_path='' as $$
declare c public.clover_sessions; o public.orders; bad boolean;
begin
  select * into c from public.clover_sessions where session_id=sid for update;
  if not found then return 'unknown'; end if;
  if c.payment_id=pid then return c.state; end if;
  if c.payment_id is not null then
    insert into public.order_events(order_id,kind,message) values(c.order_id,'payment','Review extra Clover payment '||pid);
    return 'review';
  end if;
  select * into strict o from public.orders where id=c.order_id for update;
  perform p.id from public.products p join public.order_items i on i.product_id=p.id
    where i.order_id=c.order_id order by p.id for update of p;
  bad := cents is distinct from c.amount or o.total*100<>c.amount or o.status<>'new'
    or o.deleted_at is not null or c.expires_at<=now() or not exists
    (select 1 from public.order_items where order_id=c.order_id) or exists
    (select 1 from public.order_items i left join public.products p on p.id=i.product_id
      where i.order_id=c.order_id and (p.id is null or p.quantity<i.quantity or p.status<>'active' or p.deleted_at is not null));
  if not bad then
    update public.products p set quantity=p.quantity-i.quantity,
      status=case when p.quantity=i.quantity then 'sold' else p.status end
      from public.order_items i where i.order_id=c.order_id and i.product_id=p.id;
    update public.orders set status='paid',notes='Clover paid - '||shipping_method where id=c.order_id;
  else
    update public.orders set staff_notes=concat_ws(E'\n',staff_notes,'Clover approval needs review. Verify amount and stock before fulfillment. '||pid)
      where id=c.order_id;
  end if;
  update public.clover_sessions set payment_id=pid,state=case when bad then 'review' else 'paid' end
    where ref=c.ref;
  insert into public.order_events(order_id,kind,message) values(c.order_id,'payment',
    case when bad then 'Review Clover approval ' else 'Clover paid ' end||pid);
  return case when bad then 'review' else 'paid' end;
end $$;
revoke execute on function public.clover_reserve(uuid,jsonb), public.clover_paid(text,text,integer) from public,anon,authenticated;
grant execute on function public.clover_reserve(uuid,jsonb), public.clover_paid(text,text,integer) to service_role;
commit;
