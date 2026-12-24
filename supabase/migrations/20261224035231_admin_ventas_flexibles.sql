-- Cash, fulfilment and the commercial decision are independent. Legacy reports
-- keep recognizing revenue once, on delivered_paid. No historical rows rewritten.
alter table public.sales drop constraint if exists sales_status_check,
 add constraint sales_status_check check (status in ('pending_contact','confirmed','preparing','out_for_delivery',
   'delivered_paid','delivered_pending','cancelled','failed_delivery','returned')) not valid,
 add column flex_commercial text, add column flex_logistics text, add column flex_financial text,
 add column flex_discount numeric(14,0) not null default 0,
 add column flex_warnings text[] not null default '{}';
alter table public.sales validate constraint sales_status_check;
alter table public.sale_items add column original_unit_price numeric(14,2);
create table commercial_private.sale_changes (
 request_id uuid primary key, actor uuid not null references public.profiles,
 sale_id uuid not null references public.sales, happened timestamptz not null default clock_timestamp(),
 payload jsonb not null, before_data jsonb, after_data jsonb, result jsonb,
 amount numeric(14,0) not null, method text, session_id uuid references public.cash_sessions,
 movement_id uuid unique references public.financial_movements, deducted jsonb not null default '{}'
);
create index sale_changes_history on commercial_private.sale_changes(sale_id,happened desc);
create index sale_changes_session on commercial_private.sale_changes(session_id) where session_id is not null;
alter table commercial_private.sale_changes enable row level security;
revoke all on commercial_private.sale_changes from public,anon,authenticated;

-- Reverse these receipts from the sale itself so balance, shift and history
-- cannot diverge through a separate generic account adjustment.
create function commercial_private.flex_refund_guard() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.financial_movements m where m.id=new.reversed_movement_id
     and (m.source_type='flex_sale' or (m.source_type in ('sale','pos_split') and
       exists(select from public.sales s where s.id=m.source_id and s.flex_financial is not null)))) then
   raise exception 'Registrá el reintegro desde Editar pedido para actualizar también el saldo de la venta.';
 end if;
 return new;
end $$;
revoke all on function commercial_private.flex_refund_guard() from public,anon,authenticated;
create trigger flex_refund_guard before insert on public.financial_movements
 for each row when (new.reversed_movement_id is not null) execute function commercial_private.flex_refund_guard();

create or replace function commercial_private.shift_totals(p_session uuid)
returns table(cash_sales numeric, bank_sales numeric, bank_count bigint)
language sql stable set search_path='' as $$
 select coalesce(sum(c),0),coalesce(sum(b),0),count(*) filter(where b>0) from (
   select (ticket->>'cash')::numeric c,(ticket->>'bank')::numeric b
   from commercial_private.register_receipts where session_id=p_session
   union all
   select case when method='cash' then amount else 0 end,case when method<>'cash' then amount else 0 end
   from commercial_private.sale_changes where session_id=p_session
 ) payments
$$;

-- The version includes packing, route, prior payments and line data. A second
-- open tab cannot submit the same balance with a different request key.
create function commercial_private.sale_snapshot(sid uuid) returns jsonb
language sql stable set search_path='' as $$
 select d || jsonb_build_object('version',md5(d::text)) from (
 select to_jsonb(s) || jsonb_build_object(
 'items',coalesce((select jsonb_agg(to_jsonb(i)||jsonb_build_object('unit_sale_price',coalesce(i.original_unit_price,i.unit_sale_price))
     order by i.sort_order,i.id) from public.sale_items i where i.sale_id=s.id),'[]'::jsonb),
 'customer_name_snapshot',coalesce(s.customer_name_snapshot,c.full_name),
 'customer_phone_snapshot',coalesce(s.customer_phone_snapshot,c.phone),
 'service',coalesce(j.service,case when s.fulfillment_type='transportadora' then 'shipping' else s.fulfillment_type end,'pickup'),
 'slot',t.slot,'driver_id',r.driver,'payer',t.payer,'invoice',coalesce(t.invoice,false),
 'personal',coalesce(t.personal,false),'warnings',s.flex_warnings,'discount',s.flex_discount,
 'has_preview',exists(select from billing.previews where sale_id=s.id),
 'commercial',coalesce(s.flex_commercial,case s.status when 'pending_contact' then 'pending' when 'cancelled' then 'cancelled'
   when 'delivered_paid' then 'sold' when 'returned' then 'cancelled' else 'confirmed' end),
 'logistics',case when s.status in ('delivered_paid','delivered_pending') then 'delivered'
   when s.status='returned' then 'returned' when s.status='out_for_delivery' then 'in_transit'
   when j.route_id is not null then 'assigned' when j.packed is not null or t.ready is not null then 'prepared'
   else coalesce(s.flex_logistics,'unprepared') end,
 'financial',coalesce(s.flex_financial,case when s.status='delivered_paid' then 'paid' when s.status='returned' then 'refunded'
    when j.credited is not null or s.amount_received>0 then 'partial' else 'pending' end),
 'paid',case when s.flex_financial is not null then s.amount_received when s.status='returned' then 0
    when s.status='delivered_paid' then s.total_collected
    else greatest(s.amount_received,case when j.credited is not null then j.transfer else 0 end) end,
 'packed',j.packed,'confirmed',j.confirmed,'job_updated',j.updated_at,'route',r.id,'closed',r.closed,'credited',j.credited
 ) d from public.sales s left join public.customers c on c.id=s.customer_id
 left join commercial_private.delivery_jobs j on j.sale_id=s.id
 left join commercial_private.delivery_routes r on r.id=j.route_id
 left join commercial_private.dispatch_details t on t.sale_id=s.id where s.id=sid
 ) snap
