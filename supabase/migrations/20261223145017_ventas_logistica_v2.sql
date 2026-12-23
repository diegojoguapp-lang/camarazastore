-- Persist approval requests separately from operational sales. All access through scoped functions.
create table commercial_private.sale_proposals (
 id uuid primary key, ref bigint generated always as identity unique, seller uuid not null references public.profiles,
 payload jsonb not null, state text not null default 'pending' check(state in ('pending','approved','revise','rejected')),
 reason text, sale_id uuid unique references public.sales, reviewed_by uuid references public.profiles,
 created timestamptz not null default now(), updated timestamptz not null default now(), events jsonb not null default '[]'
);
create index sale_proposals_queue on commercial_private.sale_proposals(state,updated desc);
create index sale_proposals_owner on commercial_private.sale_proposals(seller,updated desc);
create unique index sale_proposals_shop_ref on commercial_private.sale_proposals(seller,(payload->>'shopRef'))
 where state<>'rejected' and nullif(payload->>'shopRef','') is not null;
create table commercial_private.dispatch_details(
 sale_id uuid primary key references public.sales, invoice boolean not null, payer text, personal boolean not null default false,
 recipient text, contact text, checklist jsonb not null default '{}', zone text, slot text, ready timestamptz, ready_by uuid references public.profiles
);
create table commercial_private.courier_rates(
 zone text not null, driver uuid references public.profiles, amount bigint not null check(amount between 0 and 99999999),
 actor uuid not null references public.profiles, updated timestamptz not null default now(),
 unique nulls not distinct(zone,driver)
);
create table commercial_private.courier_earnings(
 sale_id uuid primary key references public.sales, route uuid not null references commercial_private.delivery_routes,
 driver uuid not null references public.profiles, zone text, earned timestamptz not null, amount bigint check(amount between 0 and 99999999),
 expense uuid, paid timestamptz, paid_by uuid references public.profiles, note text, voided boolean not null default false
);
create index courier_dates on commercial_private.courier_earnings(driver,earned);
alter table commercial_private.delivery_zones add column am_limit integer check(am_limit between 0 and 999),
 add column pm_limit integer check(pm_limit between 0 and 999);
alter table commercial_private.delivery_routes add column declared bigint check(declared>=0), add column submitted timestamptz,
 add column difference_note text;
alter table commercial_private.sale_proposals enable row level security;
alter table commercial_private.dispatch_details enable row level security;
alter table commercial_private.courier_rates enable row level security;
alter table commercial_private.courier_earnings enable row level security;
revoke all on commercial_private.sale_proposals,commercial_private.dispatch_details,commercial_private.courier_rates,commercial_private.courier_earnings from public,anon,authenticated;
create function commercial_private.city_key(s text) returns text language sql immutable set search_path='' as $$
 select translate(lower(regexp_replace(trim(s),'[[:space:]]+',' ','g')),'áéíóúü','aeiouu')
$$;
do $$ begin
 if exists(select 1 from commercial_private.delivery_zones group by commercial_private.city_key(city) having count(*)>1)
 then raise exception 'Hay ciudades repetidas. Revisá sus tarifas antes de unificarlas.'; end if;
end $$;
create unique index delivery_zone_key on commercial_private.delivery_zones(commercial_private.city_key(city));

-- City quotas are optional. A zero quota explicitly closes a shift.
create function commercial_private.slot_left(c text,d date,h text,skip_id uuid default null)
returns int stable language sql set search_path='' as $$
 select greatest(0,case h when 'am' then z.am_limit else z.pm_limit end -
   (select count(*) from public.sales s join commercial_private.delivery_jobs j on j.sale_id=s.id
    where s.id is distinct from skip_id and s.operation_date=d and commercial_private.city_key(s.delivery_city)=commercial_private.city_key(c)
    and s.status not in ('cancelled','returned') and j.accepted and j.service in ('delivery','express')
    and (case when (j.departure at time zone 'America/Asuncion')::time<time '14:00' then 'am' else 'pm' end)=h))::int
 from commercial_private.delivery_zones z where commercial_private.city_key(z.city)=commercial_private.city_key(c)
 and active and (case h when 'am' then z.am_limit else z.pm_limit end) is not null
$$;
create function commercial_private.check_dispatch(d jsonb, skip_id uuid default null) returns void
language plpgsql set search_path='' as $$
declare kind text:=d->>'service'; h text:=d->>'slot'; dt date:=(d->>'day')::date; z commercial_private.delivery_zones;
begin
 if jsonb_typeof(d) is distinct from 'object' then raise exception 'Revisá los datos del pedido.'; end if;
 if d->>'invoice' is null or d->>'invoice' not in ('yes','no') then raise exception 'Indicá si necesita factura.'; end if;
 if d->>'invoice'='yes' then perform billing.check_buyer(d->'buyer'); end if;
 if length(trim(coalesce(d->>'name','')))<3 or length(regexp_replace(coalesce(d->>'phone',''),'[^0-9]','','g')) not between 8 and 15
 then raise exception 'Revisá el nombre y el celular.'; end if;
 if dt is null or dt not between (now() at time zone 'America/Asuncion')::date and (now() at time zone 'America/Asuncion')::date+30
 then raise exception 'Elegí una fecha dentro de los próximos 30 días.'; end if;
 if d->>'method' in ('split','transfer') and coalesce(length(trim(d->>'payer')),0) not between 2 and 120 then raise exception 'Ingresá el titular de la transferencia.'; end if;
 if coalesce((d->>'personal')::boolean,false) and kind is distinct from 'pickup' then raise exception 'Elegí retiro personal.'; end if;
 if nullif(trim(d->>'recipient'),'') is not null or nullif(trim(d->>'contact'),'') is not null then
   if length(trim(coalesce(d->>'recipient','')))<2 or length(regexp_replace(coalesce(d->>'contact',''),'[^0-9]','','g')) not between 8 and 15
     then raise exception 'Completá el nombre y celular de quien recibe.'; end if;
 end if;
 if kind in ('delivery','express') then
   if not coalesce(commercial_private.delivery_map(trim(d->>'map')),false) or coalesce(length(trim(d->>'district')),0) not between 2 and 100
    or coalesce(length(trim(d->>'reference')),0) not between 3 and 350 then raise exception 'Revisá dirección, ubicación y referencias.'; end if;
   select * into z from commercial_private.delivery_zones where commercial_private.city_key(city)=commercial_private.city_key(d->>'city') and active;
   if not found or z.price is distinct from (d->>'fee')::numeric then raise exception 'La ciudad o tarifa cambió. Revisá el envío.'; end if;
   if kind='express' then h:=case when (d->>'start')::time<time '14:00' then 'am' else 'pm' end;
   elsif coalesce(h,'') not in ('am','pm') or ((dt+(case h when 'am' then time '08:30' else time '12:30' end)) at time zone 'America/Asuncion')<now() then
     raise exception 'El turno cerró. Elegí otro horario.'; end if;
   if commercial_private.slot_left(z.city,dt,h,skip_id)=0 then raise exception 'Sin cupo en esa franja. Elegí otra fecha u horario.'; end if;
 elsif kind='shipping' then
   if coalesce(length(trim(d->>'document')),0)<3 or coalesce(length(trim(d->>'carrier')),0)<2 or d->>'method' is distinct from 'transfer' or
    (dt+time '13:00') at time zone 'America/Asuncion'<=now() then raise exception 'Revisá destinatario, transportadora, transferencia y cierre de las 13:00.'; end if;
 elsif kind is distinct from 'pickup' then raise exception 'Elegí una modalidad de entrega.'; end if;
end $$;

create function commercial_private.attach_dispatch(sid uuid,d jsonb) returns void language plpgsql set search_path='' as $$
declare z text;
begin
 select zone into z from commercial_private.delivery_zones where commercial_private.city_key(city)=commercial_private.city_key(d->>'city');
 insert into commercial_private.dispatch_details(sale_id,invoice,payer,personal,recipient,contact,zone,slot)
 values(sid,d->>'invoice'='yes',left(d->>'payer',120),coalesce((d->>'personal')::boolean,false),nullif(trim(left(d->>'recipient',100)),''),
  nullif(trim(left(d->>'contact',25)),''),z,d->>'slot')
 on conflict(sale_id) do update set invoice=excluded.invoice,payer=excluded.payer,personal=excluded.personal,
 recipient=excluded.recipient,contact=excluded.contact,zone=excluded.zone,slot=excluded.slot,checklist='{}',ready=null,ready_by=null;
 if d->>'invoice'='yes' then
  insert into billing.buyers(sale_id,buyer,updated_by) values(sid,billing.check_buyer(d->'buyer'),auth.uid())
  on conflict(sale_id) do update set buyer=excluded.buyer,updated_by=excluded.updated_by,updated_at=clock_timestamp();
 end if;
end $$;

