-- Sales staff may agree on a per-order delivery charge. Sale proposals still use
-- the city's price, including when an administrator approves a reseller request.
-- skip_id is supplied by the private staff_dispatch function using the saved sale.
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
   elsif coalesce(h,'') not in ('am','pm') or ((dt+(case h when 'am' then time '08:30' else time '12:30' end)) at time zone 'America/Asuncion')<now() then
     raise exception 'El turno cerró. Elegí otro horario.'; end if;
   if commercial_private.slot_left(z.city,dt,h,skip_id)=0 then raise exception 'Sin cupo en esa franja. Elegí otra fecha u horario.'; end if;
 elsif kind='shipping' then
   if coalesce(length(trim(d->>'document')),0)<3 or coalesce(length(trim(d->>'carrier')),0)<2 or d->>'method' is distinct from 'transfer' or
    (dt+time '13:00') at time zone 'America/Asuncion'<=now() then raise exception 'Revisá destinatario, transportadora, transferencia y cierre de las 13:00.'; end if;
 elsif kind is distinct from 'pickup' then raise exception 'Elegí una modalidad de entrega.'; end if;
end $function$;

revoke all on function commercial_private.check_dispatch(jsonb,uuid) from public,anon,authenticated;
