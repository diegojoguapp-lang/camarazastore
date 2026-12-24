-- Los importes ingresados en el local no son dinero en poder del repartidor.
-- Registro de cambios privado. Los datos anteriores no se exponen en el tablero.
alter table commercial_private.delivery_jobs
  add column admin_collected numeric not null default 0 check (admin_collected >= 0);
alter table commercial_private.delivery_log
  add column previous_values jsonb,
  add column new_values jsonb;



create or replace function commercial_private.delivery_guard() returns trigger language plpgsql security definer set search_path='' as $$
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
   if old.total_collected>j.transfer+j.admin_collected and j.route_id is not null then
     select funds_account into strict source_account from commercial_private.delivery_routes where id=j.route_id;
     perform public.admin_create_account_transfer(source_account,old.financial_account_id,old.total_collected-j.transfer-j.admin_collected,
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

create or replace function commercial_private.dispatch_extra(a text,d jsonb) returns jsonb language plpgsql set search_path='' as $$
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
    exists(select from commercial_private.delivery_jobs j join public.sales s on s.id=j.sale_id where j.route_id=r.id and s.status not in ('delivered_paid','delivered_pending') and j.failed is null)
   then raise exception 'Revisá los pedidos y la rendición.'; end if;
   select coalesce(sum(greatest(0,s.total_collected-j.transfer-j.admin_collected)),0)+r.funds-r.budget into expected from commercial_private.delivery_jobs j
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
    if not found or to_jsonb(e)->>'voided'='true' or e.paid is not null or e.amount is distinct from (d->>'previous')::bigint then raise exception 'Revisá el importe o pago existente.'; end if;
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
    exists(select from public.sales s where s.id=sid and s.fulfillment_type='pickup' and s.status in ('pending_contact','confirmed','preparing'));
   if not found then raise exception 'Revisá el retiro.'; end if;
   update commercial_private.delivery_jobs set packed=now(),updated_at=now() where sale_id=sid and service='pickup' and packed is null;
 else raise exception 'Acción desconocida.'; end if;
 insert into commercial_private.delivery_log(actor,route_id,sale_id,kind,note) values(uid,r.id,sid,a,case when a='fix_pay' then concat(e.amount,' → ',amount,' · ',note) when a='submit_cash' then concat_ws(' · ','Contado '||amount,'Esperado '||expected,note) else note end);
 return jsonb_build_object('ok',true);
end $$;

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
      from commercial_private.dispatch_details c join public.sales s on c.sale_id=s.id where s.fulfillment_type='pickup'
        and s.status in ('pending_contact','confirmed','preparing')) end,
   'accounts',case when who='admin' then (select jsonb_agg(jsonb_build_object('id',id,'name',name)) from public.financial_accounts where is_active and account_type in ('cash','bank')) end,
   'rates',case when who='admin' then (select jsonb_agg(jsonb_build_object('driver',driver,'zone',zone,'amount',amount)) from commercial_private.courier_rates) end,
   'earnings',case when who in ('admin','driver') then (select jsonb_agg(jsonb_build_object('id',e.sale_id,'number',s.sale_number,'route',e.route,'driver',e.driver,
     'earned',e.earned,'zone',e.zone,'amount',e.amount,'paid',e.paid,'fee',s.delivery_charged,'note',e.note) order by e.earned desc)
     from commercial_private.courier_earnings e join public.sales s on s.id=e.sale_id
     where (who='admin' or e.driver=uid) and to_jsonb(e)->>'voided' is distinct from 'true'
       and (e.earned at time zone 'America/Asuncion')::date between day and coalesce(p_end,day)) end,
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
       'flex',(to_jsonb(s)->>'flex_commercial') is not null,
       'stockReview',coalesce(to_jsonb(s)->>'flex_warnings','') like '%Regularizá el stock%',
       'adminCollected',coalesce(j.admin_collected,0),'credited',j.credited is not null,'income',s.financial_income_movement_id is not null,'created',s.created_at,'delivered',s.delivered_at,'dispatched',s.dispatched_at,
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
       ((who='admin' and coalesce(s.fulfillment_type,'delivery')<>'pickup'
          and (j.sale_id is not null or s.status in ('confirmed','preparing','pending_contact','out_for_delivery')))
        or (who='driver' and r.driver=uid) or (who='reseller' and s.reseller_id=uid and j.sale_id is not null))
       and (p_sale is not null or s.operation_date between day and coalesce(p_end,day) or
          (r.departure at time zone 'America/Asuncion')::date between day and coalesce(p_end,day) or
          (p_end is null and (s.status not in ('delivered_paid','delivered_pending','cancelled','returned') or (r.id is not null and r.closed is null)))
          or (p_end is not null and exists(select from commercial_private.delivery_log l where l.sale_id=s.id and l.kind='issue' and (l.at at time zone 'America/Asuncion')::date between day and p_end))
          or (p_end is not null and (r.closed at time zone 'America/Asuncion')::date between day and p_end)
          or (p_end is not null and (s.delivered_at at time zone 'America/Asuncion')::date between day and p_end)))
 ) into result;
 return result;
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
   if t is null or f is null or coalesce((d->>'capacity')::int,0) not between 1 and 50 or f>t+interval '12 hours' or
      (t<now()+interval '60 minutes' and not (who='admin' and coalesce(d->>'adminOverride','')='true')) or not isfinite(t) or f<=t or not isfinite(f)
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
   if r.funds_account is not null or exists(select from commercial_private.delivery_jobs j join public.sales s on s.id=j.sale_id
       where j.route_id=r.id and s.status in ('delivered_paid','delivered_pending')) or not exists(select from public.profiles where id=chauffeur and role='driver' and is_active)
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
   if not exists(select from commercial_private.delivery_jobs j join public.sales s on j.sale_id=s.id where j.route_id=r.id and j.loaded is not null and s.status in ('preparing','confirmed'))
     then raise exception 'Revisá los paquetes antes de salir.'; end if;
   perform 1 from public.sales s join commercial_private.delivery_jobs j on s.id=j.sale_id where j.route_id=r.id for update of s,j;
   if exists(select from commercial_private.delivery_jobs j join public.sales s on s.id=j.sale_id where j.route_id=r.id and s.status not in ('delivered_paid','delivered_pending') and
     ((j.packed is not null and j.loaded is null) or (j.loaded is not null and (j.hold or j.packed is null or j.confirmed is null or j.sent is null
        or j.sent>r.departure-interval '1 hour' or s.status not in ('preparing','confirmed') or j.finish<=now()))))
     then raise exception 'Faltan paquetes por controlar o hay un pedido fuera de horario. Revisá la carga.'; end if;
   insert into commercial_private.delivery_log(sale_id,route_id,actor,kind)
     select sale_id,r.id,auth.uid(),case when loaded is null then 'hold' else 'depart' end from commercial_private.delivery_jobs j where route_id=r.id
        and not exists(select from public.sales s where s.id=j.sale_id and s.status in ('delivered_paid','delivered_pending'));
   update commercial_private.delivery_jobs set route_id=null,position=null,eta=null,hold=true,issue='Quedó en el local',updated_at=now()
     where route_id=r.id and loaded is null
        and not exists(select from public.sales s where s.id=delivery_jobs.sale_id and s.status in ('delivered_paid','delivered_pending'));
   perform set_config('camaraza.delivery_route',r.id::text,true);
   update public.sales s set status='out_for_delivery',dispatched_at=now() from commercial_private.delivery_jobs j where j.sale_id=s.id and j.route_id=r.id and s.status in ('preparing','confirmed');
   update commercial_private.delivery_jobs set updated_at=now() where route_id=r.id;
   update commercial_private.delivery_routes set started=now() where id=r.id;
 elsif action in ('expense','settle') then
   select coalesce(sum(greatest(0,s.total_collected-j.transfer-j.admin_collected)),0)+r.funds-r.budget into expected from commercial_private.delivery_jobs j
     join public.sales s on s.id=j.sale_id where j.route_id=r.id and s.status='delivered_paid';
   if action='expense' then
     budget:=(d->>'amount')::bigint;
     if r.started is null or budget is null or budget not between 1 and expected or nullif(trim(d->>'note'),'') is null then raise exception 'Revisá el gasto y el efectivo en ruta.'; end if;
     perform public.admin_create_expense((d->>'category')::uuid,till,'Reparto · Ruta '||r.code||' · '||left(d->>'note',140),budget,(now() at time zone 'America/Asuncion')::date);
     update commercial_private.delivery_routes set budget=r.budget+(d->>'amount')::bigint,budget_note=left(concat_ws(' · ',r.budget_note,d->>'note'),350) where id=r.id;
   else
     if exists(select from commercial_private.delivery_jobs j join public.sales s on s.id=j.sale_id where j.route_id=r.id and s.status not in ('delivered_paid','delivered_pending'))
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
 flexible boolean; previous_job jsonb; previous_route jsonb; warnings text[] := '{}'; prepaid boolean;