$$;

create function commercial_private.flexible_sale(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare x jsonb;
begin
 if not exists(select from public.profiles where id=auth.uid() and is_active and role='admin') then raise exception 'Solo administración.'; end if;
 x:=commercial_private.sale_snapshot(p_id);
 if p_id is not null and x is null then raise exception 'No se encontró el pedido.'; end if;
 return jsonb_build_object('sale',x,'today',(now() at time zone 'America/Asuncion')::date,
 'cash_id',(select default_cash_account_id from public.business_settings where id),
 'bank_id',(select default_transfer_account_id from public.business_settings where id),
 'session_open',exists(select from public.cash_sessions where status='open'),
 'accounts',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'account_type',account_type,'is_cash_account',is_cash_account)
      order by sort_order,name) from public.financial_accounts where is_active),'[]'::jsonb),
 'resellers',coalesce((select jsonb_agg(jsonb_build_object('id',id,'full_name',full_name) order by full_name)
     from public.profiles where is_active and role='reseller'),'[]'::jsonb),
 'drivers',coalesce((select jsonb_agg(jsonb_build_object('id',id,'full_name',full_name) order by full_name)
     from public.profiles where is_active and role='driver'),'[]'::jsonb),
 'products',coalesce((select jsonb_agg(to_jsonb(q) order by q.name) from (
    select p.id,p.name,p.model,p.barcode,d.sku,p.stock_quantity,p.wholesale_price,p.trade_price,d.retail_price,p.suggested_price,p.cost_price,
      p.available_stock_quantity+coalesce((select sum(quantity) from public.sale_stock_reservations
        where product_id=p.id and sale_id=p_id and status='active'),0) available
    from public.products p left join public.product_admin_details d on p.id=d.product_id
 ) q),'[]'::jsonb));
end $$;

-- Only the administrative editor can change the balance or undo stock already
-- posted by this workflow. Routine warehouse actions still use the existing RPCs.
create function commercial_private.flex_guard() returns trigger language plpgsql set search_path='' as $$
begin
 if old.flex_commercial is null or current_setting('camaraza.flex_edit',true)=old.id::text then return new; end if;
 -- Existing checkout / driver RPCs have already checked permissions, tender,
 -- shift, availability and consumed each reservation in this transaction.
 if old.status in ('pending_contact','confirmed','preparing','out_for_delivery')
   and new.status='delivered_paid' and old.amount_received=0 and old.financial_income_movement_id is null
   and new.amount_received=old.total_collected and new.total_collected=old.total_collected
   and not exists(select from public.sale_items i join public.product_admin_details a on a.product_id=i.product_id
     where i.sale_id=old.id and a.track_inventory and not exists(select from public.sale_stock_reservations b
       where b.sale_item_id=i.id and b.status='consumed' and b.quantity=i.quantity and b.consumed_at=now()))
 then
   new.flex_financial:='paid'; new.flex_logistics:='delivered'; new.flex_commercial:='sold';
   return new;
 end if;
 -- Register checkout attaches the newly inserted movement in a second UPDATE.
 if new.status='delivered_paid' and old.status='delivered_paid' and old.financial_income_movement_id is null
   and new.amount_received=old.amount_received and old.total_collected=new.total_collected
   and exists(select from public.financial_movements m where m.id=new.financial_income_movement_id
      and m.source_type='sale' and m.source_id=old.id and m.movement_type='sale_income' and m.created_at=now())
 then return new; end if;
 if (old.total_collected,old.product_id,old.quantity,old.amount_received,old.financial_income_movement_id,
     old.product_sale_price,old.reseller_id,old.reseller_commission,old.flex_commercial,old.flex_financial,old.flex_logistics)
    is distinct from
    (new.total_collected,new.product_id,new.quantity,new.amount_received,new.financial_income_movement_id,
     new.product_sale_price,new.reseller_id,new.reseller_commission,new.flex_commercial,new.flex_financial,new.flex_logistics)
    or (old.status<>new.status and (old.status in ('delivered_paid','delivered_pending','returned','cancelled')
      or new.status in ('delivered_paid','delivered_pending','returned','cancelled'))) then
   raise exception 'Usá Editar pedido o Cobrar o entregar para conservar los pagos y el stock de esta venta.';
 end if;
 if new.status='out_for_delivery' then new.flex_logistics:='in_transit'; end if;
 return new;
end $$;
create trigger zz_flexible_guard before update on public.sales for each row execute function commercial_private.flex_guard();

