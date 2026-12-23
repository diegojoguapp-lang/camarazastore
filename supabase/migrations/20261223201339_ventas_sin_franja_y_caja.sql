-- La fecha operativa y la hora de reparto se acuerdan por separado.
-- Los pedidos sin horario no ocupan cupos. Al asignarlos se valida el cupo real.
-- Se conserva la firma y los permisos de las funciones existentes.

CREATE OR REPLACE FUNCTION commercial_private.slot_left(c text, d date, h text, skip_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select greatest(0,case h when 'am' then z.am_limit else z.pm_limit end -
   (select count(*) from public.sales s join commercial_private.delivery_jobs j on j.sale_id=s.id
    where s.id is distinct from skip_id and s.operation_date=d and commercial_private.city_key(s.delivery_city)=commercial_private.city_key(c)
    and s.status not in ('cancelled','returned') and j.accepted and j.departure is not null and j.service in ('delivery','express')
    and (case when (j.departure at time zone 'America/Asuncion')::time<time '14:00' then 'am' else 'pm' end)=h))::int
 from commercial_private.delivery_zones z where commercial_private.city_key(z.city)=commercial_private.city_key(c)
 and active and (case h when 'am' then z.am_limit else z.pm_limit end) is not null
$function$;

CREATE OR REPLACE FUNCTION commercial_private.check_dispatch(d jsonb, skip_id uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
   if not found then raise exception 'La ciudad ya no está habilitada. Revisá el envío.'; end if;
   if skip_id is not null and kind='delivery' and d ? 'cityRate' then
     if not exists (
       select 1 from public.profiles where id=auth.uid() and is_active
       and role in ('admin','web_sales','cashier')
     ) then raise exception 'No tenés permiso para cambiar el costo del delivery.'; end if;
     if z.price is distinct from (d->>'cityRate')::numeric then
       raise exception 'La tarifa de la ciudad cambió. Revisá el envío antes de guardar.';
     end if;
     if d->>'fee' is null or (d->>'fee')::numeric not between 0 and 99999999
       or (d->>'fee')::numeric <> trunc((d->>'fee')::numeric) then
       raise exception 'Ingresá el costo del delivery en guaraníes enteros entre 0 y 99.999.999.';
     end if;
   elsif z.price is distinct from (d->>'fee')::numeric then
     raise exception 'La ciudad o tarifa cambió. Revisá el envío.';
   end if;
   if kind='express' then h:=case when (d->>'start')::time<time '14:00' then 'am' else 'pm' end;
   elsif nullif(h,'') is null then
     -- Todos los controles de cliente, zona, tarifa y facturación ya pasaron.
     return;
   elsif h not in ('am','pm') or ((dt+(case h when 'am' then time '08:30' else time '12:30' end)) at time zone 'America/Asuncion')<now() then
     raise exception 'El turno cerró. Elegí «Coordinar después» u otro horario.'; end if;
   if commercial_private.slot_left(z.city,dt,h,skip_id)=0 then raise exception 'Sin cupo en esa franja. Elegí «Coordinar después» u otro horario.'; end if;
 elsif kind='shipping' then
   if coalesce(length(trim(d->>'document')),0)<3 or coalesce(length(trim(d->>'carrier')),0)<2 or d->>'method' is distinct from 'transfer' or
    (dt+time '13:00') at time zone 'America/Asuncion'<=now() then raise exception 'Revisá destinatario, transportadora, transferencia y cierre de las 13:00.'; end if;
 elsif kind is distinct from 'pickup' then raise exception 'Elegí una modalidad de entrega.'; end if;
end $function$;

CREATE OR REPLACE FUNCTION commercial_private.attach_dispatch(sid uuid, d jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare z text;
begin
 select zone into z from commercial_private.delivery_zones where commercial_private.city_key(city)=commercial_private.city_key(d->>'city');
 insert into commercial_private.dispatch_details(sale_id,invoice,payer,personal,recipient,contact,zone,slot)
 values(sid,d->>'invoice'='yes',left(d->>'payer',120),coalesce((d->>'personal')::boolean,false),nullif(trim(left(d->>'recipient',100)),''),
  nullif(trim(left(d->>'contact',25)),''),z,nullif(d->>'slot',''))
 on conflict(sale_id) do update set invoice=excluded.invoice,payer=excluded.payer,personal=excluded.personal,
 recipient=excluded.recipient,contact=excluded.contact,zone=excluded.zone,slot=excluded.slot,checklist='{}',ready=null,ready_by=null;
 if d->>'invoice'='yes' then
  insert into billing.buyers(sale_id,buyer,updated_by) values(sid,billing.check_buyer(d->'buyer'),auth.uid())
  on conflict(sale_id) do update set buyer=excluded.buyer,updated_by=excluded.updated_by,updated_at=clock_timestamp();
 end if;
end $function$;

CREATE OR REPLACE FUNCTION commercial_private.staff_dispatch(sid uuid, body jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
 if mode='shipping' or d->>'slot' in ('am','pm') then
   t:=(s.operation_date+case when mode='shipping' then time '13:00' when d->>'slot'='am' then time '09:30' else time '14:00' end) at time zone 'America/Asuncion';
   f:=(s.operation_date+case when mode='shipping' then time '18:00' when d->>'slot'='am' then time '13:00' else time '18:00' end) at time zone 'America/Asuncion';
 end if;
 update public.sales set delivery_map_url=case when mode='delivery' then trim(d->>'map') end,delivery_neighborhood=left(d->>'district',100),
  delivery_reference=left(d->>'reference',350),delivery_schedule=to_char(t at time zone 'America/Asuncion','HH24:MI')||' a '||to_char(f at time zone 'America/Asuncion','HH24:MI'),
  customer_contacted_at=null where id=sid;
 insert into commercial_private.delivery_jobs(sale_id,service,departure,finish,transfer,accepted,recipient)
 values(sid,mode,t,f,bank,true,nullif(left(d->>'recipient',100),''))
 on conflict(sale_id) do update set service=excluded.service,departure=t,finish=f,transfer=bank,accepted=true,recipient=excluded.recipient,
 sent=null,confirmed=null,confirmed_by=null,via=null,updated_at=now();
 insert into commercial_private.delivery_log(actor,sale_id,kind) values(auth.uid(),sid,'schedule');
end $function$;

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
   if (typ='express' or nullif(p_data->>'slot','') is not null) and
     (starts is null or ends is null or ends<=starts or starts<now()+(case when typ='delivery' and p_data->>'slot'='am' then interval '60 minutes' else interval '90 minutes' end) or ends>starts+interval '5 hours')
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
end $function$;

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
     update commercial_private.dispatch_details set checklist='{}',slot=null,zone=(select zone from commercial_private.delivery_zones where commercial_private.city_key(city)=commercial_private.city_key(d->>'city')) where sale_id=s.id;
   elsif action='accept' then
     if commercial_private.slot_left(s.delivery_city,s.operation_date,case when (j.departure at time zone 'America/Asuncion')::time<time '14:00' then 'am' else 'pm' end,s.id)=0 then raise exception 'Ya no hay cupo para ese horario.'; end if;
     if j.hold or j.service<>'express' or j.quote is null or j.accepted or j.departure<now()+interval '1 hour' then raise exception 'La propuesta venció o ya fue aceptada.'; end if;
     update commercial_private.delivery_jobs set accepted=true where sale_id=s.id;
   elsif action='assign' then
     select * into r from commercial_private.delivery_routes where id=(d->>'route')::uuid for update;
     if not found or r.started is not null or r.closed is not null or j.service='shipping' or not j.accepted or j.hold or j.loaded is not null
       or s.operation_date is distinct from (r.departure at time zone 'America/Asuncion')::date
       or (j.departure is null and (j.finish is not null or j.service<>'delivery' or j.sent is not null or j.confirmed is not null))
       or (j.departure is not null and (j.finish is null or j.departure>=r.finish or j.finish<=r.departure
           or (j.departure at time zone 'America/Asuncion')::date<>(r.departure at time zone 'America/Asuncion')::date))
       or r.departure<coalesce(j.sent,now())+interval '1 hour'
       or now()>=r.finish or not exists(select from public.profiles where id=r.driver and role='driver' and is_active) then raise exception 'Ruta incompatible. Revisá el turno, el aviso y el repartidor.'; end if;
     if (select count(*) from commercial_private.delivery_jobs where route_id=r.id and sale_id<>s.id)>=r.capacity then raise exception 'La ruta está completa.'; end if;
     if j.departure is null then
       if commercial_private.slot_left(s.delivery_city,s.operation_date,
          case when (r.departure at time zone 'America/Asuncion')::time<time '14:00' then 'am' else 'pm' end,s.id)=0
         then raise exception 'Sin cupo para esa ruta en la ciudad. Elegí otro horario.'; end if;
       update public.sales set delivery_schedule=to_char(r.departure at time zone 'America/Asuncion','HH24:MI')
         ||' a '||to_char(r.finish at time zone 'America/Asuncion','HH24:MI') where id=s.id;
     end if;
     select coalesce(max(position),0)+1 into seq from commercial_private.delivery_jobs where route_id=r.id and sale_id<>s.id;
     update commercial_private.delivery_jobs set route_id=r.id,position=seq,eta=null,
       departure=coalesce(j.departure,r.departure),finish=coalesce(j.finish,r.finish) where sale_id=s.id;
     route:=r.id;
   elsif action='eta' then
     t:=(d->>'eta')::timestamptz;
     if r.id is null or t is null or t<greatest(r.departure,j.departure) or t>least(r.finish,j.finish) then raise exception 'La hora debe estar dentro del turno y de la ruta.'; end if;
     update commercial_private.delivery_jobs set eta=t where sale_id=s.id;
   elsif action='sent' then
     if j.service='delivery' and j.departure is null then raise exception 'Primero asigná una ruta o definí el horario de entrega.'; end if;
     if j.hold or j.sent is not null or not j.accepted or (j.service<>'shipping' and coalesce(r.departure,j.departure)<now()+interval '1 hour')
       then raise exception 'No se puede registrar este aviso. Revisá el horario o reprogramá.'; end if;
     update commercial_private.delivery_jobs set sent=now() where sale_id=s.id;
     update public.sales set customer_contacted_at=now() where id=s.id;
   elsif action='confirm' then
     if j.confirmed is not null or j.sent is null or j.hold or coalesce(d->>'via','') not in ('WhatsApp','Llamada')
      or (j.service<>'shipping' and (j.finish is null or j.finish<=now())) then raise exception 'Primero registrá el aviso en un turno vigente.'; end if;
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
end $function$;

-- En mostrador se puede ingresar el precio de una venta puntual.
-- La ausencia de tarifa se representa con 0 y siempre exige un importe positivo explícito.

CREATE OR REPLACE FUNCTION public.pos_find(p_session uuid, p_channel text, p_term text, p_scan boolean DEFAULT true)
 RETURNS TABLE(product_id uuid, name text, code text, price numeric, available integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare term text:=btrim(p_term);
begin
  if (select t.shift_status from commercial_private.pos_operator_turn(p_session) t) is distinct from 'open' then raise exception 'Abrí tu turno de caja.'; end if;
  if p_channel not in ('counter','web','wholesale') or term is null or length(term) not between 1 and 100 then return; end if;
  return query select p.id,p.name,coalesce(p.barcode,d.sku),
    case when p_channel='wholesale' then p.trade_price else coalesce(d.retail_price,0) end,
    case when d.track_inventory then p.available_stock_quantity end
    from public.products p join public.product_admin_details d on d.product_id=p.id
    where p.internal_status='active' and (p_channel<>'web' or d.publish_to_retail)
    and (p_channel='counter' or (case when p_channel='wholesale' then p.trade_price else d.retail_price end)>0)
    and (lower(p.barcode)=lower(term) or lower(d.sku)=lower(term)
         or (not p_scan and (strpos(lower(normalize(p.name,NFKC)),lower(term))>0)))
    order by p.name,p.id limit 20;
end $function$;

CREATE OR REPLACE FUNCTION public.pos_find_with_photo(p_session uuid, p_channel text, p_term text, p_scan boolean DEFAULT true)
 RETURNS TABLE(product_id uuid, name text, code text, price numeric, available integer, main_image_url text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare term text:=lower(normalize(btrim(p_term),NFKC)); words text[];
begin
 if p_scan then
   return query select i.*,p.main_image_url from public.pos_find(p_session,p_channel,p_term,true) i join public.products p on p.id=i.product_id;
   return;
 end if;
 if (select t.shift_status from commercial_private.pos_operator_turn(p_session) t) is distinct from 'open' then raise exception 'Abrí tu turno de caja.'; end if;
 if term is null or length(term) not between 2 and 100 or p_channel not in ('counter','web','wholesale') then return; end if;
 words:=regexp_split_to_array(translate(term,'áéíóúü','aeiouu'),'[[:space:]]+');
 return query select p.id,p.name,coalesce(p.barcode,d.sku),case when p_channel='wholesale' then p.trade_price else coalesce(d.retail_price,0) end,
   case when d.track_inventory then p.available_stock_quantity end,p.main_image_url
 from public.products p join public.product_admin_details d on d.product_id=p.id
 where p.internal_status='active' and (p_channel<>'web' or d.publish_to_retail)
 and (p_channel='counter' or (case when p_channel='wholesale' then p.trade_price else d.retail_price end)>0)
 and not exists(select 1 from unnest(words) w where strpos(translate(lower(normalize(concat_ws(' ',p.name,p.brand,p.model,d.sku,p.barcode),NFKC)),'áéíóúü','aeiouu'),w)=0)
 order by (lower(d.sku)=term or lower(p.barcode)=term) desc nulls last,(lower(p.name)=term) desc,strpos(lower(p.name),term)=0,p.name,p.id limit 20;
end $function$;

CREATE OR REPLACE FUNCTION commercial_private.register_resale_products(p_session uuid, p_term text, p_scan boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare term text:=lower(btrim(p_term));
begin
  if (select t.shift_status from commercial_private.pos_operator_turn(p_session) t) is distinct from 'open' then
    raise exception 'Abrí tu turno de caja.';
  end if;
  if term is null or length(term) not between 1 and 100 or (not p_scan and length(term)<2) then return '[]'; end if;
  return (select coalesce(jsonb_agg(q),'[]'::jsonb) from (
    select p.id as product_id,p.name,coalesce(p.barcode,d.sku) as code,p.main_image_url,
      p.wholesale_price as base,greatest(p.wholesale_price,p.suggested_price) as price,
      case when d.track_inventory then p.available_stock_quantity end as available
    from public.products p join public.product_admin_details d on d.product_id=p.id
    where p.internal_status='active' and d.publish_to_resellers and p.wholesale_price>0
      and (case when p_scan then term in (lower(p.barcode),lower(d.sku))
        else not exists(select 1 from unnest(regexp_split_to_array(translate(term,'áéíóúü','aeiouu'),'[[:space:]]+')) w
          where strpos(translate(lower(normalize(concat_ws(' ',p.name,p.brand,p.model,d.sku,p.barcode),NFKC)),'áéíóúü','aeiouu'),w)=0) end)
    order by (term in (lower(p.barcode),lower(d.sku))) desc nulls last,p.name,p.id limit 20
  ) q);
end $function$;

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
        if channel='counter' and coalesce(price,0)=0 and line.catalog_price=0 then
          -- El operador ingresó el precio. Se valida abajo al igual que cualquier otro precio manual.
          price:=line.quoted;
        elsif price is null or price<=0 or price is distinct from coalesce(line.catalog_price,line.quoted)
           or (channel='web' and line.publish_to_retail is not true) then
          raise exception 'Cambió el precio o la disponibilidad de %. Quitá ese producto y volvé a agregarlo.',line.name;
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
end $function$;