begin
 select role into who from public.profiles where id=uid and is_active;
 if coalesce(who,'') not in ('admin','driver','reseller') or action is null or jsonb_typeof(d) is distinct from 'object' or length(d::text)>40000
  then raise exception 'Acceso no autorizado.'; end if;
 if who='driver' and action not in ('start','load','sent','confirm','hold','call','arrive','issue','delivered','ask_bank','check_ref','submit_cash') then raise exception 'Solo podés operar tus entregas.'; end if;
 if who='reseller' and action not in ('accept','request_change') then raise exception 'Acceso limitado al pedido propio.'; end if;

 -- Nunca confiar en el rol enviado por el navegador. La opción solo aplica
 -- a las acciones operativas indicadas y nunca acredita dinero.
 flexible:=who='admin' and coalesce(d->>'adminOverride','')='true';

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
   if who='admin' and action<>'route' then
     select to_jsonb(dr) into previous_route from commercial_private.delivery_routes dr where id=(d->>'route')::uuid;
   end if;
   route:=commercial_private.delivery_route_action(action,d,who);
   if action='route' and (d->>'departure')::timestamptz<now()+interval '1 hour' then
     warnings:=array_append(warnings,'Ruta creada fuera de plazo');
   end if;
 else
   select * into s from public.sales where id=(d->>'id')::uuid for update;
   if not found or s.status not in ('pending_contact','confirmed','preparing','out_for_delivery') or s.fulfillment_type='pickup'
     then raise exception 'El pedido no está disponible en Logística.'; end if;
   select * into j from commercial_private.delivery_jobs where sale_id=s.id for update;
   saved:=found; route:=j.route_id;
   if who='admin' and saved then previous_job:=to_jsonb(j); end if;
   prepaid:=coalesce(j.admin_collected,0)>0 or s.financial_income_movement_id is not null or coalesce(s.amount_received,0)<>0;
   if action in ('credit','refund','cancel') and (to_jsonb(s)->>'flex_commercial') is not null then
     raise exception 'Gestioná el pago o reintegro desde Editar pedido.'; end if;
   if prepaid and action not in ('assign','eta','pack','schedule','quote','sent','confirm','accept','hold','load','arrive','call','issue','received') then
     raise exception 'Ya hay un cobro registrado. Completá el pedido desde administración.';
   end if;
   select * into r from commercial_private.delivery_routes where id=route for update;
   if (who='driver' and (r.driver is distinct from uid or r.closed is not null)) or
      (who='reseller' and s.reseller_id is distinct from uid) or (not saved and action not in ('schedule','cancel') and not (flexible and action in ('pack','assign')))
      then raise exception 'Pedido no asignado.'; end if;
   if coalesce(j.updated_at,s.updated_at) is distinct from (d->>'updated')::timestamptz then raise exception 'El pedido cambió. Actualizá antes de continuar.'; end if;
   if s.status='out_for_delivery' and action not in ('issue','received','delivered','arrive','call','credit','ask_bank','refund')
     then raise exception 'El paquete ya salió. Registrá la incidencia.'; end if;
   if j.failed is not null and j.returned is null and action<>'received' then raise exception 'Verificá la devolución del paquete.'; end if;
   perform set_config('camaraza.delivery_edit',s.id::text,true);

   if not saved and action in ('assign','pack') then
     -- Un pedido legado puede no tener ficha de reparto. No simular un aviso ni un pago.
     insert into commercial_private.delivery_jobs(sale_id,service,accepted,transfer,admin_collected)
       values(s.id,case when s.fulfillment_type in ('shipping','transportadora') then 'shipping' else 'delivery' end,true,
         case when s.payment_method='transfer' then greatest(0,s.total_collected-coalesce(s.amount_received,0)) else 0 end,
         coalesce(s.amount_received,0)) returning * into j;
     warnings:=array_append(warnings,'Ficha de envío pendiente de completar');
   end if;
   if action in ('schedule','quote') then
     mode:=coalesce(d->>'service',j.service,'delivery');
     if mode not in ('delivery','express','shipping') or (action='quote' and mode<>'express') or (j.loaded is not null and not flexible) then raise exception 'Revisá la modalidad y la carga.'; end if;
     addr:=nullif(trim(d->>'map'),'');
     fee:=(d->>'fee')::bigint; bank:=(d->>'transfer')::bigint; cash:=nullif(d->>'tender','')::bigint;
     t:=(d->>'departure')::timestamptz; f:=(d->>'finish')::timestamptz;
     if t is null or f is null or not isfinite(t) or not isfinite(f) or f<=t or f>t+interval '12 hours' or
       (mode<>'shipping' and ((addr is not null and not commercial_private.delivery_map(addr)) or
         (not flexible and (t<now()+interval '1 hour' or addr is null)))) then
       raise exception 'Revisá el enlace y las horas de inicio y fin.'; end if;
     if t<now()+interval '1 hour' then warnings:=array_append(warnings,'Reprogramación fuera de plazo'); end if;
     if j.loaded is not null then warnings:=array_append(warnings,'Se retiró de la ruta el paquete cargado'); end if;
     if prepaid and (bank is distinct from coalesce(j.transfer,0) or fee is distinct from s.delivery_charged or
       (mode='shipping') is distinct from (s.fulfillment_type='shipping')) then
       raise exception 'Para modificar importes de un pedido cobrado, usá Editar pedido.'; end if;
     if fee is null or fee not between 0 and 99999999 or bank is null or bank not between 0 and s.product_sale_price+fee or
        (cash is not null and (cash<s.product_sale_price+fee-bank or cash>999999999999)) or
        (j.credited is not null and (bank<>j.transfer or s.delivery_charged<>fee)) or
        (mode='shipping' and bank+coalesce(j.admin_collected,0)<>s.product_sale_price+fee) then raise exception 'Revisá el envío, la transferencia y el vuelto.'; end if;
     if coalesce(length(trim(d->>'city')),0)<2 or (mode<>'shipping' and coalesce(length(trim(d->>'reference')),0)<3)
        or coalesce(length(regexp_replace(d->>'phone','[^0-9]','','g')),0) not between 8 and 15 or (mode<>'shipping' and addr is null) then
       if not flexible then raise exception 'Revisá ciudad, WhatsApp y referencia.'; end if;
       warnings:=array_append(warnings,'Datos de entrega incompletos');
     end if;
     if mode<>'shipping' and commercial_private.slot_left(d->>'city',(t at time zone 'America/Asuncion')::date,case when (t at time zone 'America/Asuncion')::time<time '14:00' then 'am' else 'pm' end,s.id)=0 then
       if not flexible then raise exception 'Sin cupo en ese turno.'; end if;
       warnings:=array_append(warnings,'Turno sin cupo');
     end if;
     update public.sales set fulfillment_type=case mode when 'shipping' then mode else 'delivery' end,
       customer_phone_snapshot=left(d->>'phone',25),delivery_map_url=addr,delivery_city=left(trim(d->>'city'),80),
       delivery_reference=left(d->>'reference',350),delivery_neighborhood=left(d->>'district',100),
       operation_date=(t at time zone 'America/Asuncion')::date, delivery_charged=fee,
       payment_method=case when prepaid then s.payment_method when bank=s.product_sale_price+fee then 'transfer' else 'cash' end,
       cash_tendered_amount=case when prepaid then s.cash_tendered_amount when bank<s.product_sale_price+fee then cash end,
       delivery_schedule=to_char(t at time zone 'America/Asuncion','HH24:MI')||' a '||to_char(f at time zone 'America/Asuncion','HH24:MI'),
       status=case when j.packed is not null then 'preparing' else 'confirmed' end,customer_contacted_at=null where id=s.id;
     if s.status='pending_contact' then perform public.admin_reserve_sale_stock(s.id); end if;
     insert into commercial_private.delivery_jobs(sale_id,departure,finish,service,transfer,accepted,quote)
      values(s.id,t,f,mode,bank,mode<>'express',case when mode='express' then coalesce(info,'Propuesta de envío Express') end)
      on conflict(sale_id) do update set departure=t,finish=f,service=mode,transfer=bank,accepted=excluded.accepted,quote=excluded.quote,
       sent=null,confirmed=null,confirmed_by=null,via=null,hold=false,route_id=null,position=null,eta=null,issue=null,failed=null,
       returned=null,loaded=null,guide=null,guide_url=null;
     update commercial_private.dispatch_details set checklist='{}',slot=null,zone=(select zone from commercial_private.delivery_zones where commercial_private.city_key(city)=commercial_private.city_key(d->>'city')) where sale_id=s.id;
   elsif action='accept' then
     if not flexible and commercial_private.slot_left(s.delivery_city,s.operation_date,case when (j.departure at time zone 'America/Asuncion')::time<time '14:00' then 'am' else 'pm' end,s.id)=0 then raise exception 'Ya no hay cupo para ese horario.'; end if;
     if j.hold or j.service<>'express' or j.quote is null or j.accepted or (not flexible and j.departure<now()+interval '1 hour') then raise exception 'La propuesta venció o ya fue aceptada.'; end if;
     update commercial_private.delivery_jobs set accepted=true where sale_id=s.id;
   elsif action='assign' then
     select * into r from commercial_private.delivery_routes where id=(d->>'route')::uuid for update;
     if not found or r.started is not null or r.closed is not null or j.service not in ('delivery','express')
       or s.operation_date is distinct from (r.departure at time zone 'America/Asuncion')::date
       or not exists(select from public.profiles where id=r.driver and role='driver' and is_active)
       then raise exception 'Elegí una ruta abierta del mismo día con repartidor activo.'; end if;
     if not j.accepted or j.hold or j.loaded is not null or
       (j.departure is null and (j.finish is not null or j.service<>'delivery' or j.sent is not null or j.confirmed is not null))
       or (j.departure is not null and (j.finish is null or j.departure>=r.finish or j.finish<=r.departure
           or (j.departure at time zone 'America/Asuncion')::date<>(r.departure at time zone 'America/Asuncion')::date))
       or r.departure<coalesce(j.sent,now())+interval '1 hour' or now()>=r.finish or now()>=j.finish then
       if not flexible then raise exception 'Ruta incompatible. Revisá el turno, el aviso y el repartidor.'; end if;
       warnings:=array_append(warnings,'Asignación con horario o pasos pendientes');
     end if;
     if (select count(*) from commercial_private.delivery_jobs where route_id=r.id and sale_id<>s.id)>=r.capacity then raise exception 'La ruta está completa.'; end if;
     if j.departure is null then
       if commercial_private.slot_left(s.delivery_city,s.operation_date,
          case when (r.departure at time zone 'America/Asuncion')::time<time '14:00' then 'am' else 'pm' end,s.id)=0
         then
          if not flexible then raise exception 'Sin cupo para esa ruta en la ciudad. Elegí otro horario.'; end if;
          warnings:=array_append(warnings,'Turno sin cupo');
        end if;
       update public.sales set delivery_schedule=to_char(r.departure at time zone 'America/Asuncion','HH24:MI')
         ||' a '||to_char(r.finish at time zone 'America/Asuncion','HH24:MI') where id=s.id;
     end if;
     select coalesce(max(position),0)+1 into seq from commercial_private.delivery_jobs where route_id=r.id and sale_id<>s.id;
     update commercial_private.delivery_jobs set route_id=r.id,position=seq,eta=null,loaded=null,
       hold=false,issue=case when j.hold then null else j.issue end,
       departure=coalesce(j.departure,r.departure),finish=coalesce(j.finish,r.finish) where sale_id=s.id;
     route:=r.id;
   elsif action='eta' then
     t:=(d->>'eta')::timestamptz;
     if r.id is null or t is null or not isfinite(t) or
       (t at time zone 'America/Asuncion')::date is distinct from s.operation_date or
       (not flexible and (t<greatest(r.departure,j.departure) or t>least(r.finish,j.finish))) then raise exception 'La hora debe estar dentro del turno y de la ruta.'; end if;
     update commercial_private.delivery_jobs set eta=t where sale_id=s.id;
   elsif action='sent' then
     if j.service='delivery' and j.departure is null then raise exception 'Primero asigná una ruta o definí el horario de entrega.'; end if;
     if j.hold or j.sent is not null or not j.accepted or (not flexible and j.service<>'shipping' and coalesce(r.departure,j.departure)<now()+interval '1 hour')
       then raise exception 'No se puede registrar este aviso. Revisá el horario o reprogramá.'; end if;
     update commercial_private.delivery_jobs set sent=now() where sale_id=s.id;
     update public.sales set customer_contacted_at=now() where id=s.id;
   elsif action='confirm' then
     if j.confirmed is not null or j.sent is null or j.hold or coalesce(d->>'via','') not in ('WhatsApp','Llamada')
      or (not flexible and j.service<>'shipping' and (j.finish is null or j.finish<=now())) then raise exception 'Primero registrá el aviso en un turno vigente.'; end if;
     info:=concat_ws(' · ',d->>'via',coalesce(nullif(j.recipient,''),s.customer_name_snapshot),'Puede recibir',s.operation_date::text,s.delivery_schedule);
     update commercial_private.delivery_jobs set confirmed=now(),via=info,confirmed_by=uid where sale_id=s.id;
   elsif action in ('hold','request_change') then
     if info is null or (who='reseller' and j.loaded is not null) then raise exception 'Indicá el cambio. Si ya se cargó el paquete, contactá al local.'; end if;
     update commercial_private.delivery_jobs set hold=true,issue=info,confirmed=null,packed=null,loaded=null,route_id=null,position=null,eta=null where sale_id=s.id;
   elsif action='pack' then
     if j.packed is not null or not exists(select from public.sale_items where sale_id=s.id)
       then raise exception 'El pedido ya está preparado o no tiene unidades.'; end if;
     if not j.accepted or j.hold or
       exists(select from public.sale_items i where i.sale_id=s.id and (d->'checked'->>i.id::text)::int is distinct from i.quantity) then
       if not flexible then raise exception 'Verificá todas las unidades y la aprobación.'; end if;
       warnings:=array_append(warnings,'Preparado sin completar todos los controles');
     end if;
     update commercial_private.delivery_jobs set packed=now() where sale_id=s.id;
     -- Preparar no equivale a confirmar una venta ni a reservar de nuevo.
     if s.status='confirmed' then update public.sales set status='preparing' where id=s.id; end if;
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
 if cardinality(warnings)>0 then info:=concat_ws(' · ',info,array_to_string(warnings,' · ')); end if;
 insert into commercial_private.delivery_log(actor,sale_id,route_id,kind,note,previous_values,new_values)
 values(uid,s.id,route,action,info,coalesce(previous_job,previous_route),
   case when who='admin' and s.id is not null then (select to_jsonb(job) from commercial_private.delivery_jobs job where job.sale_id=s.id)
        when who='admin' and route is not null then (select to_jsonb(dr) from commercial_private.delivery_routes dr where dr.id=route) end);
 return jsonb_build_object('ok',true,'route',route);
end $function$;