-- Persist a line at its original cost, net of a proportional discount. Allocate
-- cumulative rounding differences to the next line so all totals match exactly.
create function commercial_private.flex_items(sid uuid, lines jsonb, gross numeric, discount numeric, commission numeric)
returns void language plpgsql set search_path='' as $$
declare q record; used uuid[]:='{}'; acc numeric:=0; part numeric:=0; comm numeric:=0;
 net numeric; gain numeric; line_id uuid; seq int:=0; loc uuid;
begin
 update public.sale_stock_reservations set status='released',released_at=now()
  where sale_id=sid and status='active';
 for q in select p.id,p.name,p.model,d.sku,coalesce(i.unit_cost_snapshot,p.cost_price,0) cost,
   l.quantity qty,l.unit_sale_price price,i.id prev,i.product_name_snapshot old_name,i.product_sku_snapshot old_sku
   from rows from(jsonb_to_recordset(lines) as (id uuid,product_id uuid,quantity int,unit_sale_price numeric))
   with ordinality l(id,product_id,quantity,unit_sale_price,ord)
   join public.products p on l.product_id=p.id left join public.product_admin_details d on d.product_id=p.id
   left join public.sale_items i on i.sale_id=sid and i.product_id=p.id and i.id=l.id order by l.ord
 loop
   seq:=seq+1;
   acc:=acc+q.qty*q.price;
   net:=q.qty*q.price-round(acc*discount/greatest(gross,1))+part;
   part:=round(acc*discount/greatest(gross,1));
   gain:=round(acc*commission/greatest(gross,1))-comm;
   comm:=comm+gain;
   line_id:=coalesce(q.prev,gen_random_uuid());
   if line_id=any(used) then raise exception 'Hay dos líneas con la misma referencia.'; end if;
   used:=array_append(used,line_id);
   insert into public.sale_items(id,sale_id,product_id,product_name_snapshot,product_model_snapshot,product_sku_snapshot,
      quantity,unit_sale_price,original_unit_price,unit_cost_snapshot,unit_commission_snapshot,
      line_subtotal,line_cost_total,line_commission_total,sort_order)
   values(line_id,sid,q.id,coalesce(q.old_name,q.name),q.model,coalesce(q.old_sku,q.sku),q.qty,
      round(net/q.qty,2),q.price,q.cost,round(gain/q.qty,2),net,q.qty*q.cost,gain,seq)
   on conflict(id) do update set quantity=excluded.quantity,unit_sale_price=excluded.unit_sale_price,
     original_unit_price=excluded.original_unit_price,unit_commission_snapshot=excluded.unit_commission_snapshot,
     line_subtotal=excluded.line_subtotal,line_cost_total=excluded.line_cost_total,line_commission_total=excluded.line_commission_total,
     sort_order=excluded.sort_order;
 end loop;
 if seq<>jsonb_array_length(lines) then raise exception 'Un producto ya no está disponible en el catálogo.'; end if;
 -- Preserve the complete history of reservations when a line is removed.
 update public.sale_stock_reservations set sale_item_id=null where sale_id=sid and sale_item_id<>all(used);
 delete from public.sale_items where sale_id=sid and id<>all(used);
 for loc in select distinct product_id from public.sale_stock_reservations where sale_id=sid order by product_id loop
   perform public.recalculate_product_reserved_stock(loc);
 end loop;
end $$;

-- Store only the units actually removed. A shortage may be regularized later
-- without consuming somebody else's reservation or returning phantom units.
create function commercial_private.flex_stock(sid uuid, previous jsonb, target text, request uuid)
returns jsonb language plpgsql set search_path='' as $$
declare q record; item record; removed jsonb:='{}'; was int; take int; need int; loc uuid;
begin
 for q in select p.id,p.stock_quantity stock,p.available_stock_quantity avail,coalesce(d.track_inventory,true) track,
   coalesce((select sum(i.quantity) from public.sale_items i where i.sale_id=sid and i.product_id=p.id),0)::int qty,
   p.cost_price cost from public.products p left join public.product_admin_details d on d.product_id=p.id
   where previous ? p.id::text or exists(select from public.sale_items i where i.sale_id=sid and i.product_id=p.id)
   order by p.id for update of p
 loop
   was:=coalesce((previous->>q.id::text)::int,0);
   need:=case when target='delivered' and (q.track or was>0) then least(q.qty,was+q.avail) else 0 end;
   if need>0 then removed:=removed||jsonb_build_object(q.id::text,need); end if;
   if need<>was then
     loc:=coalesce(loc,public.admin_default_inventory_location());
     update public.products set stock_quantity=stock_quantity+was-need,updated_at=now() where id=q.id;
     insert into public.inventory_movements(product_id,location_id,movement_type,quantity_delta,stock_before,stock_after,
       unit_cost_snapshot,reason,source_type,source_id,created_by)
     values(q.id,loc,case when need>was then 'sale_delivery' else 'sale_return' end,was-need,q.stock,q.stock+was-need,
        q.cost,'Ajuste de unidades del pedido '||(select sale_number from public.sales where id=sid),'flex_sale',request,auth.uid());
   end if;
   if q.track and target not in ('delivered','returned','cancelled') then
     take:=q.avail+was;
     for item in select id,quantity from public.sale_items where sale_id=sid and product_id=q.id order by sort_order loop
       exit when take<=0;
       loc:=coalesce(loc,public.admin_default_inventory_location());
       insert into public.sale_stock_reservations(sale_id,sale_item_id,product_id,location_id,quantity,status)
         values(sid,item.id,q.id,loc,least(item.quantity,take),'active');
       take:=take-item.quantity;
     end loop;
     perform public.recalculate_product_reserved_stock(q.id);
   end if;
 end loop;
 return removed;