CREATE OR REPLACE FUNCTION commercial_private.materialize_order(p_request uuid, p_data jsonb, uid uuid, commit_sale boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 prev commercial_private.delivery_requests; s public.sales; cid uuid; acct uuid;
 typ text:=p_data->>'service'; method text:=p_data->>'method'; v_city text:=trim(p_data->>'city');
 buyer text:=trim(p_data->>'name'); tel text:=trim(p_data->>'phone'); loc text:=trim(p_data->>'map');
 day date:=(p_data->>'day')::date; starts timestamptz; ends timestamptz; total bigint:=0; fee bigint:=0;
 bank bigint:=coalesce((p_data->>'transfer')::bigint,0); tender bigint:=nullif(p_data->>'tender','')::bigint;
 line record; cnt int:=0; item uuid; items jsonb:=p_data->'items'; gain numeric;
begin
 if uid is null or auth.uid() is null or (commit_sale and not coalesce(public.is_admin(),false)) or (not commit_sale and uid<>auth.uid()) then raise exception 'Sin permiso.'; end if;
 perform commercial_private.check_dispatch(p_data);
 if not exists(select from public.profiles where id=uid and is_active and role='reseller') then raise exception 'Ingresá como revendedor activo.'; end if;
 if p_request is null or length(p_data::text)>32000 or jsonb_typeof(items) is distinct from 'array'
   or jsonb_array_length(items) not between 1 and 30 then raise exception 'Revisá los productos del pedido.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,15));
 select * into prev from commercial_private.delivery_requests where id=p_request;
 if found then
   if prev.actor<>uid or p_data<>prev.payload then raise exception 'Este pedido ya fue enviado. Revisá Mis ventas.'; end if;
   select * into s from public.sales where id=prev.sale_id;
   return jsonb_build_object('id',s.id,'number',s.sale_number);
 end if;
 if coalesce(typ,'') not in ('delivery','pickup','shipping','express') or coalesce(method,'') not in ('cash','transfer','split')
  or coalesce(length(buyer),0) not between 3 and 120 or coalesce(tel,'') !~ '^[+0-9 ()-]{8,25}$'
  or length(regexp_replace(tel,'[^0-9]','','g')) not between 8 and 15
  or day is null or day not between (now() at time zone 'America/Asuncion')::date and (now() at time zone 'America/Asuncion')::date+30
  or (typ<>'pickup' and coalesce(length(v_city),0) not between 2 and 80) then raise exception 'Revisá el cliente, el teléfono y la fecha.'; end if;
 if typ in ('delivery','express') then
   if not commercial_private.delivery_map(loc) or coalesce(length(trim(p_data->>'reference')),0)<3 then raise exception 'Agregá el enlace de Google Maps y una referencia.'; end if;
   select z.price into fee from commercial_private.delivery_zones z where commercial_private.city_key(z.city)=commercial_private.city_key(v_city) and active;
   if not found or fee is distinct from (p_data->>'fee')::bigint then raise exception 'Revisá la tarifa vigente de la ciudad.'; end if;
   if typ='express' then
     starts:=(day+(p_data->>'start')::time) at time zone 'America/Asuncion';
     ends:=(day+(p_data->>'end')::time) at time zone 'America/Asuncion';
   elsif p_data->>'slot' in ('am','pm') then
     starts:=(day+case p_data->>'slot' when 'am' then time '09:30' else time '14:00' end) at time zone 'America/Asuncion';
     ends:=(day+case p_data->>'slot' when 'am' then time '13:00' else time '18:00' end) at time zone 'America/Asuncion';
   end if;
   if starts is null or ends is null or ends<=starts or starts<now()+(case when typ='delivery' and p_data->>'slot'='am' then interval '60 minutes' else interval '90 minutes' end) or ends>starts+interval '5 hours'
     then raise exception 'El turno está cerrado. Elegí otro horario disponible.'; end if;
 elsif typ='shipping' and day=(now() at time zone 'America/Asuncion')::date and (now() at time zone 'America/Asuncion')::time>=time '13:00'
    then raise exception 'La recepción de encomiendas cerró a las 13:00. Elegí otro día.';
 elsif typ='shipping' and (method<>'transfer' or coalesce(length(trim(p_data->>'document')),0)<3 or coalesce(length(trim(p_data->>'carrier')),0)<2)
    then raise exception 'Completá la cédula, la transportadora y el pago por transferencia.'; end if;
 if typ='pickup' and method='split' then raise exception 'Para retiro elegí un solo medio de pago.'; end if;
 if exists(select from jsonb_to_recordset(items) x(product_id uuid) group by product_id having count(*)>1)
    then raise exception 'Unificá las cantidades del mismo producto.'; end if;
 select case when method='transfer' then default_transfer_account_id else default_cash_account_id end into acct from public.business_settings where id;
 if not exists(select from public.financial_accounts where id=acct and is_active
   and account_type=case when method='transfer' then 'bank' else 'cash' end) then raise exception 'Falta configurar la cuenta de cobro.'; end if;
 if commit_sale then
 perform pg_advisory_xact_lock(hashtextextended(commercial_private.pickup_phone(tel),1));
 select id into cid from public.customers where commercial_private.pickup_phone(normalized_phone)=commercial_private.pickup_phone(tel)
   order by created_at desc limit 1;
 if not found then
   insert into public.customers(full_name,phone,normalized_phone,city) values(buyer,tel,commercial_private.pickup_phone(tel),v_city) returning id into cid;
 end if;
 insert into public.sales(sale_type,reseller_id,created_by,customer_id,customer_name_snapshot,customer_phone_snapshot,
   product_name_snapshot,status,operation_date,fulfillment_type,delivery_charged,delivery_city,delivery_neighborhood,delivery_reference,
   delivery_map_url,delivery_schedule,customer_document,shipping_carrier_name,payment_method,payment_timing,financial_account_id,cash_tendered_amount)
 values('reseller',uid,uid,cid,buyer,tel,'Pedido de reventa','confirmed',day,case when typ='express' then 'delivery' else typ end,
   fee,v_city,left(p_data->>'district',100),left(p_data->>'reference',350),case when typ in ('delivery','express') then loc end,
   to_char(starts at time zone 'America/Asuncion','HH24:MI')||' a '||to_char(ends at time zone 'America/Asuncion','HH24:MI'),
   left(p_data->>'document',30),left(p_data->>'carrier',100),case when method='transfer' then 'transfer' else 'cash' end,'on_delivery',acct,tender)
 returning * into s;
 end if;
 for line in select p.id,p.name,p.model,p.wholesale_price,p.cost_price,p.available_stock_quantity,d.sku,d.track_inventory,
     i.quantity as qty,i.price,i.ord from rows from(jsonb_to_recordset(items) as (product_id uuid,quantity int,price bigint,base numeric))
     with ordinality as i(product_id,quantity,price,base,ord)
   join public.products p on p.id=i.product_id join public.product_admin_details d on d.product_id=p.id
   where p.internal_status='active' and d.publish_to_resellers and p.wholesale_price=i.base and p.wholesale_price>0
   order by p.id for update of p,d
 loop
   if line.qty is null or line.qty not between 1 and 999 or line.price is null or line.price<line.wholesale_price or line.price>999999999
      or (line.track_inventory and coalesce(line.available_stock_quantity,0)<line.qty) then raise exception 'Revisá disponibilidad y precio de %.',line.name; end if;
   if (p_data->>'personal')::boolean then line.price:=line.wholesale_price; end if;
   cnt:=cnt+1; total:=total+line.qty*line.price; gain:=line.price-line.wholesale_price;
   if not commit_sale then continue; end if;
   insert into public.sale_items(sale_id,product_id,product_name_snapshot,product_model_snapshot,product_sku_snapshot,quantity,
     unit_sale_price,unit_cost_snapshot,unit_commission_snapshot,line_subtotal,line_cost_total,line_commission_total,sort_order,source_type)
   values(s.id,line.id,line.name,line.model,line.sku,line.qty,line.price,coalesce(line.cost_price,0),gain,line.qty*line.price,
     coalesce(line.cost_price,0)*line.qty,gain*line.qty,line.ord,'manual') returning id into item;
   if line.track_inventory then
     insert into public.sale_stock_reservations(sale_id,sale_item_id,product_id,location_id,quantity,status)
     values(s.id,item,line.id,public.admin_default_inventory_location(),line.qty,'active');
     perform public.recalculate_product_reserved_stock(line.id);
   end if;
 end loop;
 total:=total+fee;
 if cnt<>jsonb_array_length(items) or total>999999999999 then raise exception 'Cambió el precio o la disponibilidad. Revisá el pedido.'; end if;
 bank:=case method when 'transfer' then total when 'split' then bank else 0 end;
 if (method='split' and bank not between 1 and total-1) or (tender is not null and (tender<total-bank or bank=total or tender>999999999999))
   then raise exception 'Revisá la transferencia y el vuelto.'; end if;
 if not commit_sale then return jsonb_build_object('total',total); end if;
 perform public.recalculate_sale_from_items(s.id);
 perform commercial_private.attach_dispatch(s.id,p_data);
 insert into commercial_private.delivery_requests values(p_request,uid,s.id,p_data);
 if typ<>'pickup' then
   insert into commercial_private.delivery_jobs(sale_id,service,departure,finish,transfer,recipient,request_note,accepted)
   values(s.id,typ,starts,ends,bank,left(p_data->>'recipient',100),left(p_data->>'note',300),typ<>'express');
   insert into commercial_private.delivery_log(sale_id,actor,kind) values(s.id,uid,'requested');
 end if;
 return jsonb_build_object('id',s.id,'number',s.sale_number);
end $function$
;
revoke all on function commercial_private.materialize_order(uuid,jsonb,uuid,boolean) from public,anon,authenticated;

create or replace function commercial_private.delivery_order(p_request uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); q commercial_private.sale_proposals; line_items jsonb; normalized jsonb;
begin
 if p_request is null or not exists(select from public.profiles where id=uid and role='reseller' and is_active) then raise exception 'Ingresá como revendedor activo.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,15));
 select * into q from commercial_private.sale_proposals where id=p_request for update;
 if found and (q.seller<>uid or q.state<>'revise' or q.updated is distinct from (p_data->>'revision')::timestamptz) then
   if q.seller<>uid or q.payload->'input' is distinct from p_data then raise exception 'La solicitud cambió. Revisá Mis ventas.'; end if;
   return jsonb_build_object('id',q.id,'ref',q.ref,'seller',(select full_name from public.profiles where id=uid),'state',q.state,'payload',q.payload-'input');
 end if;
 if exists(select from commercial_private.delivery_requests where id=p_request) then raise exception 'Pedido ya procesado.'; end if;
 if nullif(p_data->>'shopRef','') is not null then
   perform from storefront.requests where owner_id=uid and ref=p_data->>'shopRef' and not declined and sale_id is null for update;
   if not found then raise exception 'Revisá la consulta de tu tienda.'; end if;
 end if;
 if q.id is not null and (q.payload->>'shopRef') is distinct from (p_data->>'shopRef') then raise exception 'La referencia de tienda cambió.'; end if;
 perform commercial_private.materialize_order(p_request,p_data,uid,false);
 select jsonb_agg(jsonb_build_object('product_id',p.id,'name',p.name,'quantity',(i->>'quantity')::int,'price',(i->>'price')::bigint,'base',p.wholesale_price) order by ord)
 into line_items from jsonb_array_elements(p_data->'items') with ordinality as a(i,ord) join public.products p on p.id=(i->>'product_id')::uuid;
 normalized:=p_data||jsonb_build_object('items',line_items,'input',p_data);
 if q.id is null then
   insert into commercial_private.sale_proposals(id,seller,payload) values(p_request,uid,normalized) returning * into q;
 else
   update commercial_private.sale_proposals set payload=normalized,state='pending',updated=clock_timestamp(),reason=null,
    events=events||jsonb_build_object('actor',uid,'action','resubmit','at',now()) where id=p_request returning * into q;
 end if;
 return jsonb_build_object('id',q.id,'ref',q.ref,'seller',(select full_name from public.profiles where id=uid),'state',q.state,'payload',q.payload-'input');
end $$;

create function commercial_private.decide_proposal(a text,d jsonb) returns jsonb language plpgsql set search_path='' as $$
declare q commercial_private.sale_proposals; result jsonb; reason_text text:=nullif(trim(left(d->>'note',400)),'');
begin
 if not coalesce(public.is_admin(),false) or a not in ('approve','reject','revise') then raise exception 'Sin permiso.'; end if;
 perform pg_advisory_xact_lock(hashtextextended((d->>'id')::uuid::text,15));
 select * into q from commercial_private.sale_proposals where id=(d->>'id')::uuid for update;
 if not found then raise exception 'Solicitud inexistente.'; end if;
 if q.state='approved' and a='approve' then return jsonb_build_object('id',q.sale_id); end if;
 if q.state<>'pending' or q.updated is distinct from (d->>'updated')::timestamptz then raise exception 'La solicitud cambió. Actualizá.'; end if;
 if a='approve' then
    result:=commercial_private.materialize_order(q.id,q.payload->'input',q.seller,true);
    if nullif(q.payload->>'shopRef','') is not null then
      update storefront.requests set sale_id=(result->>'id')::uuid where owner_id=q.seller and ref=q.payload->>'shopRef' and sale_id is null and not declined;
      if not found then raise exception 'La consulta de la tienda ya cambió.'; end if;
    end if;
 elsif reason_text is null then raise exception 'Escribí un motivo.'; end if;
 update commercial_private.sale_proposals set state=case a when 'approve' then 'approved' when 'reject' then 'rejected' else 'revise' end,
 reason=reason_text,reviewed_by=auth.uid(),updated=clock_timestamp(),sale_id=(result->>'id')::uuid,
 events=events||jsonb_build_object('actor',auth.uid(),'action',a,'at',now(),'reason',reason_text) where id=q.id;
 return coalesce(result,'{}');
end $$;

-- Hard boundary between courier payables and cash in transit.
create function commercial_private.capture_earning() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status='delivered_paid' and old.status is distinct from new.status then
   insert into commercial_private.courier_earnings(sale_id,route,driver,zone,earned,amount)
    select new.id,r.id,r.driver,coalesce(c.zone,z.zone),new.delivered_at,
      (select cr.amount from commercial_private.courier_rates cr where cr.zone=coalesce(c.zone,z.zone)
        and (cr.driver=r.driver or cr.driver is null) order by cr.driver nulls last limit 1)
    from commercial_private.delivery_jobs j join commercial_private.delivery_routes r on j.route_id=r.id
    left join commercial_private.dispatch_details c on c.sale_id=j.sale_id
    left join commercial_private.delivery_zones z on commercial_private.city_key(z.city)=commercial_private.city_key(new.delivery_city)
    where j.sale_id=new.id on conflict(sale_id) do nothing;
 end if;
 return new;
end $$;
create trigger delivered_courier_pay after update of status on public.sales for each row execute function commercial_private.capture_earning();

create function commercial_private.dispatch_extra(a text,d jsonb) returns jsonb language plpgsql set search_path='' as $$
declare who text; uid uuid:=auth.uid(); r commercial_private.delivery_routes; e commercial_private.courier_earnings;
 sid uuid:=(d->>'id')::uuid; z text:=nullif(trim(d->>'zone'),''); dr uuid:=nullif(d->>'driver','')::uuid; note text:=nullif(left(trim(d->>'note'),300),'');
 amount bigint:=(d->>'amount')::bigint; receipt uuid; idx int; expected bigint;
begin
 select role into who from public.profiles where id=uid and is_active;
 if who='driver' and a='check_ref' then
   idx:=(d->>'index')::integer;
   if idx is null or not exists(select 1 from commercial_private.delivery_jobs j join commercial_private.delivery_routes t on t.id=j.route_id
      join public.sales s on s.id=j.sale_id where j.sale_id=sid and t.driver=uid and t.closed is null and j.updated_at=(d->>'updated')::timestamptz
      and idx between 0 and cardinality(string_to_array(coalesce(s.delivery_reference,s.delivery_address),chr(10)))-1)
      then raise exception 'Actualizá la parada.'; end if;
   insert into commercial_private.dispatch_details(sale_id,invoice,checklist) values(sid,false,jsonb_build_object(idx::text,(d->>'done')::boolean))
   on conflict(sale_id) do update set checklist=dispatch_details.checklist||excluded.checklist;
 elsif who='driver' and a='submit_cash' then
   select * into r from commercial_private.delivery_routes where id=(d->>'route')::uuid and driver=uid for update;
   if not found or r.started is null or r.closed is not null or amount is null or amount<0 or r.updated_at is distinct from (d->>'updated')::timestamptz or
    exists(select from commercial_private.delivery_jobs j join public.sales s on s.id=j.sale_id where j.route_id=r.id and s.status<>'delivered_paid' and j.failed is null)
   then raise exception 'Revisá los pedidos y la rendición.'; end if;
   select coalesce(sum(s.total_collected-j.transfer),0)+r.funds-r.budget into expected from commercial_private.delivery_jobs j
     join public.sales s on s.id=j.sale_id where j.route_id=r.id and s.status='delivered_paid';
   if amount<>expected and note is null then raise exception 'Indicá el motivo de la diferencia antes de presentar.'; end if;
   update commercial_private.delivery_routes set declared=amount,difference_note=note,submitted=now(),updated_at=now() where id=r.id;
 elsif who is distinct from 'admin' then raise exception 'Sin permiso.';
 elsif a in ('approve','reject','revise') then return commercial_private.decide_proposal(a,d);
 elsif a='rate' then
    if z is null or not exists(select from commercial_private.delivery_zones where zone=z) or
     (dr is not null and not exists(select from public.profiles where id=dr and role='driver' and is_active))
     then raise exception 'Revisá la zona y el repartidor.'; end if;
    insert into commercial_private.courier_rates(zone,driver,amount,actor) values(z,dr,amount,uid)
     on conflict(zone,driver) do update set amount=excluded.amount,updated=now(),actor=uid;
 elsif a in ('fix_pay','pay_driver') then
    select * into e from commercial_private.courier_earnings where sale_id=sid for update;
    if not found or e.paid is not null or e.amount is distinct from (d->>'previous')::bigint then raise exception 'Revisá el importe o pago existente.'; end if;
    if a='fix_pay' then
      if note is null or amount is null then raise exception 'Indicá importe y motivo.'; end if;
      update commercial_private.courier_earnings set amount=amount_to_set.value, note=amount_to_set.reason
        from (select (d->>'amount')::bigint as value,left(trim(d->>'note'),300) as reason) amount_to_set where sale_id=sid;
    else
      if e.amount is null or e.amount<=0 or (d->>'account')::uuid is null or (d->>'category')::uuid is null then raise exception 'Revisá el pago.'; end if;
      receipt:=public.admin_create_expense((d->>'category')::uuid,(d->>'account')::uuid,'Pago al repartidor · '||(select full_name from public.profiles where id=e.driver)||' · Pedido '||(select sale_number from public.sales where id=sid),e.amount,(now() at time zone 'America/Asuncion')::date);
      update commercial_private.courier_earnings set paid=now(),expense=receipt,paid_by=uid where sale_id=sid;
    end if;
 elsif a='ready_pickup' then
   update commercial_private.dispatch_details c set ready=now(),ready_by=uid where c.sale_id=sid and c.ready is null and
    exists(select from public.sales s where s.id=sid and s.fulfillment_type='pickup' and s.status='confirmed');
   if not found then raise exception 'Revisá el retiro.'; end if;
 else raise exception 'Acción desconocida.'; end if;
 insert into commercial_private.delivery_log(actor,route_id,sale_id,kind,note) values(uid,r.id,sid,a,case when a='fix_pay' then concat(e.amount,' → ',amount,' · ',note) when a='submit_cash' then concat_ws(' · ','Contado '||amount,'Esperado '||expected,note) else note end);
 return jsonb_build_object('ok',true);
end $$;

create function commercial_private.dispatch_options() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare today date:=(now() at time zone 'America/Asuncion')::date;
begin
 if not exists(select from public.profiles where id=auth.uid() and is_active and role in ('admin','cashier','web_sales','reseller')) then raise exception 'Sin acceso.'; end if;
 return jsonb_build_object('now',now(),'zones',coalesce((select jsonb_agg(to_jsonb(z)||jsonb_build_object('days',
   case when am_limit is not null or pm_limit is not null then (select jsonb_object_agg((today+n)::text,jsonb_build_object(
     'am',commercial_private.slot_left(z.city,today+n,'am'),'pm',commercial_private.slot_left(z.city,today+n,'pm'))) from generate_series(0,30) n) end)
   order by z.city) from commercial_private.delivery_zones z where z.active),'[]'));
end $$;
create function public.dispatch_options() returns jsonb language sql stable security invoker set search_path='' return commercial_private.dispatch_options();
revoke all on function commercial_private.dispatch_options(),public.dispatch_options() from public,anon;
grant execute on function commercial_private.dispatch_options(),public.dispatch_options() to authenticated;

CREATE OR REPLACE FUNCTION commercial_private.delivery_board(p_day date DEFAULT NULL::date, p_end date DEFAULT NULL::date, p_sale uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid:=auth.uid(); who text; result jsonb; day date:=coalesce(p_day,(now() at time zone 'America/Asuncion')::date);
begin
 select role into who from public.profiles where id=uid and is_active;
 if coalesce(who,'') not in ('admin','driver','reseller') then raise exception 'Sin acceso a Logística.'; end if;
 if coalesce(p_end,day) not between day and day+92 then raise exception 'Usá un período de hasta 93 días.'; end if;
 select jsonb_build_object('now',now(),'day',day,
   'zones',case when who<>'driver' then (select jsonb_agg(z order by z.zone,z.city) from commercial_private.delivery_zones z where z.active or who='admin') end,
   'drivers',case when who='admin' then (select jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'phone',p.phone,'active',p.is_active) order by full_name) from public.profiles p where role='driver') end,
   'banks',case when who='admin' then (select jsonb_agg(jsonb_build_object('id',a.id,'name',a.name)) from public.financial_accounts a where a.is_active and a.account_type='bank') end,
   'categories',case when who='admin' then (select jsonb_agg(jsonb_build_object('id',e.id,'name',e.name)) from public.expense_categories e where e.is_active) end,
   'proposals',case when who in ('admin','reseller') and p_sale is null and p_end is null then
    (select jsonb_agg(jsonb_build_object('id',q.id,'ref',q.ref,'state',q.state,'created',q.created,'updated',q.updated,'reason',q.reason,'sale',q.sale_id,
      'number',s.sale_number,'payload',q.payload-'input','seller',p.full_name,'sellerPhone',case when who='admin' then p.phone end)
      order by q.updated desc) from commercial_private.sale_proposals q join public.profiles p on p.id=q.seller left join public.sales s on s.id=q.sale_id
      where (who='admin' or q.seller=uid) and (q.state in ('pending','revise') or q.updated>now()-interval '30 days')) end,
   'ownPickups',case when who='reseller' then
      (select jsonb_agg(jsonb_build_object('id',s.id,'margin',(select sum(((x->>'price')::bigint-(x->>'base')::bigint)*(x->>'quantity')::int) from jsonb_array_elements(q.payload->'items') x)))
       from commercial_private.dispatch_details ctx join public.sales s on s.id=ctx.sale_id left join commercial_private.sale_proposals q on q.sale_id=s.id
       where ctx.personal and s.reseller_id=uid and (p_sale is null or s.id=p_sale)) end,
   'pickupQueue',case when who='admin' and p_sale is null and p_end is null then
     (select jsonb_agg(jsonb_build_object('id',s.id,'number',s.sale_number,'day',s.operation_date,'name',s.customer_name_snapshot,'personal',c.personal,'ready',c.ready,
      'lines',(select jsonb_agg(i.quantity||' × '||i.product_name_snapshot) from public.sale_items i where i.sale_id=s.id)) order by s.operation_date)
      from commercial_private.dispatch_details c join public.sales s on c.sale_id=s.id where s.fulfillment_type='pickup' and s.status='confirmed') end,
   'accounts',case when who='admin' then (select jsonb_agg(jsonb_build_object('id',id,'name',name)) from public.financial_accounts where is_active and account_type in ('cash','bank')) end,
   'rates',case when who='admin' then (select jsonb_agg(jsonb_build_object('driver',driver,'zone',zone,'amount',amount)) from commercial_private.courier_rates) end,
   'earnings',case when who in ('admin','driver') then (select jsonb_agg(jsonb_build_object('id',e.sale_id,'number',s.sale_number,'route',e.route,'driver',e.driver,
     'earned',e.earned,'zone',e.zone,'amount',e.amount,'paid',e.paid,'fee',s.delivery_charged,'note',e.note) order by e.earned desc)
     from commercial_private.courier_earnings e join public.sales s on s.id=e.sale_id
     where (who='admin' or e.driver=uid) and (e.earned at time zone 'America/Asuncion')::date between day and coalesce(p_end,day)) end,
   'routes',(select jsonb_agg((to_jsonb(r)-'funds_account'-'assigned_by'-'settled_by')||jsonb_build_object('name',p.full_name,'updated',r.updated_at,'funded',r.funds_account is not null,
     'returns',(select jsonb_agg(jsonb_build_object('number',sr.sale_number,'at',h.at)) from commercial_private.delivery_log h join public.sales sr on sr.id=h.sale_id where h.route_id=r.id and h.kind='received'),
     'settler',(select full_name from public.profiles where id=r.settled_by),'phone',p.phone,
     'notified',(select max(at) from commercial_private.delivery_log where route_id=r.id and kind='notified')) order by r.departure,r.code)
     from commercial_private.delivery_routes r join public.profiles p on p.id=r.driver
     where (who='admin' or (who='driver' and r.driver=uid)) and
       ((r.departure at time zone 'America/Asuncion')::date between day and coalesce(p_end,day) or (p_end is null and r.closed is null) or (p_end is not null and (r.closed at time zone 'America/Asuncion')::date between day and p_end)
       or exists(select from commercial_private.courier_earnings e where e.route=r.id and (e.earned at time zone 'America/Asuncion')::date between day and coalesce(p_end,day)))),
   'jobs',(select jsonb_agg(
     jsonb_build_object('id',s.id,'number',s.sale_number,'state',s.status,'day',s.operation_date,'updated',coalesce(j.updated_at,s.updated_at),
       'type',coalesce(j.service,s.fulfillment_type,'delivery'),'managed',j.sale_id is not null,
       'name',coalesce(nullif(s.customer_name_snapshot,''),c.full_name),'phone',case when r.closed is null or who<>'driver' then coalesce(nullif(s.customer_phone_snapshot,''),c.phone) end,
       'city',s.delivery_city,'district',s.delivery_neighborhood,'reference',case when r.closed is null or who<>'driver' then coalesce(s.delivery_reference,s.delivery_address) end,
       'map',case when (r.closed is null or who<>'driver') and commercial_private.delivery_map(s.delivery_map_url) then s.delivery_map_url end,
       'fee',s.delivery_charged,'total',s.total_collected,'tender',s.cash_tendered_amount,'transfer',coalesce(j.transfer,case when s.payment_method='transfer' then s.total_collected else 0 end),
       'credited',j.credited is not null,'income',s.financial_income_movement_id is not null,'created',s.created_at,'delivered',s.delivered_at,'dispatched',s.dispatched_at,
       'recipient',case when who<>'driver' or r.closed is null then nullif(j.recipient,'') end,'packaged',j.packed,'loaded',j.loaded,'sent',j.sent,'confirmed',j.confirmed,'via',j.via,'hold',j.hold,
       'departure',j.departure,'finish',j.finish,'accepted',j.accepted,'route',case when who<>'reseller' then j.route_id end,
       'eta',j.eta,'position',case when j.route_id is not null then (select count(*) from commercial_private.delivery_jobs b where b.route_id=j.route_id and b.position<=j.position) end,'failed',j.failed,'returned',j.returned,'issue',j.issue,
       'carrier',s.shipping_carrier_name,'guide',j.guide,'guide_url',j.guide_url,'quote',j.quote,'note',case when r.closed is null or who<>'driver' then j.request_note end)
     ||jsonb_build_object('operator',(select full_name from public.profiles where id=j.confirmed_by),
       'recipientPhone',case when who<>'driver' or r.closed is null then ctx.contact end,
       'referenceChecks',case when who='admin' or (who='driver' and r.closed is null) then ctx.checklist end,
       'invoice',case when who='admin' then ctx.invoice end,'payer',case when who='admin' then ctx.payer end,
       'driverName',case when who<>'reseller' then (select full_name from public.profiles where id=r.driver) end)
     ||case when who='driver' then '{}'::jsonb else jsonb_build_object('gain',s.reseller_commission,'seller',p.full_name,'document',s.customer_document) end
     ||jsonb_build_object('items',(select jsonb_agg(jsonb_build_object('id',i.id,'name',i.product_name_snapshot,'qty',i.quantity,
       'sku',i.product_sku_snapshot,'code',case when who='admin' then pr.barcode end,'img',pr.main_image_url,'price',i.unit_sale_price) order by i.sort_order)
       from public.sale_items i left join public.products pr on pr.id=i.product_id where i.sale_id=s.id),
       'history',(select jsonb_agg(jsonb_build_object('kind',h.kind,'at',h.at,'name',case when who<>'reseller' then a.full_name end,
         'note',case when who='admin' or (who='driver' and r.closed is null) then h.note end) order by h.id)
         from commercial_private.delivery_log h left join public.profiles a on a.id=h.actor where h.sale_id=s.id
         and (who='admin' or (who='driver' and h.route_id=r.id) or (who='reseller' and h.kind in
          ('requested','sent','confirm','pack','depart','delivered','issue','received','schedule','quote','accept','guide','hold','cancel')))))
     order by j.departure,j.position,s.sale_number)
     from public.sales s left join commercial_private.delivery_jobs j on j.sale_id=s.id
     left join commercial_private.delivery_routes r on r.id=j.route_id left join public.customers c on c.id=s.customer_id
     left join public.profiles p on p.id=s.reseller_id left join commercial_private.dispatch_details ctx on ctx.sale_id=s.id
     where (p_sale is null or s.id=p_sale) and
       ((who='admin' and (j.sale_id is not null or (coalesce(s.fulfillment_type,'delivery')<>'pickup' and s.status in ('confirmed','preparing','pending_contact'))))
        or (who='driver' and r.driver=uid) or (who='reseller' and s.reseller_id=uid and j.sale_id is not null))
       and (p_sale is not null or s.operation_date between day and coalesce(p_end,day) or
          (r.departure at time zone 'America/Asuncion')::date between day and coalesce(p_end,day) or
          (p_end is null and (s.status not in ('delivered_paid','cancelled','returned') or (r.id is not null and r.closed is null)))
          or (p_end is not null and exists(select from commercial_private.delivery_log l where l.sale_id=s.id and l.kind='issue' and (l.at at time zone 'America/Asuncion')::date between day and p_end))
          or (p_end is not null and (r.closed at time zone 'America/Asuncion')::date between day and p_end)
          or (p_end is not null and (s.delivered_at at time zone 'America/Asuncion')::date between day and p_end)))
 ) into result;
 return result;
