-- Only authenticated RPCs expose the dispatch ledger. No implicit changes to existing orders.
alter table public.profiles drop constraint profiles_role_check,
  add constraint profiles_role_check check (role in ('admin','cashier','web_sales','wholesaler','reseller','driver'));

create table commercial_private.delivery_zones (
 city text primary key, zone text not null, price bigint not null check(price between 0 and 99999999),
 active boolean not null default true, updated_at timestamptz not null default now()
);
create table commercial_private.delivery_routes (
 id uuid primary key default gen_random_uuid(), code bigint generated always as identity unique,
 driver uuid not null references public.profiles, label text not null,
 departure timestamptz not null, finish timestamptz not null, capacity int not null check(capacity between 1 and 50),
 check(finish>departure and finish<=departure+interval '12 hours'),
 funds bigint not null default 0 check(funds>=0), funds_account uuid references public.financial_accounts,
 budget bigint not null default 0 check(budget>=0), budget_note text,
 distance numeric(8,1) check(distance>=0), counted bigint, returned_count int not null default 0,
 started timestamptz, closed timestamptz, settled_by uuid references public.profiles,
 assigned_by uuid not null references public.profiles, created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create index delivery_driver_schedule on commercial_private.delivery_routes(driver,departure);
create table commercial_private.delivery_jobs (
 sale_id uuid primary key references public.sales, route_id uuid references commercial_private.delivery_routes,
 position int, eta timestamptz, service text not null check(service in ('delivery','express','shipping','pickup')),
 departure timestamptz, finish timestamptz, recipient text, request_note text, quote text,
 accepted boolean not null default false, sent timestamptz, confirmed timestamptz,
 via text, confirmed_by uuid references public.profiles, packed timestamptz, loaded timestamptz,
 transfer bigint not null default 0 check(transfer>=0), credited uuid references public.financial_movements,
 issue text, attempt text, failed timestamptz, returned timestamptz, hold boolean not null default false,
 guide text, guide_url text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(finish > departure or finish is null)
);
create index delivery_route_stops on commercial_private.delivery_jobs(route_id,position);
create table commercial_private.delivery_log (
 id bigint generated always as identity primary key, sale_id uuid references public.sales,
 route_id uuid references commercial_private.delivery_routes, actor uuid not null references public.profiles,
 kind text not null, note text, at timestamptz not null default clock_timestamp()
);
create index delivery_log_sale on commercial_private.delivery_log(sale_id,at);
create index delivery_log_route on commercial_private.delivery_log(route_id,at);
create table commercial_private.delivery_requests (
 id uuid primary key, actor uuid not null references public.profiles, sale_id uuid not null references public.sales, payload jsonb not null
);
create table commercial_private.delivery_till (
 singleton boolean primary key default true check(singleton), account uuid not null references public.financial_accounts
);
alter table commercial_private.delivery_jobs enable row level security;
alter table commercial_private.delivery_routes enable row level security;
alter table commercial_private.delivery_log enable row level security;
alter table commercial_private.delivery_requests enable row level security;
alter table commercial_private.delivery_zones enable row level security;
alter table commercial_private.delivery_till enable row level security;
revoke all on commercial_private.delivery_jobs, commercial_private.delivery_routes, commercial_private.delivery_log,
 commercial_private.delivery_requests, commercial_private.delivery_zones, commercial_private.delivery_till from public,anon,authenticated;

create function commercial_private.delivery_map(link text) returns boolean language sql immutable set search_path='' as $$
 select coalesce(length(link)<=3000 and link ~* '^https?://(maps[.]app[.]goo[.]gl/|goo[.]gl/maps/|((www[.])?google[.]com([.]py)?/maps([/?])|maps[.]google[.]com([.]py)?/))[^[:space:]]+$',false)
$$;

-- Direct edits must not bypass a loaded parcel or credit a prepaid order twice.
create function commercial_private.delivery_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare j commercial_private.delivery_jobs; source_account uuid;
begin
 if current_setting('camaraza.delivery_edit',true)=old.id::text then return new; end if;
 select * into j from commercial_private.delivery_jobs where sale_id=old.id;
 if not found or j.service='pickup' then return new; end if;
 if new.status='out_for_delivery' and j.route_id::text=current_setting('camaraza.delivery_route',true) then return new; end if;
 if old.status='delivered_paid' and new.status='returned' then
   if exists(select 1 from commercial_private.delivery_routes where id=j.route_id and closed is null)
     then raise exception 'Rendí la ruta antes de registrar una devolución.'; end if;
   -- A settled route is empty. Replenish just the cash being refunded from its original till.
   if old.total_collected>j.transfer and j.route_id is not null then
     select funds_account into strict source_account from commercial_private.delivery_routes where id=j.route_id;
     perform public.admin_create_account_transfer(source_account,old.financial_account_id,old.total_collected-j.transfer,
       'Reintegro de entrega · PED-'||old.sale_number);
   end if;
   if j.credited is not null and j.credited is distinct from old.financial_income_movement_id then
     perform public.admin_reverse_financial_movement(j.credited,'Devolución del anticipo de reparto');
   end if;
   return new;
 end if;
 if old.status in ('delivered_paid','returned','cancelled') then return new; end if;
 if new.status='cancelled' and old.status<>'out_for_delivery' and j.credited is null and j.loaded is null then
   update commercial_private.delivery_jobs set route_id=null,position=null,updated_at=now() where sale_id=old.id;
   return new;
 end if;
 if (new.status,new.total_collected,new.delivery_map_url,new.delivery_address,new.delivery_neighborhood,new.delivery_reference,
   new.delivery_city,new.delivery_schedule,new.operation_date,new.payment_method,new.customer_phone_snapshot,new.customer_name_snapshot,
   new.delivery_charged,new.reseller_commission,new.product_sale_price,new.fulfillment_type,new.reseller_id,new.product_id,new.quantity,new.financial_income_movement_id,new.amount_received,new.cash_tendered_amount)
   is distinct from
   (old.status,old.total_collected,old.delivery_map_url,old.delivery_address,old.delivery_neighborhood,old.delivery_reference,
   old.delivery_city,old.delivery_schedule,old.operation_date,old.payment_method,old.customer_phone_snapshot,old.customer_name_snapshot,
   old.delivery_charged,old.reseller_commission,old.product_sale_price,old.fulfillment_type,old.reseller_id,old.product_id,old.quantity,old.financial_income_movement_id,old.amount_received,old.cash_tendered_amount)
 then raise exception 'Gestioná este pedido en Logística. Revisá el paquete y los pagos antes de modificarlo.'; end if;
 return new;
end $$;
create trigger zzz_delivery_guard before update on public.sales for each row execute function commercial_private.delivery_guard();

create function commercial_private.delivery_order(p_request uuid,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid(); prev commercial_private.delivery_requests; s public.sales; cid uuid; acct uuid;
 typ text:=p_data->>'service'; method text:=p_data->>'method'; v_city text:=trim(p_data->>'city');
 buyer text:=trim(p_data->>'name'); tel text:=trim(p_data->>'phone'); loc text:=trim(p_data->>'map');
 day date:=(p_data->>'day')::date; starts timestamptz; ends timestamptz; total bigint:=0; fee bigint:=0;
 bank bigint:=coalesce((p_data->>'transfer')::bigint,0); tender bigint:=nullif(p_data->>'tender','')::bigint;
 line record; cnt int:=0; item uuid; items jsonb:=p_data->'items'; gain numeric;
begin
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
   select z.price into fee from commercial_private.delivery_zones z where z.city=lower(v_city) and active;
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
 for line in select p.id,p.name,p.model,p.wholesale_price,p.cost_price,p.available_stock_quantity,d.sku,d.track_inventory,
     i.quantity as qty,i.price,i.ord from rows from(jsonb_to_recordset(items) as (product_id uuid,quantity int,price bigint,base numeric))
     with ordinality as i(product_id,quantity,price,base,ord)
   join public.products p on p.id=i.product_id join public.product_admin_details d on d.product_id=p.id
   where p.internal_status='active' and d.publish_to_resellers and p.wholesale_price=i.base and p.wholesale_price>0
   order by p.id for update of p,d
 loop
   if line.qty is null or line.qty not between 1 and 999 or line.price is null or line.price<line.wholesale_price or line.price>999999999
      or (line.track_inventory and coalesce(line.available_stock_quantity,0)<line.qty) then raise exception 'Revisá disponibilidad y precio de %.',line.name; end if;
   cnt:=cnt+1; total:=total+line.qty*line.price; gain:=line.price-line.wholesale_price;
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
 perform public.recalculate_sale_from_items(s.id);
 insert into commercial_private.delivery_requests values(p_request,uid,s.id,p_data);
 if typ<>'pickup' then
   insert into commercial_private.delivery_jobs(sale_id,service,departure,finish,transfer,recipient,request_note,accepted)
   values(s.id,typ,starts,ends,bank,left(p_data->>'recipient',100),left(p_data->>'note',300),typ<>'express');
   insert into commercial_private.delivery_log(sale_id,actor,kind) values(s.id,uid,'requested');
 end if;
 return jsonb_build_object('id',s.id,'number',s.sale_number);
end $$;

create function commercial_private.delivery_board(p_day date default null, p_end date default null, p_sale uuid default null)
 returns jsonb language plpgsql stable security definer set search_path='' as $$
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
   'routes',(select jsonb_agg((to_jsonb(r)-'funds_account'-'assigned_by'-'settled_by')||jsonb_build_object('name',p.full_name,'updated',r.updated_at,'funded',r.funds_account is not null,
     'settler',(select full_name from public.profiles where id=r.settled_by),'phone',p.phone,
     'notified',(select max(at) from commercial_private.delivery_log where route_id=r.id and kind='notified')) order by r.departure,r.code)
     from commercial_private.delivery_routes r join public.profiles p on p.id=r.driver
     where (who='admin' or (who='driver' and r.driver=uid)) and
       ((r.departure at time zone 'America/Asuncion')::date between day and coalesce(p_end,day) or (p_end is null and r.closed is null))),
   'jobs',(select jsonb_agg(
     jsonb_build_object('id',s.id,'number',s.sale_number,'state',s.status,'day',s.operation_date,'updated',coalesce(j.updated_at,s.updated_at),
       'type',coalesce(j.service,s.fulfillment_type,'delivery'),'managed',j.sale_id is not null,
       'name',coalesce(nullif(s.customer_name_snapshot,''),c.full_name),'phone',case when r.closed is null or who<>'driver' then coalesce(nullif(s.customer_phone_snapshot,''),c.phone) end,
       'city',s.delivery_city,'district',s.delivery_neighborhood,'reference',case when r.closed is null or who<>'driver' then coalesce(s.delivery_reference,s.delivery_address) end,
       'map',case when (r.closed is null or who<>'driver') and commercial_private.delivery_map(s.delivery_map_url) then s.delivery_map_url end,
       'fee',s.delivery_charged,'total',s.total_collected,'tender',s.cash_tendered_amount,'transfer',coalesce(j.transfer,case when s.payment_method='transfer' then s.total_collected else 0 end),
       'credited',j.credited is not null,'income',s.financial_income_movement_id is not null,'created',s.created_at,'delivered',s.delivered_at,'dispatched',s.dispatched_at,
       'recipient',case when who<>'driver' or r.closed is null then j.recipient end,'packaged',j.packed,'loaded',j.loaded,'sent',j.sent,'confirmed',j.confirmed,'via',j.via,'hold',j.hold,
       'departure',j.departure,'finish',j.finish,'accepted',j.accepted,'route',case when who<>'reseller' then j.route_id end,
       'eta',j.eta,'position',case when j.route_id is not null then (select count(*) from commercial_private.delivery_jobs b where b.route_id=j.route_id and b.position<=j.position) end,'failed',j.failed,'returned',j.returned,'issue',j.issue,
       'carrier',s.shipping_carrier_name,'guide',j.guide,'guide_url',j.guide_url,'quote',j.quote,'note',case when r.closed is null or who<>'driver' then j.request_note end)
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
     left join public.profiles p on p.id=s.reseller_id
     where (p_sale is null or s.id=p_sale) and
       ((who='admin' and (j.sale_id is not null or (coalesce(s.fulfillment_type,'delivery')<>'pickup' and s.status in ('confirmed','preparing','pending_contact'))))
        or (who='driver' and r.driver=uid) or (who='reseller' and s.reseller_id=uid and j.sale_id is not null))
       and (p_sale is not null or s.operation_date between day and coalesce(p_end,day) or
          (r.departure at time zone 'America/Asuncion')::date between day and coalesce(p_end,day) or
          (p_end is null and (s.status not in ('delivered_paid','cancelled','returned') or (r.id is not null and r.closed is null)))
          or (p_end is not null and exists(select from commercial_private.delivery_log l where l.sale_id=s.id and l.kind='issue' and (l.at at time zone 'America/Asuncion')::date between day and p_end))
          or (p_end is not null and (s.delivered_at at time zone 'America/Asuncion')::date between day and p_end)))
 ) into result;
 return result;
end $$;

-- The driver never chooses a ledger account or an amount to credit.
create function commercial_private.delivery_complete(s public.sales,j commercial_private.delivery_jobs,tender bigint)
returns void language plpgsql security definer set search_path='' as $$
declare cash numeric:=s.total_collected-j.transfer; movement uuid; acct uuid;
begin
 if s.status<>'out_for_delivery' or s.financial_income_movement_id is not null or s.amount_received<>0 or cash<0 or
    (j.transfer>0 and (j.credited is null or exists(select from public.financial_movements where reversed_movement_id=j.credited))) then
    raise exception 'Falta verificar el pago o el pedido ya fue cobrado.'; end if;
 if cash>0 then
   if tender is null or tender not between cash and 999999999999 then raise exception 'Revisá el efectivo recibido.'; end if;
   select account into strict acct from commercial_private.delivery_till;
   insert into public.financial_movements(account_id,movement_type,direction,amount,description,source_type,source_id,created_by)
   values(acct,'sale_income','income',cash,'Cobro en reparto PED-'||s.sale_number,'sale',s.id,auth.uid()) returning id into movement;
 else
   select account_id,id into strict acct,movement from public.financial_movements where id=j.credited;
 end if;
 perform commercial_private.admin_consume_sale_stock(s.id);
 update public.sales set status='delivered_paid',paid_at=now(),delivered_at=now(),amount_received=s.total_collected,
   payment_method=case when cash>0 then 'cash' else 'transfer' end,financial_account_id=acct,financial_income_movement_id=movement,
   register_transfer_amount=j.transfer,cash_tendered_amount=case when cash>0 then tender end where id=s.id;
end $$;


create function commercial_private.delivery_route_action(action text,d jsonb,who text) returns uuid
language plpgsql security definer set search_path='' as $$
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
     update commercial_private.delivery_routes set budget=r.budget+budget,budget_note=left(concat_ws(' · ',r.budget_note,d->>'note'),350) where id=r.id;
   else
     if exists(select from commercial_private.delivery_jobs j join public.sales s on s.id=j.sale_id where j.route_id=r.id and s.status<>'delivered_paid')
       then raise exception 'Completá las entregas y verificá los paquetes devueltos.'; end if;
     if expected is distinct from (d->>'counted')::bigint then raise exception 'Hay una diferencia de efectivo. Revisá la rendición.'; end if;
     if expected>0 then perform public.admin_create_account_transfer(till,r.funds_account,expected,'Rendición · Ruta '||r.code); end if;
     update commercial_private.delivery_routes set counted=expected,distance=coalesce((d->>'km')::numeric,0),closed=now(),settled_by=auth.uid() where id=r.id;
   end if;
 elsif action<>'notified' then raise exception 'Acción de ruta inválida.'; end if;
 update commercial_private.delivery_routes set updated_at=now() where id=r.id;
 return r.id;
end $$;


create function commercial_private.delivery_action(p_action text,p_data jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 who text; uid uuid:=auth.uid(); s public.sales; j commercial_private.delivery_jobs; r commercial_private.delivery_routes;
 d jsonb:=p_data; action text:=p_action; route uuid; mode text; addr text; fee bigint; bank bigint; acct uuid; mv uuid;
 t timestamptz; f timestamptz; seq int; info text:=nullif(left(trim(d->>'note'),400),''); cash bigint; saved boolean;
begin
 select role into who from public.profiles where id=uid and is_active;
 if coalesce(who,'') not in ('admin','driver','reseller') or action is null or jsonb_typeof(d) is distinct from 'object' or length(d::text)>40000
  then raise exception 'Acceso no autorizado.'; end if;
 if who='driver' and action not in ('start','load','sent','confirm','hold','call','arrive','issue','delivered','ask_bank') then raise exception 'Solo podés operar tus entregas.'; end if;
 if who='reseller' and action not in ('accept','request_change') then raise exception 'Acceso limitado al pedido propio.'; end if;

 -- A single dispatch desk. Serialize manifests and re-check the row versions after waiting.
 perform pg_advisory_xact_lock(hashtextextended('camaraza-logistica',31));
 if action='zone' then
   if coalesce(length(trim(d->>'city')),0) not between 2 and 80 or coalesce(length(trim(d->>'zone')),0) not between 2 and 60 then raise exception 'Ingresá ciudad y zona.'; end if;
   insert into commercial_private.delivery_zones(city,zone,price,active) values(lower(trim(d->>'city')),trim(d->>'zone'),(d->>'price')::bigint,(d->>'active')::boolean)
     on conflict(city) do update set zone=excluded.zone,price=excluded.price,active=excluded.active,updated_at=now();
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
      (who='reseller' and s.reseller_id is distinct from uid) or (not saved and action<>'schedule')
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
   elsif action='accept' then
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
     info:=d->>'via';
     update commercial_private.delivery_jobs set confirmed=now(),via=info,confirmed_by=uid where sale_id=s.id;
   elsif action in ('hold','request_change') then
     if info is null or (who='reseller' and j.loaded is not null) then raise exception 'Indicá el cambio. Si ya se cargó el paquete, contactá al local.'; end if;
     update commercial_private.delivery_jobs set hold=true,issue=info,confirmed=null,packed=null,loaded=null,route_id=null,position=null,eta=null where sale_id=s.id;
   elsif action='pack' then
     if j.confirmed is null or j.hold or j.packed is not null or
       not exists(select from public.sale_items where sale_id=s.id) or
       exists(select from public.sale_items i where i.sale_id=s.id and (d->'checked'->>i.id::text)::int is distinct from i.quantity)
       then raise exception 'Confirmá al cliente y verificá todas las unidades.'; end if;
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
end $$;
-- Invoker entry points use parsed SQL bodies. Grant only the three role-checked operations.
create function public.delivery_board(p_day date default null,p_end date default null,p_sale uuid default null)
 returns jsonb language sql stable security invoker set search_path=''
 return commercial_private.delivery_board(p_day,p_end,p_sale);
create function public.delivery_order(p_request uuid,p_data jsonb)
 returns jsonb language sql security invoker set search_path=''
 return commercial_private.delivery_order(p_request,p_data);
create function public.delivery_action(p_action text,p_data jsonb)
 returns jsonb language sql security invoker set search_path=''
 return commercial_private.delivery_action(p_action,p_data);

revoke all on function commercial_private.delivery_board(date,date,uuid),commercial_private.delivery_order(uuid,jsonb),
 commercial_private.delivery_action(text,jsonb) from public,anon,authenticated;
grant execute on function commercial_private.delivery_board(date,date,uuid),commercial_private.delivery_order(uuid,jsonb),
 commercial_private.delivery_action(text,jsonb) to authenticated;
revoke all on function commercial_private.delivery_guard(),commercial_private.delivery_map(text),
 commercial_private.delivery_complete(public.sales,commercial_private.delivery_jobs,bigint),
 commercial_private.delivery_route_action(text,jsonb,text) from public,anon,authenticated;
revoke all on function public.delivery_board(date,date,uuid),public.delivery_order(uuid,jsonb),public.delivery_action(text,jsonb) from public,anon,authenticated;
grant execute on function public.delivery_board(date,date,uuid),public.delivery_order(uuid,jsonb),public.delivery_action(text,jsonb) to authenticated;