end $$;

create function commercial_private.flex_dispatch(sid uuid, d jsonb, paid numeric, due numeric, flow text, stamp timestamptz)
returns void language plpgsql set search_path='' as $$
declare j commercial_private.delivery_jobs; r commercial_private.delivery_routes;
 route uuid; driver_id uuid:=nullif(d->>'driver_id','')::uuid; kind text:=d->>'service'; slot_name text:=nullif(d->>'slot','');
 dt date:=(d->>'day')::date; start_at timestamptz; end_at timestamptz; verified bigint:=0; admin_paid numeric;
 zone_name text; active_job boolean:=flow not in ('returned','cancelled'); packed_at timestamptz; conf timestamptz;
begin
 select * into j from commercial_private.delivery_jobs where sale_id=sid for update;
 select * into r from commercial_private.delivery_routes where id=j.route_id for update;
 if j.credited is not null then verified:=least(paid,j.transfer); end if;
 admin_paid:=greatest(0,paid-verified);
 -- Driver collections already on an older route belong to that route.
 if j.route_id is not null and (select status from public.sales where id=sid)='delivered_paid' then
   admin_paid:=greatest(0,admin_paid-greatest(0,(select total_collected from public.sales where id=sid)-j.transfer-j.admin_collected));
 end if;
 if kind in ('delivery','express') then
   select z.zone into zone_name from commercial_private.delivery_zones z where
     commercial_private.city_key(z.city)=commercial_private.city_key(d->>'city') limit 1;
 end if;
 start_at:=(dt+case when slot_name='pm' then time '13:00' else time '09:30' end) at time zone 'America/Asuncion';
 end_at:=(dt+case when slot_name='am' then time '13:00' else time '18:00' end) at time zone 'America/Asuncion';
 if kind='express' and j.service=kind and dt=(j.departure at time zone 'America/Asuncion')::date then
   start_at:=j.departure; end_at:=j.finish;
 end if;
 if driver_id is not null and kind in ('delivery','express') and active_job then
   if r.driver=driver_id and ((r.departure at time zone 'America/Asuncion')::date=dt or r.closed is not null)
       and (r.closed is null or flow='delivered') then route:=r.id;
   else
     insert into commercial_private.delivery_routes(driver,label,departure,finish,capacity,assigned_by,started)
     values(driver_id,coalesce(zone_name,'Asignación directa'),start_at,end_at,1,auth.uid(),
       case when flow in ('in_transit','delivered') then stamp end) returning id into route;
   end if;
 end if;
 if active_job and flow in ('prepared','in_transit','delivered') then packed_at:=coalesce(j.packed,stamp); elsif flow='assigned' then packed_at:=j.packed; end if;
 if active_job then conf:=case when flow in ('in_transit','delivered') then coalesce(j.confirmed,stamp) else j.confirmed end; end if;
 insert into commercial_private.delivery_jobs(sale_id,service,accepted,departure,finish,route_id,position,confirmed,confirmed_by,
    packed,loaded,returned,transfer,admin_collected,credited,updated_at)
 values(sid,kind,active_job,case when kind<>'pickup' and (slot_name is not null or route is not null or kind='express') then start_at end,
   case when kind<>'pickup' and (slot_name is not null or route is not null or kind='express') then end_at end,
   route,case when route=j.route_id then j.position when route is not null then 1 end,conf,case when conf is not null then coalesce(j.confirmed_by,auth.uid()) end,
   packed_at,case when route is not null and flow in ('in_transit','delivered') then coalesce(j.loaded,stamp) end,
   case when flow='returned' then coalesce(j.returned,stamp) end,
   case when verified>0 then verified when d->>'method'='transfer' then greatest(0,due) else 0 end,
   admin_paid,case when verified>0 then j.credited end,now())
 on conflict(sale_id) do update set service=excluded.service,accepted=excluded.accepted,departure=excluded.departure,
    finish=excluded.finish,route_id=excluded.route_id,position=excluded.position,confirmed=excluded.confirmed,
    confirmed_by=excluded.confirmed_by,packed=excluded.packed,loaded=excluded.loaded,returned=excluded.returned,
    transfer=excluded.transfer,admin_collected=excluded.admin_collected,credited=excluded.credited,updated_at=now(),
    eta=case when route=j.route_id then j.eta end,hold=false,failed=null,issue=null;
 insert into commercial_private.dispatch_details(sale_id,invoice,payer,slot,zone,ready,ready_by)
 values(sid,coalesce((d->>'invoice')::bool,false),nullif(trim(d->>'payer'),''),slot_name,zone_name,packed_at,
   case when packed_at is not null then auth.uid() end)
 on conflict(sale_id) do update set invoice=excluded.invoice,payer=excluded.payer,slot=excluded.slot,zone=excluded.zone,
   ready=excluded.ready,ready_by=excluded.ready_by;
 insert into commercial_private.delivery_log(sale_id,route_id,actor,kind,note)
 values(sid,route,auth.uid(),'admin_edit','Actualización de pedido · '||coalesce(d->>'action','save'));