end $function$
;
CREATE OR REPLACE FUNCTION commercial_private.delivery_action(p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 who text; uid uuid:=auth.uid(); s public.sales; j commercial_private.delivery_jobs; r commercial_private.delivery_routes;
 d jsonb:=p_data; action text:=p_action; route uuid; mode text; addr text; fee bigint; bank bigint; acct uuid; mv uuid;
 t timestamptz; f timestamptz; seq int; info text:=nullif(left(trim(d->>'note'),400),''); cash bigint; saved boolean;
begin
 select role into who from public.profiles where id=uid and is_active;
 if coalesce(who,'') not in ('admin','driver','reseller') or action is null or jsonb_typeof(d) is distinct from 'object' or length(d::text)>40000
  then raise exception 'Acceso no autorizado.'; end if;
 if who='driver' and action not in ('start','load','sent','confirm','hold','call','arrive','issue','delivered','ask_bank','check_ref','submit_cash') then raise exception 'Solo podés operar tus entregas.'; end if;
 if who='reseller' and action not in ('accept','request_change') then raise exception 'Acceso limitado al pedido propio.'; end if;

 -- A single dispatch desk. Serialize manifests and re-check the row versions after waiting.
 perform pg_advisory_xact_lock(hashtextextended('camaraza-logistica',31));
 if action in ('approve','revise','reject','check_ref','submit_cash','rate','fix_pay','pay_driver','ready_pickup') then
   return commercial_private.dispatch_extra(action,d);
 elsif action='zone' then
   if coalesce(length(trim(d->>'city')),0) not between 2 and 80 then raise exception 'Ingresá una ciudad válida.'; end if;
   if coalesce(length(trim(d->>'zone')),0) not between 1 and 60 then raise exception 'Ingresá una zona, por ejemplo A.'; end if;
   if (d->>'price')::bigint is null or (d->>'price')::bigint not between 0 and 99999999 then raise exception 'Revisá la tarifa en guaraníes.'; end if;
   addr:=lower(regexp_replace(trim(d->>'city'),'[[:space:]]+',' ','g'));
   if addr='capiata' then addr:='capiatá'; end if;
   select city into mode from commercial_private.delivery_zones where commercial_private.city_key(city)=commercial_private.city_key(addr);
   insert into commercial_private.delivery_zones(city,zone,price,active,am_limit,pm_limit)
   values(coalesce(mode,addr),trim(d->>'zone'),(d->>'price')::bigint,(d->>'active')::boolean,nullif(d->>'am_limit','')::int,nullif(d->>'pm_limit','')::int)
   on conflict(city) do update set zone=excluded.zone,price=excluded.price,active=excluded.active,updated_at=now(),
     am_limit=case when d?'am_limit' then excluded.am_limit else delivery_zones.am_limit end,pm_limit=case when d?'pm_limit' then excluded.pm_limit else delivery_zones.pm_limit end;
 elsif action in ('route','driver','sort','fund','notified','start','expense','settle') then
   route:=commercial_private.delivery_route_action(action,d,who);
 else
   select * into s from public.sales where id=(d->>'id')::uuid for update;
   if not found or s.status not in ('pending_contact','confirmed','preparing','out_for_delivery') or s.fulfillment_type='pickup'
     or s.financial_income_movement_id is not null or s.amount_received<>0 then raise exception 'El pedido no está disponible en Logística.'; end if;
   select * into j from commercial_private.delivery_jobs where sale_id=s.id for update;
   saved:=found; route:=j.route_id;
   select * into r from commercial_private.delivery_routes where id=route for update;
   if (who='driver' and (r.driver is distinct from uid or r.closed is not null)) or
      (who='reseller' and s.reseller_id is distinct from uid) or (not saved and action not in ('schedule','cancel'))
      then raise exception 'Pedido no asignado.'; end if;
   if coalesce(j.updated_at,s.updated_at) is distinct from (d->>'updated')::timestamptz then raise exception 'El pedido cambió. Actualizá antes de continuar.'; end if;
   if s.status='out_for_delivery' and action not in ('issue','received','delivered','arrive','call','credit','ask_bank','refund')
     then raise exception 'El paquete ya salió. Registrá la incidencia.'; end if;
   if j.failed is not null and j.returned is null and action<>'received' then raise exception 'Verificá la devolución del paquete.'; end if;
   perform set_config('camaraza.delivery_edit',s.id::text,true);

   if action in ('schedule','quote') then
     mode:=coalesce(d->>'service',j.service,'delivery');
     if mode not in ('delivery','express','shipping') or (action='quote' and mode<>'express') or j.loaded is not null then raise exception 'Revisá la modalidad y la carga.'; end if;
     addr:=nullif(trim(d->>'map'),'');
     fee:=(d->>'fee')::bigint; bank:=(d->>'transfer')::bigint; cash:=nullif(d->>'tender','')::bigint;
     t:=(d->>'departure')::timestamptz; f:=(d->>'finish')::timestamptz;
     if t is null or f is null or not isfinite(t) or not isfinite(f) or f<=t or f>t+interval '12 hours' or
       (mode<>'shipping' and (t<now()+interval '1 hour' or not commercial_private.delivery_map(addr))) then
       raise exception 'Revisá el enlace y el turno. Se necesita una hora para avisar antes de salir.'; end if;
     if fee is null or fee not between 0 and 99999999 or bank is null or bank not between 0 and s.product_sale_price+fee or
        (cash is not null and (cash<s.product_sale_price+fee-bank or cash>999999999999)) or
        (j.credited is not null and (bank<>j.transfer or s.delivery_charged<>fee)) or
        (mode='shipping' and bank<>s.product_sale_price+fee) then raise exception 'Revisá el envío, la transferencia y el vuelto.'; end if;
     if coalesce(length(trim(d->>'city')),0)<2 or (mode<>'shipping' and coalesce(length(trim(d->>'reference')),0)<3)
        or coalesce(length(regexp_replace(d->>'phone','[^0-9]','','g')),0) not between 8 and 15 then raise exception 'Revisá ciudad, WhatsApp y referencia.'; end if;
     if mode<>'shipping' and commercial_private.slot_left(d->>'city',(t at time zone 'America/Asuncion')::date,case when (t at time zone 'America/Asuncion')::time<time '14:00' then 'am' else 'pm' end,s.id)=0 then raise exception 'Sin cupo en ese turno.'; end if;
     update public.sales set fulfillment_type=case mode when 'shipping' then mode else 'delivery' end,
       customer_phone_snapshot=left(d->>'phone',25),delivery_map_url=addr,delivery_city=left(trim(d->>'city'),80),
       delivery_reference=left(d->>'reference',350),delivery_neighborhood=left(d->>'district',100),
       operation_date=(t at time zone 'America/Asuncion')::date, delivery_charged=fee,
       payment_method=case when bank=s.product_sale_price+fee then 'transfer' else 'cash' end,
       cash_tendered_amount=case when bank<s.product_sale_price+fee then cash end,
       delivery_schedule=to_char(t at time zone 'America/Asuncion','HH24:MI')||' a '||to_char(f at time zone 'America/Asuncion','HH24:MI'),
       status='confirmed',customer_contacted_at=null where id=s.id;
     if s.status='pending_contact' then perform public.admin_reserve_sale_stock(s.id); end if;
     insert into commercial_private.delivery_jobs(sale_id,departure,finish,service,transfer,accepted,quote)
      values(s.id,t,f,mode,bank,mode<>'express',case when mode='express' then coalesce(info,'Propuesta de envío Express') end)
      on conflict(sale_id) do update set departure=t,finish=f,service=mode,transfer=bank,accepted=excluded.accepted,quote=excluded.quote,
       sent=null,confirmed=null,confirmed_by=null,via=null,hold=false,route_id=null,position=null,eta=null,issue=null,failed=null,
       returned=null,packed=null,loaded=null,guide=null,guide_url=null;
     update commercial_private.dispatch_details set checklist='{}',zone=(select zone from commercial_private.delivery_zones where commercial_private.city_key(city)=commercial_private.city_key(d->>'city')) where sale_id=s.id;
   elsif action='accept' then
     if commercial_private.slot_left(s.delivery_city,s.operation_date,case when (j.departure at time zone 'America/Asuncion')::time<time '14:00' then 'am' else 'pm' end,s.id)=0 then raise exception 'Ya no hay cupo para ese horario.'; end if;
     if j.hold or j.service<>'express' or j.quote is null or j.accepted or j.departure<now()+interval '1 hour' then raise exception 'La propuesta venció o ya fue aceptada.'; end if;
     update commercial_private.delivery_jobs set accepted=true where sale_id=s.id;
   elsif action='assign' then
     select * into r from commercial_private.delivery_routes where id=(d->>'route')::uuid for update;
     if not found or r.started is not null or r.closed is not null or j.service='shipping' or not j.accepted or j.hold or j.loaded is not null
       or j.departure is null or (j.departure at time zone 'America/Asuncion')::date<>(r.departure at time zone 'America/Asuncion')::date
       or j.departure>=r.finish or j.finish<=r.departure or r.departure<coalesce(j.sent,now())+interval '1 hour'
       or now()>=r.finish or not exists(select from public.profiles where id=r.driver and role='driver' and is_active) then raise exception 'Ruta incompatible. Revisá el turno, el aviso y el repartidor.'; end if;
     if (select count(*) from commercial_private.delivery_jobs where route_id=r.id and sale_id<>s.id)>=r.capacity then raise exception 'La ruta está completa.'; end if;
     select coalesce(max(position),0)+1 into seq from commercial_private.delivery_jobs where route_id=r.id and sale_id<>s.id;
     update commercial_private.delivery_jobs set route_id=r.id,position=seq,eta=null where sale_id=s.id;
     route:=r.id;
   elsif action='eta' then
     t:=(d->>'eta')::timestamptz;
     if r.id is null or t is null or t<greatest(r.departure,j.departure) or t>least(r.finish,j.finish) then raise exception 'La hora debe estar dentro del turno y de la ruta.'; end if;
     update commercial_private.delivery_jobs set eta=t where sale_id=s.id;
   elsif action='sent' then
     if j.hold or j.sent is not null or not j.accepted or (j.service<>'shipping' and coalesce(r.departure,j.departure)<now()+interval '1 hour')
       then raise exception 'No se puede registrar este aviso. Revisá el horario o reprogramá.'; end if;
     update commercial_private.delivery_jobs set sent=now() where sale_id=s.id;
     update public.sales set customer_contacted_at=now() where id=s.id;
   elsif action='confirm' then
     if j.confirmed is not null or j.sent is null or j.hold or coalesce(d->>'via','') not in ('WhatsApp','Llamada')
      or (j.service<>'shipping' and j.finish<=now()) then raise exception 'Primero registrá el aviso en un turno vigente.'; end if;
     info:=concat_ws(' · ',d->>'via',coalesce(nullif(j.recipient,''),s.customer_name_snapshot),'Puede recibir',s.operation_date::text,s.delivery_schedule);
     update commercial_private.delivery_jobs set confirmed=now(),via=info,confirmed_by=uid where sale_id=s.id;
   elsif action in ('hold','request_change') then
     if info is null or (who='reseller' and j.loaded is not null) then raise exception 'Indicá el cambio. Si ya se cargó el paquete, contactá al local.'; end if;
     update commercial_private.delivery_jobs set hold=true,issue=info,confirmed=null,packed=null,loaded=null,route_id=null,position=null,eta=null where sale_id=s.id;
   elsif action='pack' then
     if not j.accepted or j.hold or j.packed is not null or
       not exists(select from public.sale_items where sale_id=s.id) or
       exists(select from public.sale_items i where i.sale_id=s.id and (d->'checked'->>i.id::text)::int is distinct from i.quantity)
       then raise exception 'Verificá todas las unidades y la aprobación.'; end if;
     update commercial_private.delivery_jobs set packed=now() where sale_id=s.id;
     update public.sales set status='preparing' where id=s.id;
   elsif action='load' then
     if r.id is null or r.started is not null or j.packed is null or j.confirmed is null or j.hold or j.loaded is not null
       or regexp_replace(upper(coalesce(d->>'scan','')),'^(PED-)?0*','')<>s.sale_number::text
       then raise exception 'La etiqueta no coincide o falta preparar el paquete.'; end if;
     update commercial_private.delivery_jobs set loaded=now() where sale_id=s.id;
   elsif action='credit' then
     acct:=(d->>'bank')::uuid;
     if j.hold or not j.accepted or j.credited is not null or j.transfer<=0 or (d->>'amount')::bigint is distinct from j.transfer or
       not exists(select from public.financial_accounts where id=acct and account_type='bank' and is_active) then raise exception 'Revisá el banco y el importe recibido.'; end if;
     insert into public.financial_movements(account_id,movement_type,direction,amount,description,source_type,source_id,created_by)
       values(acct,'sale_income','income',j.transfer,'Transferencia de reparto PED-'||s.sale_number,
       case when j.transfer=s.total_collected then 'sale' else 'pos_split' end,s.id,uid) returning id into mv;
     update commercial_private.delivery_jobs set credited=mv where sale_id=s.id;
   elsif action='refund' then
     if s.status='out_for_delivery' or j.credited is null or (not j.hold and j.returned is null) or info is null then raise exception 'Verificá el regreso del paquete y el reintegro.'; end if;
     perform public.admin_reverse_financial_movement(j.credited,info);
     update commercial_private.delivery_jobs set credited=null where sale_id=s.id;
     perform public.admin_cancel_sale(s.id,'delivery',info);
   elsif action='guide' then
     if j.service<>'shipping' or j.packed is null or j.credited is null or j.transfer<>s.total_collected or j.hold
       or coalesce(length(trim(d->>'guide')),0)<2 or coalesce(length(trim(d->>'carrier')),0)<2
       or (nullif(d->>'url','') is not null and d->>'url' !~ '^https://[^[:space:]]+$') then raise exception 'Verificá pago, transportadora y guía.'; end if;
     update commercial_private.delivery_jobs set guide=left(d->>'guide',100),guide_url=nullif(left(d->>'url',1500),'') where sale_id=s.id;
     update public.sales set status='out_for_delivery',dispatched_at=now(),shipping_carrier_name=left(d->>'carrier',100) where id=s.id;
   elsif action='delivered' then
     if j.confirmed is null or j.hold or (j.service='shipping' and j.guide is null) or
       (j.service<>'shipping' and (r.started is null or j.loaded is null or j.departure>now()))
       or (d->>'received') is distinct from 'true' then raise exception 'Revisá la salida, el horario y la recepción.'; end if;
     perform commercial_private.delivery_complete(s,j,(d->>'tender')::bigint);
   elsif action='issue' then
     if s.status<>'out_for_delivery' or coalesce(d->>'reason','') not in ('Sin respuesta','Dirección incorrecta','Rechazado','Fuera de horario','Otro')
       then raise exception 'Indicá el motivo del intento fallido.'; end if;
     update commercial_private.delivery_jobs set failed=now(),issue=d->>'reason',attempt=info,hold=true where sale_id=s.id;
     info:=concat_ws(' · ',d->>'reason',info);
   elsif action='received' then
     if j.failed is null or j.returned is not null then raise exception 'No hay devolución pendiente.'; end if;
     update commercial_private.delivery_jobs set returned=now(),route_id=null,position=null,eta=null,confirmed=null,loaded=null,packed=null where sale_id=s.id;
     update public.sales set status='confirmed',dispatched_at=null where id=s.id;
     update commercial_private.delivery_routes set returned_count=returned_count+1 where id=route;
   elsif action='cancel' then
     if j.credited is not null or j.loaded is not null or info is null then raise exception 'Antes de cancelar, revisá el paquete, el motivo y el reintegro.'; end if;
     update commercial_private.delivery_jobs set route_id=null,position=null where sale_id=s.id;
     perform public.admin_cancel_sale(s.id,'delivery',info);
   elsif action not in ('call','arrive','ask_bank') then raise exception 'Acción inválida.';
   end if;
   update commercial_private.delivery_jobs set updated_at=now() where sale_id=s.id;
   update commercial_private.delivery_routes set updated_at=now() where id in (j.route_id,route);
 end if;
 insert into commercial_private.delivery_log(actor,sale_id,route_id,kind,note) values(uid,s.id,route,action,info);
 return jsonb_build_object('ok',true,'route',route);
end $function$
;

create function commercial_private.staff_dispatch(sid uuid, body jsonb) returns void
language plpgsql set search_path='' as $$
declare s public.sales; d jsonb:=body->'dispatch'; t timestamptz; f timestamptz; bank bigint; mode text;
begin
 select * into strict s from public.sales where id=sid for update;
 if s.status not in ('confirmed','pending_contact') or d is null then raise exception 'Completá los datos del pedido antes de enviarlo a preparación.'; end if;
 mode:=s.fulfillment_type;
 d:=d||jsonb_build_object('service',mode,'day',s.operation_date,'city',s.delivery_city,'fee',s.delivery_charged,
  'name',s.customer_name_snapshot,'phone',s.customer_phone_snapshot,'carrier',s.shipping_carrier_name,'document',s.customer_document,
  'method',case when (d->>'split')::bigint>0 then 'split' else s.payment_method end);
 perform commercial_private.check_dispatch(d,sid);
 if (d->>'personal')::boolean and (s.sale_type<>'reseller' or s.reseller_commission<>0 or exists(
   select 1 from public.sale_items i join public.products p on p.id=i.product_id where i.sale_id=s.id and
    (i.unit_sale_price is distinct from p.wholesale_price or i.line_commission_total<>0 or p.wholesale_price<=0))) then
    raise exception 'El retiro del revendedor se cobra al precio base vigente.'; end if;
 bank:=case when s.payment_method='transfer' then s.total_collected else coalesce((d->>'split')::bigint,0) end;
 if bank<0 or ((d->>'split')::bigint>0 and (mode<>'delivery' or bank>=s.total_collected or s.payment_method<>'cash'))
    or s.cash_tendered_amount<s.total_collected-bank then raise exception 'Revisá los importes de cobro.'; end if;
 if exists(select from commercial_private.dispatch_details where sale_id=sid and invoice) and d->>'invoice'='no' then
    if exists(select from billing.previews where sale_id=sid) then raise exception 'Revisá primero la factura vinculada.'; end if;
    delete from billing.buyers where sale_id=sid;
 end if;
 perform commercial_private.attach_dispatch(sid,d);
 if mode='pickup' then
   delete from commercial_private.delivery_jobs where sale_id=sid;
   return;
 end if;
 t:=(s.operation_date+case when mode='shipping' then time '13:00' when d->>'slot'='am' then time '09:30' else time '14:00' end) at time zone 'America/Asuncion';
 f:=(s.operation_date+case when mode='shipping' then time '18:00' when d->>'slot'='am' then time '13:00' else time '18:00' end) at time zone 'America/Asuncion';
 update public.sales set delivery_map_url=case when mode='delivery' then trim(d->>'map') end,delivery_neighborhood=left(d->>'district',100),
  delivery_reference=left(d->>'reference',350),delivery_schedule=to_char(t at time zone 'America/Asuncion','HH24:MI')||' a '||to_char(f at time zone 'America/Asuncion','HH24:MI'),
  customer_contacted_at=null where id=sid;
 insert into commercial_private.delivery_jobs(sale_id,service,departure,finish,transfer,accepted,recipient)
 values(sid,mode,t,f,bank,true,nullif(left(d->>'recipient',100),''))
 on conflict(sale_id) do update set service=excluded.service,departure=t,finish=f,transfer=bank,accepted=true,recipient=excluded.recipient,
 sent=null,confirmed=null,confirmed_by=null,via=null,updated_at=now();
 insert into commercial_private.delivery_log(actor,sale_id,kind) values(auth.uid(),sid,'schedule');
end $$;
CREATE OR REPLACE FUNCTION commercial_private.save_dispatch_admin(p_sale_id uuid, p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  wholesale_requested boolean := coalesce(p_payload->>'sale_type'='wholesale',false);
  line jsonb;
  agreed numeric;
  v_id uuid; v_account uuid; v_total numeric; v_cash numeric; v_existing public.sales%rowtype;
  v_method text := coalesce(p_payload->>'payment_method','cash');
  v_date date := coalesce(nullif(p_payload->>'operation_date','')::date,(now() at time zone 'America/Asuncion')::date);
begin
  if auth.uid() is null or not public.is_admin() then raise exception 'Solo administradores activos.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('camaraza-logistica',31));
  if v_method not in ('cash','transfer') then raise exception 'Selecciona efectivo o transferencia.'; end if;
  if p_sale_id is not null then
    select s.* into v_existing from public.sales s where s.id=p_sale_id for update;
    if not found then raise exception 'Pedido inexistente.'; end if;
    if v_existing.status is distinct from p_payload->>'expected_status' or v_existing.updated_at is distinct from nullif(p_payload->>'updated_at','')::timestamptz then
      raise exception 'El pedido cambio en otra ventana. Recarga antes de guardar.';
    end if;
  end if;
  if p_sale_id is not null and exists(select from commercial_private.delivery_jobs where sale_id=p_sale_id) then
    if v_existing.status not in ('confirmed','pending_contact') or exists(select from commercial_private.delivery_jobs where sale_id=p_sale_id and (packed is not null or credited is not null or route_id is not null or service='express' or loaded is not null or hold))
    then raise exception 'Gestioná la ruta, preparación o cobro desde Logística.'; end if;
    perform set_config('camaraza.delivery_edit',p_sale_id::text,true);
  end if;
  if p_sale_id is not null and exists(select from commercial_private.dispatch_details where sale_id=p_sale_id and personal) then raise exception 'El retiro por base ya fue acordado. Cancelá y volvé a solicitar el pedido antes de cambiarlo.'; end if;
  if v_existing.is_wholesale and not wholesale_requested and not (p_payload ? 'commercial_channel') then
    raise exception 'Actualizá el portal para modificar una venta mayorista.';
  end if;
  if wholesale_requested then
    if p_payload->>'fulfillment_type' is distinct from 'pickup' then raise exception 'El canal mayorista requiere retiro en el local.'; end if;
    for line in select value from jsonb_array_elements(p_payload->'items') loop
      select p.trade_price into agreed from public.products p where p.id=(line->>'product_id')::uuid and p.internal_status='active' for share;
      if agreed is null or agreed is distinct from (line->>'unit_sale_price')::numeric then
        if not (coalesce(v_existing.is_wholesale,false) and exists(select 1 from public.sale_items i where i.sale_id=v_existing.id
          and i.product_id=(line->>'product_id')::uuid and i.unit_sale_price=(line->>'unit_sale_price')::numeric)) then
          raise exception 'Verificá el precio mayorista vigente del producto.'; end if;
      end if;
    end loop;
    p_payload:=p_payload || jsonb_build_object('sale_type','direct','reseller_id',null,'delivery_charged',0);
  end if;
  v_account := nullif(p_payload->>'financial_account_id','')::uuid;
  if v_account is null then
    select case when v_method='cash' then b.default_cash_account_id else b.default_transfer_account_id end into v_account from public.business_settings b where b.id;
  end if;
  perform a.id from public.financial_accounts a where a.id=v_account and a.is_active
    and a.account_type=case when v_method='cash' then 'cash' else 'bank' end for share;
  if not found then raise exception 'Configura o selecciona una cuenta activa para este medio de pago.'; end if;
  if p_payload->>'status'='cancelled' then
    v_id := public.admin_save_cancelled_sale(p_payload=>p_payload,p_sale_id=>p_sale_id);
  else
    v_id := public.admin_save_sale(
      p_sale_id=>p_sale_id,p_sale_type=>p_payload->>'sale_type',
      p_customer_id=>nullif(p_payload->>'customer_id','')::uuid,p_reseller_id=>nullif(p_payload->>'reseller_id','')::uuid,
      p_items=>p_payload->'items',p_status=>coalesce(p_payload->>'status','confirmed'),
      p_delivery_charged=>coalesce((p_payload->>'delivery_charged')::numeric,0),p_delivery_city=>p_payload->>'delivery_city',
      p_delivery_reference=>p_payload->>'delivery_reference',p_delivery_schedule=>p_payload->>'delivery_schedule',
      p_fulfillment_type=>p_payload->>'fulfillment_type',p_payment_method=>v_method,p_payment_timing=>p_payload->>'payment_timing',
      p_admin_notes=>p_payload->>'admin_notes',p_reseller_visible_notes=>p_payload->>'reseller_visible_notes',
      p_customer_name=>p_payload->>'customer_name',p_customer_phone=>p_payload->>'customer_phone',
      p_customer_document=>p_payload->>'customer_document',p_shipping_carrier_name=>p_payload->>'shipping_carrier_name');
  end if;
  select s.total_collected into v_total from public.sales s where s.id=v_id for update;
  v_cash := case when v_method='cash' then nullif(p_payload->>'cash_tendered_amount','')::numeric else null end;
  if v_cash is not null and (v_cash < v_total - coalesce((p_payload#>>'{dispatch,split}')::bigint,0) or v_cash='NaN'::numeric) then raise exception 'El efectivo recibido debe cubrir el total a cobrar.'; end if;
  update public.sales s set is_wholesale=wholesale_requested,operation_date=v_date,financial_account_id=v_account,cash_tendered_amount=v_cash where s.id=v_id;
  if coalesce(p_payload->>'status','confirmed')<>'cancelled' and not wholesale_requested then perform commercial_private.staff_dispatch(v_id,p_payload); end if;
  return v_id;
end; $function$
;
revoke all on function commercial_private.save_dispatch_admin(uuid,jsonb) from public,anon;
grant execute on function commercial_private.save_dispatch_admin(uuid,jsonb) to authenticated;
create or replace function public.admin_save_sale_v2(p_sale_id uuid,p_payload jsonb) returns uuid language sql security invoker set search_path=''
 return commercial_private.save_dispatch_admin(p_sale_id,p_payload);
CREATE OR REPLACE FUNCTION commercial_private.web_save_order(p_request uuid, p_payload jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_team text:=commercial_private.resale_team();
  v_request commercial_private.web_pickups%rowtype; v_sale public.sales%rowtype;
  channel text:=p_payload->>'sale_type'; mode text:=p_payload->>'fulfillment_type';
  state text:=p_payload->>'status'; method text:=p_payload->>'payment_method';
  person text:=nullif(btrim(p_payload->>'customer_name'),'');
  phone_number text:=nullif(btrim(p_payload->>'customer_phone'),'');
  city_name text:=nullif(btrim(p_payload->>'delivery_city'),'');
  document_number text:=nullif(btrim(p_payload->>'customer_document'),'');
  carrier text:=nullif(btrim(p_payload->>'shipping_carrier_name'),'');
  fee numeric:=(p_payload->>'delivery_charged')::numeric;
  tender numeric:=(p_payload->>'cash_tendered_amount')::numeric;
  account uuid:=(p_payload->>'financial_account_id')::uuid;
  seller uuid:=nullif(p_payload->>'reseller_id','')::uuid;
  reference_id uuid:=(p_payload->>'web_request_id')::uuid;
  scheduled date:=(p_payload->>'operation_date')::date;
  items jsonb:=p_payload->'items'; customer uuid; line record; commission numeric;
  item_id uuid; location_id uuid; n integer:=0; total numeric:=0;
begin
  if v_team is null then raise exception 'Acceso no autorizado.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('camaraza-logistica',31));
  if p_request is null or jsonb_typeof(p_payload) is distinct from 'object' or length(p_payload::text)>60000
    then raise exception 'Pedido inválido.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));
  select * into v_request from commercial_private.web_pickups where request_id=p_request;
  if found then
    if v_request.actor<>auth.uid() or v_request.team<>v_team or v_request.body<>p_payload
      then raise exception 'La solicitud ya fue utilizada.'; end if;
    return (select s.sale_number from public.sales s where s.id=v_request.sale_id);
  end if;
  if coalesce(channel,'') not in ('direct','reseller','wholesale') or coalesce(mode,'') not in ('pickup','delivery','shipping')
    or scheduled is null or not isfinite(scheduled) or coalesce(state,'') not in ('confirmed','out_for_delivery','cancelled')
    or (mode='pickup' and state='out_for_delivery') or (channel='wholesale' and mode<>'pickup')
    then raise exception 'Revisá el tipo de cliente, la entrega, la fecha y el estado del pedido.'; end if;
  if state='cancelled' and coalesce(p_payload->>'cancellation_reason','') not in
      ('customer_changed_mind','no_response','delivery','price','not_available','order_error','out_of_stock','other')
    then raise exception 'Elegí un motivo de cancelación.'; end if;
  if reference_id is not null then
    if channel<>'direct' then raise exception 'La consulta web usa precio minorista.'; end if;
    perform pg_advisory_xact_lock(hashtextextended(reference_id::text,0));
    if exists(select from public.sales where web_request_id=reference_id)
      then raise exception 'Esta consulta de WhatsApp ya tiene un pedido.'; end if;
  end if;
  if person is null or length(person)>180 or phone_number is null or length(phone_number)>32
    or phone_number !~ '^[+0-9() .-]+$' or commercial_private.pickup_phone(phone_number) is null
    then raise exception 'Revisá el nombre y el celular del cliente.'; end if;
  if (mode<>'pickup' and city_name is null) or (mode='shipping' and (document_number is null or carrier is null))
    or fee is null or fee<>trunc(fee) or fee not between 0 and 999999999999 or (mode='pickup' and fee<>0)
    then raise exception 'Revisá los datos de entrega y el costo de envío.'; end if;
  if channel='reseller' then
    perform 1 from public.profiles where id=seller and role='reseller' and is_active for share;
    if not found then raise exception 'Elegí un revendedor activo.'; end if;
  elsif seller is not null then raise exception 'El pedido no corresponde a un revendedor.'; end if;
  perform 1 from public.financial_accounts a join public.profiles p on p.id=auth.uid()
    where a.id=account and a.is_active and ((method='transfer' and a.account_type='bank' and tender is null)
      or (method='cash' and a.account_type='cash' and (p.role<>'cashier' or a.id=p.cash_account_id))) for share of a;
  if not found then raise exception 'Elegí una cuenta activa para la forma de pago.'; end if;
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items) not between 1 and 100
    then raise exception 'Revisá los productos del pedido.'; end if;
  if exists(select from jsonb_to_recordset(items) i(product_id uuid) group by i.product_id having count(*)>1)
    then raise exception 'Hay productos repetidos.'; end if;

  -- Match by complete phone only. Do not expose customer records to the desk or
  -- change existing contact details when a different person receives the order.
  perform pg_advisory_xact_lock(hashtextextended(commercial_private.pickup_phone(phone_number),1));
  select c.id into customer from public.customers c
    where commercial_private.pickup_phone(c.normalized_phone)=commercial_private.pickup_phone(phone_number)
    order by c.created_at desc limit 1;
  if not found then
    insert into public.customers(full_name,phone,normalized_phone,city)
      values(person,phone_number,regexp_replace(phone_number,'[^0-9]','','g'),case when mode<>'pickup' then city_name end)
      returning id into customer;
  end if;

  insert into public.sales(sale_type,is_wholesale,reseller_id,register_origin,web_request_id,created_by,customer_id,
    customer_name_snapshot,customer_phone_snapshot,customer_document,shipping_carrier_name,product_name_snapshot,
    fulfillment_type,delivery_city,delivery_charged,status,operation_date,admin_notes,cancellation_reason,cancellation_note,
    payment_method,payment_timing,financial_account_id,cash_tendered_amount)
  values(case when channel='reseller' then 'reseller' else 'direct' end,channel='wholesale',seller,'web',reference_id,auth.uid(),customer,
    person,phone_number,case when mode='shipping' then document_number end,case when mode='shipping' then carrier end,'Pedido web',
    mode,case when mode<>'pickup' then city_name end,fee,state,scheduled,nullif(btrim(p_payload->>'admin_notes'),''),
    case when state='cancelled' then p_payload->>'cancellation_reason' end,
    case when state='cancelled' then nullif(btrim(p_payload->>'cancellation_note'),'') end,
    method,'on_delivery',account,tender) returning * into v_sale;

  -- Lock consistently, retain the operator's line order, and derive cost and commission here.
  for line in
    select p.id,p.name,p.model,p.cost_price,p.wholesale_price,d.sku,d.track_inventory,p.available_stock_quantity,
      i.quantity as qty,i.unit_sale_price as price,i.base,i.ord
    from rows from(jsonb_to_recordset(items) as (product_id uuid,quantity integer,unit_sale_price numeric,base numeric))
      with ordinality as i(product_id,quantity,unit_sale_price,base,ord)
    join public.products p on p.id=i.product_id join public.product_admin_details d on d.product_id=p.id
    where p.internal_status='active' and (
      (channel='reseller' and d.publish_to_resellers and p.wholesale_price>0 and i.base=p.wholesale_price and i.unit_sale_price>=p.wholesale_price)
      or (channel='direct' and d.publish_to_retail and d.retail_price=i.unit_sale_price)
      or (channel='wholesale' and p.trade_price=i.unit_sale_price))
    order by p.id for update of p,d
  loop
    if line.qty is null or line.qty not between 1 and 9999 or line.price is null or line.price<>trunc(line.price)
      or line.price not between 1 and 999999999999 then raise exception 'Revisá el precio y la cantidad de %.',line.name; end if;
    if state<>'cancelled' and line.track_inventory and coalesce(line.available_stock_quantity,0)<line.qty
      then raise exception 'Stock insuficiente para %.',line.name; end if;
    n:=n+1;
    total:=total+line.price*line.qty;
    if total+fee>999999999999 then raise exception 'El total supera el límite de cobro.'; end if;
    commission:=case when channel='reseller' then line.price-line.wholesale_price else 0 end;
    insert into public.sale_items(sale_id,product_id,product_name_snapshot,product_model_snapshot,product_sku_snapshot,
      quantity,unit_sale_price,unit_cost_snapshot,unit_commission_snapshot,line_subtotal,line_cost_total,line_commission_total,sort_order,source_type)
    values(v_sale.id,line.id,line.name,line.model,line.sku,line.qty,line.price,coalesce(line.cost_price,0),commission,
      line.price*line.qty,coalesce(line.cost_price,0)*line.qty,commission*line.qty,line.ord,'manual') returning id into item_id;
    if state<>'cancelled' and line.track_inventory then
      location_id:=coalesce(location_id,public.admin_default_inventory_location());
      insert into public.sale_stock_reservations(sale_id,sale_item_id,product_id,location_id,quantity,status)
      values(v_sale.id,item_id,line.id,location_id,line.qty,'active');
      perform public.recalculate_product_reserved_stock(line.id);
    end if;
  end loop;
  if n<>jsonb_array_length(items) then raise exception 'Cambió la disponibilidad o el precio. Volvé a agregar los productos.'; end if;
  if channel='wholesale' and total<1000000 then raise exception 'La compra mínima mayorista es de 1.000.000 Gs.'; end if;
  if tender is not null and (tender<>trunc(tender) or tender not between total+fee-coalesce((p_payload#>>'{dispatch,split}')::bigint,0) and 999999999999)
    then raise exception 'El efectivo debe cubrir el total a cobrar.'; end if;
  perform public.recalculate_sale_from_items(v_sale.id);
  if channel<>'wholesale' and state<>'cancelled' then perform commercial_private.staff_dispatch(v_sale.id,p_payload); end if;
  insert into commercial_private.web_pickups(request_id,sale_id,team,actor,body)
    values(p_request,v_sale.id,v_team,auth.uid(),p_payload);
  return v_sale.sale_number;
end $function$
;
CREATE OR REPLACE FUNCTION commercial_private.web_order_options(p_action text, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_team text:=commercial_private.resale_team();
  v_role text; v_till uuid; v_channel text:=p_data->>'channel';
  term text:=lower(btrim(coalesce(p_data->>'term','')));
begin
  if v_team is null then raise exception 'Acceso no autorizado.'; end if;
  select role,cash_account_id into v_role,v_till from public.profiles where id=auth.uid();
  if p_action='settings' then
    return jsonb_build_object(
      'accounts',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'account_type',a.account_type)
        order by a.sort_order,a.name),'[]'::jsonb)
        from public.financial_accounts a where a.is_active and (a.account_type='bank'
          or (a.account_type='cash' and (v_role<>'cashier' or a.id=v_till)))),
      'default_cash_account_id',case when v_role='cashier' then v_till else
        (select default_cash_account_id from public.business_settings where id) end,
      'default_transfer_account_id',(select default_transfer_account_id from public.business_settings where id));
  elsif p_action='orders' then
    return (select coalesce(jsonb_agg(o),'[]') from (
      select s.sale_number,s.customer_name_snapshot as customer,s.customer_phone_snapshot as phone,
        s.total_collected as total,s.status,s.created_at,s.fulfillment_type,p.full_name as reseller,s.is_wholesale,s.operation_date,j.confirmed,j.sent,j.via,j.service,j.departure,j.finish,j.route_id,rt.code as route_code,
        dr.full_name as driver,op.full_name as operator,coalesce(j.recipient,s.customer_name_snapshot) as recipient
      from commercial_private.web_pickups w join public.sales s on s.id=w.sale_id
      left join public.profiles p on p.id=s.reseller_id
      left join commercial_private.delivery_jobs j on j.sale_id=s.id
      left join commercial_private.delivery_routes rt on rt.id=j.route_id
      left join public.profiles dr on dr.id=rt.driver left join public.profiles op on op.id=j.confirmed_by
      where (v_role='admin' or (v_role='cashier' and w.actor=auth.uid()) or (v_role='web_sales' and w.team=v_team))
        and (term='' or strpos(lower(concat_ws(' ',s.customer_name_snapshot,p.full_name,
          'PED-'||lpad(s.sale_number::text,greatest(6,length(s.sale_number::text)), '0'))),term)>0 or
          commercial_private.pickup_phone(s.customer_phone_snapshot)=commercial_private.pickup_phone(term))
      order by s.created_at desc,s.id limit 50 offset greatest(0,(p_data->>'offset')::integer)
    ) o);
  elsif p_action='products' then
    if p_data ? 'ids' then
      if v_channel is distinct from 'direct' or jsonb_array_length(p_data->'ids') not between 1 and 100
        then raise exception 'Revisá los artículos de la consulta.'; end if;
      if exists(select from public.sales where web_request_id=(p_data->>'reference')::uuid)
        then raise exception 'Esta consulta de WhatsApp ya tiene un pedido.'; end if;
    elsif length(term) not between 2 and 100 then return '[]'; end if;
    return (select coalesce(jsonb_agg(r),'[]') from (
      select p.id,p.name,p.model,p.brand,p.main_image_url,p.available_stock_quantity,
        p.wholesale_price,greatest(p.suggested_price,p.wholesale_price) as suggested_price,
        case when v_channel='wholesale' then p.trade_price end as trade_price,
        jsonb_build_object('sku',d.sku,'track_inventory',d.track_inventory,'publish_to_retail',d.publish_to_retail,
          'retail_price',case when v_channel='direct' then d.retail_price end) as admin_details
      from public.products p join public.product_admin_details d on d.product_id=p.id
      where p.internal_status='active' and
        ((v_channel='reseller' and d.publish_to_resellers and p.wholesale_price>0)
        or (v_channel='direct' and d.publish_to_retail and d.retail_price>0)
        or (v_channel='wholesale' and p.trade_price>0))
        and (case when p_data ? 'ids' then (p_data->'ids') ? p.id::text
          else strpos(translate(lower(concat_ws(' ',p.name,p.brand,p.model,d.sku,p.barcode)),'áéíóúü','aeiouu'),
            translate(term,'áéíóúü','aeiouu'))>0 end)
      order by (term in (lower(d.sku),lower(p.barcode))) desc nulls last,p.name,p.id
      limit (case when p_data ? 'ids' then 100 else 20 end)
    ) r);
  end if;
  raise exception 'Consulta no válida.';
end $function$
;
CREATE OR REPLACE FUNCTION commercial_private.register_pickup_detail(p_session uuid, p_order bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  detail jsonb;
begin
  select to_jsonb(summary) || jsonb_build_object(
    'waiting',exists(select from commercial_private.dispatch_details where sale_id=s.id and ready is null),
    'personal',coalesce((select personal from commercial_private.dispatch_details where sale_id=s.id),false),
    'recipient',(select recipient from commercial_private.dispatch_details where sale_id=s.id),
    'kind',case when s.sale_type='reseller' then 'RE' when s.is_wholesale then 'MA' else 'MI' end,
    'reseller',r.full_name,'seller_code',r.reseller_code,
    'delivery',coalesce(s.delivery_charged,0),
    'lines',coalesce((
      select jsonb_agg(jsonb_build_object(
        'name',i.product_name_snapshot, 'model',i.product_model_snapshot, 'sku',i.product_sku_snapshot,
        'main_image_url',p.main_image_url, 'qty',i.quantity, 'price',i.unit_sale_price,
        'subtotal',i.line_subtotal) order by i.sort_order,i.id)
      from public.sale_items i left join public.products p on p.id=i.product_id
      where i.sale_id=s.id
    ),jsonb_build_array(jsonb_build_object(
      'name',s.product_name_snapshot, 'model',s.product_model_snapshot, 'main_image_url',legacy.main_image_url,
      'qty',s.quantity, 'subtotal',s.product_sale_price,
      'price',case when s.quantity>0 and mod(s.product_sale_price,s.quantity)=0 then s.product_sale_price/s.quantity end
    )))
  ) into detail
  from public.pos_find_pickups(p_session,p_order::text,'order') summary
  join public.sales s on s.sale_number=summary.number
  left join public.products legacy on legacy.id=s.product_id
  left join public.profiles r on r.id=s.reseller_id;
  if not found then raise exception 'El pedido ya no está disponible para retiro y cobro.'; end if;
  return detail||jsonb_build_object('revision',md5(detail::text));
end $function$
;

create function commercial_private.dispatch_for_edit(sid uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not coalesce(public.is_admin(),false) then raise exception 'Solo administración.'; end if;
 return (select jsonb_build_object('map',s.delivery_map_url,'reference',s.delivery_reference,'district',s.delivery_neighborhood,
 'slot',d.slot,'contact',d.contact,'recipient',coalesce(d.recipient,j.recipient),'invoice',case when b.buyer is not null or d.invoice then 'yes' when not d.invoice then 'no' end,'buyer',b.buyer,
 'payer',d.payer,'personal',coalesce(d.personal,false),'split',case when j.transfer>0 and j.transfer<s.total_collected then j.transfer else 0 end)
 from public.sales s left join commercial_private.delivery_jobs j on j.sale_id=s.id
 left join commercial_private.dispatch_details d on d.sale_id=s.id left join billing.buyers b on b.sale_id=s.id where s.id=sid);
end $$;
create function public.dispatch_for_edit(sid uuid) returns jsonb language sql stable security invoker set search_path='' return commercial_private.dispatch_for_edit(sid);
revoke all on function public.dispatch_for_edit(uuid),commercial_private.dispatch_for_edit(uuid) from public,anon;
grant execute on function public.dispatch_for_edit(uuid),commercial_private.dispatch_for_edit(uuid) to authenticated;

alter table storefront.listings add column paused boolean not null default false;
create or replace view storefront.offers with (security_invoker=true) as
 select l.owner_id,l.product_id,l.price,p.name,p.main_image_url,p.model,p.cost_price,d.sku,
   coalesce(d.track_inventory,true) tracked, p.wholesale_price base,
   case when d.track_inventory=false then 99 else least(99,coalesce(p.available_stock_quantity,p.stock_quantity-coalesce(p.reserved_stock_quantity,0),0)) end available
 from storefront.listings l join public.products p on p.id=l.product_id
 join public.product_admin_details d on d.product_id=p.id
 where p.internal_status='active' and d.publish_to_resellers and p.wholesale_price>0
 and not l.paused and l.price>=p.wholesale_price;

CREATE OR REPLACE FUNCTION storefront.workspace(action text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me uuid:=auth.uid(); person text; pid uuid; amount bigint;
  monday date:=date_trunc('week',now() at time zone 'America/Asuncion')::date;
begin
  if action in ('gift','set_gift') and me is not null and public.is_admin() then
    pid:=(payload->>'id')::uuid;
    if action='set_gift' then
      insert into storefront.discovery(product_id,gift) values(pid,(payload->>'gift')::boolean)
        on conflict(product_id) do update set gift=excluded.gift;
    end if;
    return jsonb_build_object('gift',coalesce((select gift from storefront.discovery where product_id=pid),false));
  end if;
  select full_name into person from public.profiles where id=me and is_active and role='reseller' for share;
  if not found then raise exception 'Necesitás una cuenta de reventa activa.'; end if;
  if action='profile' then
    if exists(select from storefront.shops where owner_id=me and slug is distinct from payload->>'slug')
      then raise exception 'El enlace de tu tienda es permanente.'; end if;
    begin
      insert into storefront.shops(owner_id,slug,name,phone,photo)
      values(me,payload->>'slug',btrim(payload->>'name'),payload->>'phone',nullif(payload->>'photo',''))
      on conflict(owner_id) do update set name=excluded.name,phone=excluded.phone,photo=excluded.photo,live=false;
    exception when unique_violation then raise exception 'Ese enlace ya existe. Elegí otro.';
      when check_violation or not_null_violation then raise exception 'Revisá nombre, foto, WhatsApp y enlace.'; end;
  elsif action='publish' then
    if (payload->>'live')::boolean and not exists(select from storefront.offers where owner_id=me and available>0)
      then raise exception 'Agregá un producto disponible antes de publicar.'; end if;
    update storefront.shops set live=(payload->>'live')::boolean where owner_id=me;
    if not found then raise exception 'Completá los datos de tu tienda.'; end if;
  elsif action='add_many' then
    if jsonb_typeof(payload->'lines') is distinct from 'array' or jsonb_array_length(payload->'lines') not between 1 and 200 then raise exception 'Seleccioná entre 1 y 200 productos.'; end if;
    perform 1 from storefront.shops where owner_id=me for update;
    if not found then raise exception 'Completá tu tienda.'; end if;
    if exists(select from jsonb_to_recordset(payload->'lines') i(id uuid,price bigint)
      left join public.products p on p.id=i.id left join public.product_admin_details a on a.product_id=p.id
      where p.internal_status is distinct from 'active' or a.publish_to_resellers is not true or coalesce(p.wholesale_price,0)<=0 or
      (a.track_inventory and coalesce(p.available_stock_quantity,0)<1) or i.price is null or i.price not between p.wholesale_price and 999999999)
    then raise exception 'Revisá stock y precios. Todavía no se agregó el lote.'; end if;
    insert into storefront.listings(owner_id,product_id,price)
      select me,id,price from jsonb_to_recordset(payload->'lines') i(id uuid,price bigint)
      on conflict(owner_id,product_id) do nothing;
  elsif action='pause_item' then
    update storefront.listings set paused=coalesce((payload->>'paused')::boolean,true) where owner_id=me and product_id=(payload->>'id')::uuid;
  elsif action='price' then
    pid:=(payload->>'id')::uuid;
    amount:=(payload->>'price')::bigint;
    if amount is null or amount not between 1 and 999999999 or not exists(
      select from public.get_reseller_catalog() p where p.id=pid and p.wholesale_price>0 and amount>=p.wholesale_price)
      then raise exception 'Revisá la disponibilidad y el precio base.'; end if;
    insert into storefront.listings(owner_id,product_id,price) values(me,pid,amount)
      on conflict(owner_id,product_id) do update set price=excluded.price;
  elsif action='remove' then
    delete from storefront.listings where owner_id=me and product_id=(payload->>'id')::uuid;
  elsif action='resolve' then
    if payload->>'decision' is distinct from 'decline' or exists(select from commercial_private.sale_proposals q where q.seller=me and q.payload->>'shopRef'=payload->>'ref' and q.state<>'rejected') then raise exception 'Abrí la consulta en Cargar venta o revisá Mis ventas.'; end if;
    return storefront.resolve_request(me,payload);
  elsif action='lesson' then
    insert into storefront.lessons as l(owner_id,lesson,finished) values(me,payload->>'lesson',coalesce((payload->>'finished')::boolean,false))
      on conflict(owner_id,lesson) do update set visited=now(),finished=l.finished or excluded.finished;
  elsif action='reference' then
    return jsonb_build_object('ref',(select r.ref from storefront.requests r where r.owner_id=me and r.sale_id=(payload->>'id')::uuid));
  elsif action='orders' then
    return coalesce((select jsonb_agg(jsonb_build_object('ref',r.ref,'customer',r.customer,'contact',r.contact,
        'lines',r.lines,'total',r.total,'created',r.created_at) order by r.created_at desc)
      from storefront.requests r where r.owner_id=me and not r.declined and r.sale_id is null and not exists(select from commercial_private.sale_proposals q where q.seller=me and q.payload->>'shopRef'=r.ref and q.state<>'rejected')),'[]');
  elsif action='week' then
    return jsonb_build_object('start',monday,'end',monday+6,'due',public.commission_payment_due(monday),
      'balances',public.commission_balances_v2(me),
      'confirmed',coalesce((select sum(s.reseller_commission) from public.sales s where s.reseller_id=me
        and s.sale_type='reseller' and s.status='delivered_paid' and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)
        and (s.delivered_at at time zone 'America/Asuncion')::date between monday and monday+6),0),
      'lines',coalesce((select jsonb_agg(jsonb_build_object('sale',s.id,'date',(s.delivered_at at time zone 'America/Asuncion')::date,
          'name',i.product_name_snapshot,'qty',i.quantity,'per',i.unit_commission_snapshot,'total',i.line_commission_total,
          'photo',p.main_image_url) order by s.delivered_at desc,i.sort_order)
        from public.sales s join public.sale_items i on i.sale_id=s.id left join public.products p on p.id=i.product_id
        where s.reseller_id=me and s.sale_type='reseller' and s.status='delivered_paid' and not exists(select from commercial_private.dispatch_details d where d.sale_id=s.id and d.personal)
        and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)
        and (s.delivered_at at time zone 'America/Asuncion')::date between monday and monday+6),'[]'));
  elsif action='discover' then
    return (with counts as (
      select i.product_id, sum(i.quantity) filter(where s.delivered_at>=now()-interval '7 days') recent,
        sum(i.quantity) filter(where s.delivered_at<now()-interval '7 days') prior
      from public.sales s join public.sale_items i on i.sale_id=s.id
      where s.status='delivered_paid' and s.delivered_at between now()-interval '14 days' and now() group by 1
    ) select coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object('gift',d.gift,'published',d.published,
      'recent',coalesce(c.recent,0),'prior',coalesce(c.prior,0),'own',l.price)),'[]')
      from public.get_reseller_catalog() p left join storefront.discovery d on d.product_id=p.id
      left join counts c on c.product_id=p.id left join storefront.listings l on l.owner_id=me and l.product_id=p.id
      where p.wholesale_price>0);
  elsif action='item' then
    return jsonb_build_object('price',(select price from storefront.listings where owner_id=me and product_id=(payload->>'id')::uuid));
  elsif action not in ('read','summary') or action is null then raise exception 'Opción desconocida.';
  end if;
  if action in ('read','profile','publish','price','remove','add_many','pause_item') then
    return jsonb_build_object('shop',(select to_jsonb(s)-'owner_id' from storefront.shops s where owner_id=me),
      'products',coalesce((select jsonb_agg(jsonb_build_object('id',l.product_id,'name',p.name,'photo',p.main_image_url,
        'paused',l.paused,'price',l.price,'base',p.wholesale_price,'available',coalesce(o.available,0),'slug',p.slug) order by p.name)
        from storefront.listings l join public.products p on p.id=l.product_id
        left join storefront.offers o on o.product_id=l.product_id and o.owner_id=me where l.owner_id=me),'[]'));
  end if;
  return jsonb_build_object('name',person,'store',(select name from storefront.shops where owner_id=me),
    'requests',(select count(*) from storefront.requests r where owner_id=me and sale_id is null and not declined and not exists(select from commercial_private.sale_proposals q where q.seller=me and q.payload->>'shopRef'=r.ref and q.state<>'rejected')),
    'lessons',coalesce((select jsonb_agg(jsonb_build_object('id',lesson,'done',finished) order by visited desc)
      from storefront.lessons where owner_id=me),'[]'));
end $function$
;
revoke all on function commercial_private.city_key(text),commercial_private.slot_left(text,date,text,uuid),
 commercial_private.check_dispatch(jsonb,uuid),commercial_private.attach_dispatch(uuid,jsonb),
 commercial_private.staff_dispatch(uuid,jsonb),commercial_private.capture_earning(),commercial_private.dispatch_extra(text,jsonb),
 commercial_private.decide_proposal(text,jsonb) from public,anon,authenticated;
notify pgrst,'reload schema';

CREATE OR REPLACE FUNCTION commercial_private.register_pickup_queue(p_session uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if (select t.shift_status from commercial_private.pos_operator_turn(p_session) t) is distinct from 'open' then
    raise exception 'Abrí tu turno de caja.';
  end if;
  return (
    select coalesce(jsonb_agg(q order by q.ordered,q.number),'[]'::jsonb)
    from (
      select s.sale_number as number, s.created_at as ordered, s.total_collected as amount,
        coalesce(nullif(s.customer_name_snapshot,''),c.full_name) as customer,
        case when s.sale_type='reseller' then 'RE' when s.is_wholesale then 'MA' else 'MI' end as kind,
        r.full_name as reseller, r.reseller_code as seller_code,
        coalesce(items.product,s.product_name_snapshot) as product,coalesce(items.units,s.quantity) as units,
        case when s.payment_timing='prepaid' then 'prepaid'
             when s.financial_income_movement_id is not null or coalesce(s.amount_received,0)<>0
               or s.total_collected is null or s.total_collected<=0 then 'review'
             else 'collect' end as action
      from public.sales s
      left join public.customers c on c.id=s.customer_id
      left join public.profiles r on r.id=s.reseller_id
      left join lateral (
        select string_agg(i.quantity::text||' × '||i.product_name_snapshot, ' · ' order by i.sort_order,i.id) as product,
               sum(i.quantity) as units
        from public.sale_items i where i.sale_id=s.id
      ) items on true
      where not exists(select 1 from commercial_private.dispatch_details ctx where ctx.sale_id=s.id and ctx.ready is null) and s.fulfillment_type='pickup' and s.status in ('confirmed','preparing')
    ) q
  );
end $function$
;
CREATE OR REPLACE FUNCTION commercial_private.register_checkout(p_session uuid, p_key uuid, p_body jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  actor uuid:=auth.uid(); operator_turn record;
  seller_id uuid; unit_gain numeric;
  saved commercial_private.register_receipts%rowtype; sale public.sales%rowtype;
  channel text:=p_body->>'channel'; client_name text:=nullif(btrim(p_body->>'customer'),'');
  buyer public.profiles%rowtype; line record; item_id uuid; location_id uuid; price numeric;
  total numeric:=0; bank numeric:=(p_body->>'bank')::numeric; tender numeric:=(p_body->>'tender')::numeric; cash numeric;
  bank_name text; slip jsonb; bank_account uuid; primary_account uuid; movement uuid; second_movement uuid; method text;
  lines jsonb; ticket jsonb; count_lines int:=0;
begin
  if p_key is null then raise exception 'Comprobante inválido.'; end if;
  select * into strict operator_turn from commercial_private.pos_operator_turn(p_session);
  select * into saved from commercial_private.register_receipts where request_id=p_key;
  if found then
    if saved.cashier_id=actor and saved.session_id=p_session and saved.request_body=p_body then return saved.ticket; end if;
    raise exception 'El identificador fue utilizado por otra operación.';
  end if;
  if operator_turn.shift_status is distinct from 'open' then raise exception 'El turno está cerrado.'; end if;
  if p_body is null or jsonb_typeof(p_body)<>'object' or length(p_body::text)>90000 or channel is null or channel not in ('counter','wholesale','web','pickup','reseller') then raise exception 'Venta inválida.'; end if;
  if bank is null or tender is null or bank<0 or tender<0 or bank<>trunc(bank) or tender<>trunc(tender)
    or greatest(bank,tender)>999999999999 then raise exception 'Revisá los importes del cobro.'; end if;
  if bank>0 then
    select a.id,a.name into bank_account,bank_name from public.business_settings b join public.financial_accounts a on a.id=b.default_transfer_account_id
    where b.id and a.is_active and a.account_type='bank' for share of a;
    if not found then raise exception 'Administración debe configurar la cuenta de transferencias.'; end if;
    -- Older terminals identified the transfer by its bank reference.
    if nullif(btrim(p_body->>'reference'),'') is null then
      if nullif(btrim(p_body->>'payer'),'') is null then raise exception 'Ingresá el nombre del cliente o titular de la cuenta.'; end if;
      if nullif(btrim(p_body->>'confirmed_at'),'') is null then raise exception 'Confirmá la recepción de la transferencia.'; end if;
    end if;
  end if;
  if channel='pickup' then
    select * into sale from public.sales s where s.sale_number=(p_body->>'order')::bigint and s.fulfillment_type='pickup' for update;
    if not found or sale.status not in ('confirmed','preparing') or sale.financial_income_movement_id is not null
       or coalesce(sale.amount_received,0)>0 or sale.payment_timing='prepaid' then raise exception 'El pedido no está disponible para cobro completo.'; end if;
    if exists(select from commercial_private.dispatch_details d where d.sale_id=sale.id and d.ready is null)
       then raise exception 'El local todavía no marcó este pedido como preparado.'; end if;
    if exists(select from commercial_private.dispatch_details d where d.sale_id=sale.id and d.personal)
      and (not coalesce((p_body->>'sellerVerified')::boolean,false) or not p_body?'pickupRevision' or sale.reseller_commission<>0)
      then raise exception 'Verificá el retiro por el revendedor y el importe base.'; end if;
    -- Recheck the selected contents under the sale lock. Older terminals have no revision.
    if p_body ? 'pickupRevision' and (p_body->>'pickupRevision') is distinct from
      (commercial_private.register_pickup_detail(p_session,sale.sale_number)->>'revision') then
      raise exception 'El pedido cambió. Volvé a elegirlo antes de cobrar.';
    end if;
    total:=sale.total_collected;
  else
    if jsonb_typeof(p_body->'items') is distinct from 'array' or jsonb_array_length(p_body->'items') not between 1 and 100 then raise exception 'Revisá el carrito.'; end if;
    if exists (select 1 from jsonb_array_elements(p_body->'items') as i group by i->>'id' having count(*)>1) then
      raise exception 'Agrupá las unidades del mismo producto en una sola línea.';
    end if;
    if channel='wholesale' then
      select * into buyer from public.profiles where lower(email)=lower(btrim(p_body->>'buyer')) and role='wholesaler' and is_active for share;
      if not found then raise exception 'Se requiere el correo de un mayorista activo.'; end if;
      client_name:=buyer.full_name;
    elsif channel='reseller' then
      if p_body->>'order' is not null then raise exception 'Para un pedido existente usá Cobrar pedido.'; end if;
      select id into seller_id from public.profiles
      where id=(p_body->>'reseller')::uuid and role='reseller' and is_active for share;
      if not found then raise exception 'Elegí un revendedor activo.'; end if;
      if client_name is null or length(client_name)>180 then raise exception 'Ingresá el nombre del cliente.'; end if;
    end if;
    insert into public.sales(sale_type,reseller_id,is_wholesale,register_origin,customer_name_snapshot,product_name_snapshot,status,created_by,fulfillment_type,payment_timing,operation_date)
    values(case when channel='reseller' then 'reseller' else 'direct' end,seller_id,channel='wholesale',case when channel='web' then 'web' else 'counter' end,left(coalesce(client_name,'Consumidor final'),180),'Venta de caja','confirmed',actor,'pickup','on_delivery',(now() at time zone 'America/Asuncion')::date)
    returning * into sale;
    for line in select p.id,p.name,p.model,p.cost_price,p.stock_quantity,p.reserved_stock_quantity,p.trade_price,
        p.wholesale_price,d.publish_to_resellers,d.sku,d.retail_price,d.track_inventory,d.publish_to_retail,i.qty,i.quoted,i.catalog_price,i.base,i.ord
      from jsonb_to_recordset(p_body->'items') as i(id uuid,qty integer,quoted numeric,catalog_price numeric,base numeric,ord integer)
      join public.products p on p.id=i.id join public.product_admin_details d on d.product_id=p.id
      where p.internal_status='active' order by p.id for update of p,d
    loop
      count_lines:=count_lines+1;
      unit_gain:=0;
      if channel='reseller' then
        if line.publish_to_resellers is not true or line.wholesale_price is null or line.wholesale_price<=0
          or line.wholesale_price is distinct from line.base or line.quoted is null or line.quoted<line.wholesale_price
          or line.quoted<>trunc(line.quoted) or line.quoted>999999999999 then
          raise exception 'Revisá el precio de reventa de %. Si cambió la base, volvé a agregar el producto.',line.name;
        end if;
        price:=line.quoted;
        unit_gain:=price-line.wholesale_price;
      else
        -- Only explicit per-sale overrides carry the scanned catalog price.
        -- Recheck the original under lock, including for restored/older carts.
        price:=case when channel='wholesale' then line.trade_price else line.retail_price end;
        if price is null or price<=0 or price is distinct from coalesce(line.catalog_price,line.quoted)
           or (channel='web' and line.publish_to_retail is not true) then
          raise exception 'Cambió el precio o la disponibilidad. Volvé a escanear el producto.';
        end if;
        price:=line.quoted;
      end if;
      if line.qty is null or line.qty not between 1 and 9999 or price is null or price<=0
         or price<>trunc(price) or price>999999999999 then
        raise exception 'Revisá la cantidad y el precio por unidad de %.',line.name;
      end if;
      if line.track_inventory and coalesce(line.stock_quantity,0)-coalesce(line.reserved_stock_quantity,0)<line.qty then raise exception 'Stock insuficiente para %.',line.name; end if;
      total:=total+price*line.qty;
      if total>999999999999 then raise exception 'El total supera el límite de cobro.'; end if;
      insert into public.sale_items(sale_id,product_id,product_name_snapshot,product_model_snapshot,product_sku_snapshot,quantity,unit_sale_price,
          unit_cost_snapshot,unit_commission_snapshot,line_subtotal,line_cost_total,line_commission_total,sort_order,source_type)
        values(sale.id,line.id,line.name,line.model,line.sku,line.qty,price,coalesce(line.cost_price,0),unit_gain,price*line.qty,coalesce(line.cost_price,0)*line.qty,unit_gain*line.qty,coalesce(line.ord,count_lines-1),'manual')
        returning id into item_id;
      if line.track_inventory then
        location_id:=coalesce(location_id,public.admin_default_inventory_location());
        insert into public.sale_stock_reservations(sale_id,sale_item_id,product_id,location_id,quantity,status)
          values(sale.id,item_id,line.id,location_id,line.qty,'active');
        perform public.recalculate_product_reserved_stock(line.id);
      end if;
    end loop;
    if count_lines<>jsonb_array_length(p_body->'items') then raise exception 'El carrito contiene productos no disponibles.'; end if;
    perform public.recalculate_sale_from_items(sale.id);
  end if;
  if total<=0 or total is distinct from (p_body->>'expected')::numeric or bank>total or tender<total-bank then raise exception 'Verificá el total y el importe recibido.'; end if;
  cash:=total-bank;
  if cash=0 and tender<>0 then raise exception 'Revisá el efectivo recibido.'; end if;
  perform commercial_private.admin_consume_sale_stock(sale.id);
  method:=case when cash>0 then 'cash' else 'transfer' end;
  primary_account:=case when cash>0 then operator_turn.account_id else bank_account end;
  update public.sales set status='delivered_paid',cash_tendered_amount=case when cash>0 then tender end,
    register_transfer_amount=bank,payment_method=method where id=sale.id;
  insert into public.financial_movements(account_id,movement_type,direction,amount,description,source_type,source_id,reference,created_by)
    values(primary_account,'sale_income','income',case when cash>0 then cash else bank end,'Cobro en caja','sale',sale.id,
      case when cash=0 then left(p_body->>'reference',120) end,actor) returning id into movement;
  update public.sales set financial_account_id=primary_account,financial_income_movement_id=movement where id=sale.id;
  if cash>0 and bank>0 then
    insert into public.financial_movements(account_id,movement_type,direction,amount,description,source_type,source_id,reference,created_by)
    values(bank_account,'sale_income','income',bank,'Transferencia de cobro mixto','pos_split',sale.id,left(p_body->>'reference',120),actor)
    returning id into second_movement;
  end if;
  select jsonb_agg(jsonb_build_object('name',product_name_snapshot,'qty',quantity,'price',unit_sale_price,'subtotal',line_subtotal) order by sort_order,id)
    into lines from public.sale_items where sale_id=sale.id;
  ticket:=jsonb_build_object('number',sale.sale_number,'at',now(),'cashier',operator_turn.operator_name,'register',operator_turn.account_name,
    'client_code',case when sale.sale_type='reseller' then 'RE' when sale.is_wholesale then 'MA' else 'MI' end,
    'channel',channel,'customer',sale.customer_name_snapshot,'lines',coalesce(lines,jsonb_build_array(jsonb_build_object('name',sale.product_name_snapshot,'qty',sale.quantity,'subtotal',sale.product_sale_price))),
    'delivery',coalesce(sale.delivery_charged,0),'total',total,'cash',cash,'bank',bank,'tender',tender,'change',tender-cash);
  if bank>0 then
    slip:=jsonb_strip_nulls(jsonb_build_object('bank',bank_name,'amount',bank,'at',coalesce(nullif(p_body->>'confirmed_at','')::timestamptz,now()),
      'payer',left(coalesce(nullif(btrim(p_body->>'payer'),''),sale.customer_name_snapshot),180),'reference',left(nullif(btrim(p_body->>'reference'),''),120)));
    if (slip->>'at')::timestamptz > clock_timestamp()+interval '5 minutes' then raise exception 'La hora de recepción está en el futuro.'; end if;
    ticket:=ticket||jsonb_build_object('transfer_slip',slip);
  end if;
  insert into commercial_private.register_receipts(request_id,session_id,cashier_id,sale_id,wholesale_customer_id,bank_movement_id,request_body,ticket)
    values(p_key,p_session,actor,sale.id,buyer.id,second_movement,p_body,ticket);
  return ticket;
end $function$
;
CREATE OR REPLACE FUNCTION commercial_private.delivery_route_action(action text, d jsonb, who text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 r commercial_private.delivery_routes; chauffeur uuid; t timestamptz; f timestamptz;
 amount bigint; budget bigint; expected bigint; cash uuid; till uuid; n int; ids uuid[]; last_eta timestamptz;
begin
 if who<>'admin' and action<>'start' then raise exception 'Requiere administración.'; end if;
 if action='route' then
   chauffeur:=(d->>'driver')::uuid;
   t:=(d->>'departure')::timestamptz; f:=(d->>'finish')::timestamptz;
   if t is null or f is null or coalesce((d->>'capacity')::int,0) not between 1 and 50 or f>t+interval '12 hours' or t<now()+interval '60 minutes' or not isfinite(t) or f<=t or not isfinite(f)
     or nullif(trim(d->>'label'),'') is null then raise exception 'Revisá la ruta. Dejá al menos una hora antes de salir.'; end if;
   if not exists(select from public.profiles where id=chauffeur and role='driver' and is_active)
     then raise exception 'Seleccioná un repartidor activo.'; end if;
   if exists(select from commercial_private.delivery_routes where driver=chauffeur and closed is null and departure<f and finish>t)
     then raise exception 'El repartidor ya tiene otra ruta a esa hora.'; end if;
   insert into commercial_private.delivery_routes(driver,label,departure,finish,capacity,assigned_by)
     values(chauffeur,left(trim(d->>'label'),70),t,f,(d->>'capacity')::int,auth.uid()) returning * into r;
   return r.id;
 end if;
 select * into r from commercial_private.delivery_routes where id=(d->>'route')::uuid for update;
 if not found or (who<>'admin' and r.driver<>auth.uid()) or r.closed is not null
    or r.updated_at is distinct from (d->>'updated')::timestamptz then raise exception 'La ruta cambió o no está disponible. Actualizá.'; end if;
 if r.started is not null and action not in ('expense','settle') then raise exception 'La ruta ya salió.'; end if;
 select default_cash_account_id into cash from public.business_settings where id;
 select account into till from commercial_private.delivery_till where singleton;
 if action='sort' then
   select array_agg(k::uuid order by idx),count(distinct k::uuid) into ids,n from jsonb_array_elements_text(d->'ids') with ordinality x(k,idx);
   if coalesce(cardinality(ids),0)<>n or n=0 or (select count(*) from commercial_private.delivery_jobs where route_id=r.id)<>n
     or (select count(*) from commercial_private.delivery_jobs where route_id=r.id and sale_id=any(ids))<>n then raise exception 'Revisá las paradas.';end if;
   update commercial_private.delivery_jobs set position=array_position(ids,sale_id),eta=null,updated_at=now() where route_id=r.id;
 elsif action='driver' then
   chauffeur:=(d->>'driver')::uuid;
   if r.funds_account is not null or not exists(select from public.profiles where id=chauffeur and role='driver' and is_active)
      or exists(select from commercial_private.delivery_routes where id<>r.id and driver=chauffeur and closed is null and departure<r.finish and finish>r.departure)
     then raise exception 'Revisá el repartidor y el fondo entregado.'; end if;
   update commercial_private.delivery_routes set driver=chauffeur where id=r.id;
   update commercial_private.delivery_jobs set loaded=null,updated_at=now() where route_id=r.id;
 elsif action='fund' then
   amount:=(d->>'funds')::bigint;
   if cash is null or amount is null or amount not between 0 and 999999999 or r.funds_account is not null then raise exception 'Revisá el fondo y la cuenta de efectivo.'; end if;
   if till is null then
     insert into public.financial_accounts(name,account_type,is_cash_account,created_by) values('Efectivo en reparto','other',false,auth.uid()) returning id into till;
     insert into commercial_private.delivery_till(account) values(till);
   end if;
   perform 1 from public.financial_accounts where id=cash and is_active and account_type='cash' for update;
   if not found or (amount>0 and commercial_private.account_cash_total(cash)<amount) then raise exception 'Efectivo insuficiente para el fondo.'; end if;
   if amount>0 then perform public.admin_create_account_transfer(cash,till,amount,'Fondo para vuelto · Ruta '||r.code); end if;
   update commercial_private.delivery_routes set funds=amount,funds_account=cash where id=r.id;
 elsif action='start' then
   if r.driver<>auth.uid() or who<>'driver' or r.funds_account is null or (d->>'received') is distinct from 'true'
     then raise exception 'Revisá con administración el fondo para vuelto.'; end if;
   if now()<r.departure or now()>=r.finish then raise exception 'Solo podés salir dentro del horario asignado.'; end if;
   if not exists(select from commercial_private.delivery_jobs where route_id=r.id and loaded is not null)
     then raise exception 'Revisá los paquetes antes de salir.'; end if;
   perform 1 from public.sales s join commercial_private.delivery_jobs j on s.id=j.sale_id where j.route_id=r.id for update of s,j;
   if exists(select from commercial_private.delivery_jobs j join public.sales s on s.id=j.sale_id where j.route_id=r.id and
     ((j.packed is not null and j.loaded is null) or (j.loaded is not null and (j.hold or j.packed is null or j.confirmed is null or j.sent is null
        or j.sent>r.departure-interval '1 hour' or s.status not in ('preparing','confirmed') or j.finish<=now()))))
     then raise exception 'Faltan paquetes por controlar o hay un pedido fuera de horario. Revisá la carga.'; end if;
   insert into commercial_private.delivery_log(sale_id,route_id,actor,kind)
     select sale_id,r.id,auth.uid(),case when loaded is null then 'hold' else 'depart' end from commercial_private.delivery_jobs where route_id=r.id;
   update commercial_private.delivery_jobs set route_id=null,position=null,eta=null,hold=true,issue='Quedó en el local',updated_at=now()
     where route_id=r.id and loaded is null;
   perform set_config('camaraza.delivery_route',r.id::text,true);
   update public.sales s set status='out_for_delivery',dispatched_at=now() from commercial_private.delivery_jobs j where j.sale_id=s.id and j.route_id=r.id;
   update commercial_private.delivery_jobs set updated_at=now() where route_id=r.id;
   update commercial_private.delivery_routes set started=now() where id=r.id;
 elsif action in ('expense','settle') then
   select coalesce(sum(s.total_collected-j.transfer),0)+r.funds-r.budget into expected from commercial_private.delivery_jobs j
     join public.sales s on s.id=j.sale_id where j.route_id=r.id and s.status='delivered_paid';
   if action='expense' then
     budget:=(d->>'amount')::bigint;
     if r.started is null or budget is null or budget not between 1 and expected or nullif(trim(d->>'note'),'') is null then raise exception 'Revisá el gasto y el efectivo en ruta.'; end if;
     perform public.admin_create_expense((d->>'category')::uuid,till,'Reparto · Ruta '||r.code||' · '||left(d->>'note',140),budget,(now() at time zone 'America/Asuncion')::date);
     update commercial_private.delivery_routes set budget=r.budget+(d->>'amount')::bigint,budget_note=left(concat_ws(' · ',r.budget_note,d->>'note'),350) where id=r.id;
   else
     if exists(select from commercial_private.delivery_jobs j join public.sales s on s.id=j.sale_id where j.route_id=r.id and s.status<>'delivered_paid')
       then raise exception 'Completá las entregas y verificá los paquetes devueltos.'; end if;
     if r.submitted is not null and r.declared is distinct from expected and nullif(trim(d->>'note'),'') is null then raise exception 'Registrá cómo se resolvió la diferencia informada por el repartidor.'; end if;
     if expected is distinct from (d->>'counted')::bigint then raise exception 'Hay una diferencia de efectivo. Revisá la rendición.'; end if;
     if expected>0 then perform public.admin_create_account_transfer(till,r.funds_account,expected,'Rendición · Ruta '||r.code); end if;
     update commercial_private.delivery_routes set counted=expected,distance=coalesce((d->>'km')::numeric,0),closed=now(),settled_by=auth.uid() where id=r.id;
   end if;
 elsif action<>'notified' then raise exception 'Acción de ruta inválida.'; end if;
 update commercial_private.delivery_routes set updated_at=now() where id=r.id;
 return r.id;
end $function$
;

revoke all on function commercial_private.capture_earning(), commercial_private.slot_left(text,date,text,uuid),
 commercial_private.check_dispatch(jsonb,uuid),commercial_private.attach_dispatch(uuid,jsonb),
 commercial_private.decide_proposal(text,jsonb),commercial_private.dispatch_extra(text,jsonb),
 commercial_private.staff_dispatch(uuid,jsonb) from public,anon,authenticated;
notify pgrst, 'reload schema';