end $$;

create function commercial_private.save_flexible_sale(p_key uuid,p_body jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 d jsonb:=p_body; actor_id uuid:=auth.uid(); sid uuid; existing boolean; old_data jsonb; saved jsonb;
 prev commercial_private.sale_changes; s public.sales; j commercial_private.delivery_jobs;
 lines jsonb:=d->'items'; line record; previous jsonb; removed jsonb; alerts text[]:='{}'; notices text[]:='{}';
 commercial text:=d->>'commercial'; flow text:=d->>'logistics'; state text; financial text; action_name text:=d->>'action';
 kind text:=d->>'service'; method_name text:=d->>'method'; account uuid; seller uuid; v_driver uuid;
 dt date; stamp timestamptz; local_now timestamp:=now() at time zone 'America/Asuncion';
 gross numeric; amount numeric; shipping numeric; discount numeric; commission numeric; total numeric; paid numeric; balance numeric;
 cost numeric; units int; first_item public.sale_items; session_key uuid; mv uuid; num bigint;
 inactive boolean; requested_invoice boolean; transfer_confirmed boolean; paid_commission boolean; sent_to_customer boolean;
begin
 if not exists(select from public.profiles where id=actor_id and is_active and role='admin') then raise exception 'Solo administración.'; end if;
 if p_key is null or jsonb_typeof(d) is distinct from 'object' then raise exception 'Revisá la solicitud.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_key::text,0));
 select * into prev from commercial_private.sale_changes where request_id=p_key;
 if found then
   if prev.actor<>actor_id or prev.payload<>d then raise exception 'Ya se utilizó esta referencia para otra operación.'; end if;
   return prev.result;
 end if;
 sid:=nullif(d->>'id','')::uuid; existing:=sid is not null;
 if existing then
   select * into s from public.sales where id=sid for update;
   if not found then raise exception 'No se encontró el pedido.'; end if;
   select * into j from commercial_private.delivery_jobs where sale_id=sid for update;
   old_data:=commercial_private.sale_snapshot(sid);
   if old_data->>'version' is distinct from d->>'version' then raise exception 'El pedido cambió. Volvé a abrirlo para revisar el saldo.'; end if;
   select case when s.status='delivered_paid' and after_data->>'status' not in ('delivered_pending','delivered_paid')
     then null else deducted end into previous from commercial_private.sale_changes where sale_id=sid order by happened desc limit 1;
   if previous is null and s.status='delivered_paid' then
     select jsonb_object_agg(k.product_id::text,k.n) into previous from (
       select i.product_id,sum(i.quantity) n from public.sale_items i
       left join public.product_admin_details a on a.product_id=i.product_id
       where i.sale_id=sid and i.product_id is not null and coalesce(a.track_inventory,true) group by i.product_id
     ) k;
   end if;
 else sid:=gen_random_uuid(); end if;
 previous:=coalesce(previous,'{}'::jsonb);
 dt:=coalesce((d->>'day')::date,local_now::date);
 stamp:=(dt+local_now::time) at time zone 'America/Asuncion';
 seller:=nullif(d->>'reseller_id','')::uuid; v_driver:=nullif(d->>'driver_id','')::uuid;
 account:=nullif(d->>'account_id','')::uuid;
 if coalesce(commercial,'') not in ('pending','confirmed','sold','cancelled') or
    coalesce(flow,'') not in ('unprepared','prepared','assigned','in_transit','delivered','returned') or
    coalesce(kind,'') not in ('pickup','delivery','shipping','express') or
    coalesce(method_name,'') not in ('cash','transfer','card') or
    coalesce(action_name,'') not in ('save','collect','deliver','both','refund') then raise exception 'Revisá la operación y los estados.'; end if;
 if commercial='cancelled' and flow<>'returned' then flow:='unprepared'; end if;
 inactive:=commercial='cancelled' or flow='returned';
 if kind not in ('delivery','express') or inactive then v_driver:=null; d:=d||jsonb_build_object('driver_id',null); end if;
 if v_driver is not null and not exists(select from public.profiles where id=v_driver and is_active and role='driver') then
   raise exception 'Elegí un repartidor activo o quitá la asignación.'; end if;
 if nullif(trim(d->>'map'),'') is not null and trim(d->>'map') !~* '^https?://[^[:space:]]+$' then
   raise exception 'Revisá el enlace de ubicación o dejalo vacío.'; end if;
 if jsonb_typeof(lines) is distinct from 'array' or jsonb_array_length(lines) not between 1 and 500 then raise exception 'Agregá los productos de la venta.'; end if;
 if exists(select from jsonb_to_recordset(lines) as l(product_id uuid,quantity int,unit_sale_price numeric)
    where product_id is null or quantity is null or quantity not between 1 and 100000 or unit_sale_price is null or
     unit_sale_price not between 0 and 9999999999 or unit_sale_price<>trunc(unit_sale_price)) then raise exception 'Revisá los precios y las cantidades.'; end if;
 select sum(l.quantity*l.unit_sale_price),sum(l.quantity) into gross,units
 from jsonb_to_recordset(lines) l(quantity int,unit_sale_price numeric);
 discount:=coalesce((d->>'discount')::numeric,0); shipping:=coalesce((d->>'fee')::numeric,0);
 commission:=case when seller is null then 0 else coalesce((d->>'commission')::numeric,0) end;
 amount:=coalesce((d->>'amount')::numeric,0);
 if discount not between 0 and gross or shipping<0 or commission<0 or (gross=0 and commission>0)
    or exists(select from unnest(array[discount,shipping,commission,amount]) v where trunc(v)<>v or abs(v)>999999999999)
 then raise exception 'Revisá el descuento, la comisión y los montos en guaraníes.'; end if;
 total:=gross-discount+shipping;
 paid:=coalesce((old_data->>'paid')::numeric,0)+amount; balance:=(case when inactive then 0 else total end)-paid;
 if paid<0 or (amount>0 and balance<0) or (action_name in ('both','collect'))<>(amount>0) or
    (action_name='refund')<>(amount<0) or (action_name in ('deliver','both') and flow<>'delivered') then
    raise exception 'El importe no coincide con la acción o supera el saldo disponible.'; end if;
 transfer_confirmed:=coalesce((d->>'transferConfirmed')::bool,false);
 if amount<>0 and (method_name='transfer' or amount<0) and not transfer_confirmed then
    raise exception 'Confirmá el movimiento real antes de registrarlo.'; end if;
 if amount<>0 then
   if not exists(select from public.financial_accounts where id=account and is_active and
      account_type=case when method_name='cash' then 'cash' else 'bank' end) then raise exception 'Elegí una cuenta de cobro activa.'; end if;
   if amount>0 and method_name='cash' and (d->>'cash_tendered_amount')::numeric<amount then raise exception 'Revisá el efectivo recibido.'; end if;
   select id into session_key from public.cash_sessions where status='open' and
      (method_name<>'cash' or financial_account_id=account) order by opened_at desc limit 1 for update;
   if session_key is null then alerts:=array_append(alerts,'Movimiento fuera de turno. Conciliá el importe en Cuentas.'); end if;
 end if;
 financial:=case when balance<0 then 'credit' when paid=0 and (amount<0 or old_data->>'financial'='refunded') then 'refunded'
    when paid=0 and (inactive or total>0) then 'pending' when balance>0 then 'partial' else 'paid' end;
 state:=case when flow='returned' then 'returned' when inactive then 'cancelled' when flow='delivered' then
   case when balance<=0 then 'delivered_paid' else 'delivered_pending' end
   when flow='in_transit' then 'out_for_delivery' when flow in ('prepared','assigned') then 'preparing'
   when commercial='pending' then 'pending_contact' else 'confirmed' end;
 if balance<0 then alerts:=array_append(alerts,'Saldo a favor de '||abs(balance)::bigint||' Gs. Registrá el reintegro al realizarlo.'); end if;
 if flow='delivered' and balance>0 then alerts:=array_append(alerts,'Entregado con saldo de '||balance::bigint||' Gs. por cobrar.'); end if;
 if not inactive and kind<>'pickup' then
   if nullif(trim(d->>'phone'),'') is null or nullif(trim(d->>'city'),'') is null or
      (kind<>'shipping' and coalesce(nullif(trim(d->>'address'),''),nullif(trim(d->>'map'),'')) is null) then
      alerts:=array_append(alerts,'Faltan datos de contacto o de entrega.'); end if;
   if kind in ('delivery','express') and v_driver is null and flow in ('assigned','in_transit','delivered') then
      alerts:=array_append(alerts,'Entrega sin repartidor asignado.'); end if;
   if dt<local_now::date or (dt=local_now::date and (case when d->>'slot'='am' then time '13:00' else time '18:00' end)<local_now::time) then
      notices:=array_append(notices,'El horario de entrega ya pasó.'); end if;
 end if;
 if existing and (amount>0 or flow='delivered') and old_data->>'logistics'<>'delivered' then
   if j.confirmed is null then notices:=array_append(notices,'La coordinación no estaba confirmada.'); end if;
   if j.packed is null then notices:=array_append(notices,'El pedido todavía no estaba preparado.'); end if;
 end if;
 if not existing and flow='delivered' then
   -- Direct counter sales need no extra dialog for omitted logistics.
   if kind<>'pickup' then notices:=array_append(notices,'Entrega directa sin preparación previa.'); end if;
 end if;
 if not existing and dt<local_now::date then notices:=array_append(notices,'Venta anterior. El movimiento se registra ahora sin modificar cierres previos.'); end if;
 if existing and (s.status='delivered_paid' or s.amount_received>0) and (s.total_collected<>total or inactive or s.payment_method<>method_name)
   then notices:=array_append(notices,'Se conservan los cobros anteriores. Solo se mueve el importe que confirmes ahora.'); end if;
 paid_commission:=coalesce(s.commission_paid,false) or s.commission_payment_id is not null;
 if paid_commission and (seller is distinct from s.reseller_id or commission<>s.reseller_commission or state<>'delivered_paid') then
   alerts:=array_append(alerts,'Comisión ya liquidada. Revisá el ajuste con el revendedor antes de otro pago.'); end if;
 if exists(select from commercial_private.courier_earnings e where e.sale_id=sid and e.paid is not null
    and (e.driver is distinct from v_driver or state<>'delivered_paid')) then alerts:=array_append(alerts,'Revisá el pago ya liquidado al repartidor.'); end if;
 requested_invoice:=coalesce((d->>'invoice')::bool,false);
 sent_to_customer:=coalesce((old_data->>'has_preview')::bool,false);
 if sent_to_customer then alerts:=array_append(alerts,'Se conserva la factura vinculada. Revisá por separado cualquier corrección fiscal.'); end if;
 if not inactive and commission>gross-discount then notices:=array_append(notices,'La comisión supera el importe de los productos.'); end if;
 -- Lock products in the same order for substitutions and concurrent sales.
 perform p.id from public.products p where previous ? p.id::text
   or p.id in (select (l->>'product_id')::uuid from jsonb_array_elements(lines) l)
   or exists(select from public.sale_stock_reservations where sale_id=sid and product_id=p.id and status='active')
   order by p.id for update;
 if not inactive then
   for line in select p.name,k.qty-p.available_stock_quantity-coalesce((previous->>p.id::text)::int,0)
      -coalesce((select sum(quantity) from public.sale_stock_reservations where sale_id=sid and product_id=p.id and status='active'),0) missing
     from (select product_id,sum(quantity) qty from jsonb_to_recordset(lines) i(product_id uuid,quantity int) group by product_id) k
     join public.products p on p.id=k.product_id left join public.product_admin_details a on a.product_id=p.id
     where coalesce(a.track_inventory,true)
   loop
     if line.missing>0 then alerts:=array_append(alerts,'Regularizá el stock de '||line.name||' ('||line.missing||' ud.).'); end if;
   end loop;
 end if;
 if cardinality(alerts||notices)>0 and not coalesce((d->>'override')::bool,false) then
   return jsonb_build_object('confirm',alerts||notices);
 end if;

 perform set_config('camaraza.cancel_sale_id',sid::text,true);
 perform set_config('camaraza.delivery_edit',sid::text,true);
 perform set_config('camaraza.flex_edit',sid::text,true);
 if not existing then
   insert into public.sales(id,created_by,sale_type,status,operation_date,ordered_at,product_name_snapshot,fulfillment_type,register_origin)
   values(sid,actor_id,'direct','pending_contact',dt,stamp,'Venta rápida',case when kind='express' then 'delivery' else kind end,
     case when kind='pickup' then 'counter' else 'web' end) returning * into s;
 end if;
 num:=s.sale_number;
 perform commercial_private.flex_items(sid,lines,gross,discount,commission);
 select sum(i.line_cost_total) into cost from public.sale_items i where i.sale_id=sid;
 select * into first_item from public.sale_items where sale_id=sid order by sort_order limit 1;
 removed:=commercial_private.flex_stock(sid,previous,case when inactive then 'cancelled' else flow end,p_key);
 perform commercial_private.flex_dispatch(sid,d,paid,balance,case when state='cancelled' then 'cancelled' else flow end,stamp);
 -- Record the adjustment under the currently locked shift, never under a
 -- previous closed ticket. A refund reduces this shift's cash reserve first.
 insert into commercial_private.sale_changes(request_id,actor,sale_id,payload,before_data,amount,method,session_id,deducted)
 values(p_key,actor_id,sid,p_body,old_data,amount,method_name,session_key,removed);
 if amount<>0 then
   insert into public.financial_movements(account_id,movement_type,direction,amount,description,source_type,source_id,created_by)
   values(account,case when amount>0 then 'sale_income' else 'manual_expense' end,case when amount>0 then 'income' else 'expense' end,
     abs(amount),case when amount>0 then 'Cobro' else 'Reintegro' end||' · PED-'||lpad(num::text,6,'0')||' · '||dt,
     'flex_sale',p_key,actor_id) returning id into mv;
 end if;
 update public.sales set
   product_id=case when jsonb_array_length(lines)=1 and gross>discount and cost>0 then first_item.product_id end,
   product_name_snapshot=case when jsonb_array_length(lines)=1 then first_item.product_name_snapshot else jsonb_array_length(lines)||' productos' end,
   product_model_snapshot=case when jsonb_array_length(lines)=1 then first_item.product_model_snapshot end,quantity=units,
   sale_type=case when seller is null then 'direct' else 'reseller' end,reseller_id=seller,reseller_commission=commission,
   customer_name_snapshot=nullif(trim(d->>'name'),''),customer_phone_snapshot=nullif(trim(d->>'phone'),''),
   delivery_city=nullif(trim(d->>'city'),''),delivery_neighborhood=nullif(trim(d->>'district'),''),
   delivery_address=nullif(trim(d->>'address'),''),delivery_map_url=nullif(trim(d->>'map'),''),
   delivery_reference=nullif(trim(d->>'reference'),''),delivery_schedule=nullif(trim(d->>'schedule'),''),
   admin_notes=nullif(trim(d->>'admin_notes'),''),operation_date=dt,
   product_sale_price=gross-discount,product_cost=cost,delivery_charged=shipping,
   fulfillment_type=case when kind='express' then 'delivery' else kind end,
   payment_method=method_name,payment_timing=case when paid>0 and flow<>'delivered' then 'prepaid' else 'on_delivery' end,
   financial_account_id=case when amount<>0 then account else coalesce(s.financial_account_id,account) end,
   financial_income_movement_id=case when paid=0 then null else coalesce(s.financial_income_movement_id,j.credited,mv) end,
   cash_tendered_amount=case when method_name='cash' then coalesce((d->>'cash_tendered_amount')::numeric,s.cash_tendered_amount) end,
   amount_received=paid,flex_discount=discount,flex_commercial=commercial,flex_financial=financial,flex_logistics=flow,flex_warnings=alerts,
   status=state,confirmed_at=case when commercial in ('sold','confirmed') then coalesce(s.confirmed_at,stamp) end,
   dispatched_at=case when flow in ('in_transit','delivered') and kind<>'pickup' then coalesce(s.dispatched_at,stamp) end,
   delivered_at=case when flow='delivered' then case when dt=s.operation_date then coalesce(s.delivered_at,stamp) else stamp end end,
   paid_at=case when paid>0 and balance<=0 then coalesce(s.paid_at,now()) end,
   cancelled_at=case when state='cancelled' then coalesce(s.cancelled_at,now()) end,
   cancellation_reason=case when state='cancelled' then coalesce(s.cancellation_reason,'other') end,
   cancellation_note=case when state='cancelled' then coalesce(s.cancellation_note,'Anulado desde Editar pedido') end,
   returned_at=case when flow='returned' then coalesce(s.returned_at,now()) end
 where id=sid;
 -- The existing trigger handles first deliveries. Re-use the same earning on
 -- reassignment or reopening unless a real payout already closed it.
 update commercial_private.courier_earnings e set voided=true where e.sale_id=sid and e.paid is null
   and (state<>'delivered_paid' or v_driver is null);
 if state='delivered_paid' and v_driver is not null then
   insert into commercial_private.courier_earnings(sale_id,route,driver,zone,earned,amount)
   select sid,b.route_id,v_driver,t.zone,x.delivered_at,
     (select cr.amount from commercial_private.courier_rates cr where cr.zone=t.zone and (cr.driver=v_driver or cr.driver is null)
       order by cr.driver nulls last limit 1)
   from commercial_private.delivery_jobs b join commercial_private.dispatch_details t using(sale_id)
     join public.sales x on x.id=b.sale_id where b.sale_id=sid and b.route_id is not null
   on conflict(sale_id) do update set route=excluded.route,driver=excluded.driver,zone=excluded.zone,
    earned=excluded.earned,amount=excluded.amount,voided=false where commercial_private.courier_earnings.paid is null and
     (commercial_private.courier_earnings.voided or commercial_private.courier_earnings.driver<>excluded.driver
      or commercial_private.courier_earnings.route<>excluded.route or commercial_private.courier_earnings.zone is distinct from excluded.zone);
 end if;
 saved:=jsonb_build_object('id',sid,'number',num,'warnings',alerts,'skipped',notices,'paid',paid,'total',total,'balance',balance,
    'financial',financial,'logistics',flow,'commercial',commercial,'status',state,
    'invoice_warning',case when not inactive and requested_invoice and not sent_to_customer and state<>'delivered_paid' then 'Venta guardada. Factura pendiente.' end);
 update commercial_private.sale_changes set after_data=commercial_private.sale_snapshot(sid),result=saved,movement_id=mv where request_id=p_key;
 return saved;
end $$;

create function public.admin_flexible_sale(p_id uuid default null) returns jsonb language sql stable security invoker set search_path='' as $$
 select commercial_private.flexible_sale(p_id)
$$;
create function public.admin_save_flexible_sale(p_key uuid,p_body jsonb) returns jsonb language sql security invoker set search_path='' as $$
 select commercial_private.save_flexible_sale(p_key,p_body)
$$;
revoke all on function commercial_private.sale_snapshot(uuid),commercial_private.flex_guard(),
 commercial_private.flex_items(uuid,jsonb,numeric,numeric,numeric),commercial_private.flex_stock(uuid,jsonb,text,uuid),
 commercial_private.flex_dispatch(uuid,jsonb,numeric,numeric,text,timestamptz),
 commercial_private.flexible_sale(uuid),commercial_private.save_flexible_sale(uuid,jsonb),
 public.admin_flexible_sale(uuid),public.admin_save_flexible_sale(uuid,jsonb) from public,anon,authenticated;
grant execute on function commercial_private.flexible_sale(uuid),commercial_private.save_flexible_sale(uuid,jsonb),
 public.admin_flexible_sale(uuid),public.admin_save_flexible_sale(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
