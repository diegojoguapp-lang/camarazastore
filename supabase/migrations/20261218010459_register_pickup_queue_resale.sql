-- Global pickup desk for the operator of an open shift. No phones, account data or margins.
create function commercial_private.register_pickup_queue(p_session uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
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
      where s.fulfillment_type='pickup' and s.status in ('confirmed','preparing')
    ) q
  );
end $$;

create function public.pos_pickup_queue(p_session uuid)
returns jsonb language sql security invoker set search_path=''
return commercial_private.register_pickup_queue(p_session);

-- Barcode matches must be exact. Only show products enabled for resale.
create function commercial_private.register_resale_products(p_session uuid,p_term text,p_scan boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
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
      and (not d.track_inventory or p.available_stock_quantity>0)
      and (case when p_scan then term in (lower(p.barcode),lower(d.sku))
        else not exists(select 1 from unnest(regexp_split_to_array(translate(term,'áéíóúü','aeiouu'),'[[:space:]]+')) w
          where strpos(translate(lower(concat_ws(' ',p.name,p.brand,p.model,d.sku,p.barcode)),'áéíóúü','aeiouu'),w)=0) end)
    order by (term in (lower(p.barcode),lower(d.sku))) desc nulls last,p.name,p.id limit 20
  ) q);
end $$;

create function public.pos_resale_products(p_session uuid,p_term text,p_scan boolean)
returns jsonb language sql security invoker set search_path=''
return commercial_private.register_resale_products(p_session,p_term,p_scan);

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
end $function$;

-- The same transaction handles the drawer, stock, transfers, commission and receipt.
-- Preserve the original entry point and replay behavior (20261205190034).
CREATE FUNCTION commercial_private.register_checkout(p_session uuid, p_key uuid, p_body jsonb)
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
        p.wholesale_price,d.publish_to_resellers,d.sku,d.retail_price,d.track_inventory,d.publish_to_retail,i.qty,i.quoted,i.base,i.ord
      from jsonb_to_recordset(p_body->'items') as i(id uuid,qty integer,quoted numeric,base numeric,ord integer)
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
        price:=case when channel='wholesale' then line.trade_price else line.retail_price end;
      end if;
      if line.qty is null or line.qty not between 1 and 9999 or price is null or price<=0 or price is distinct from line.quoted
         or (channel='web' and not line.publish_to_retail) then raise exception 'Cambió el precio o la disponibilidad. Volvé a escanear el producto.'; end if;
      if line.track_inventory and coalesce(line.stock_quantity,0)-coalesce(line.reserved_stock_quantity,0)<line.qty then raise exception 'Stock insuficiente para %.',line.name; end if;
      total:=total+price*line.qty;
      if channel='reseller' and total>999999999999 then raise exception 'El total supera el límite de cobro.'; end if;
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

create or replace function public.pos_checkout(p_session uuid,p_key uuid,p_body jsonb)
returns jsonb language sql security invoker set search_path=''
return commercial_private.register_checkout(p_session,p_key,p_body);

revoke all on function commercial_private.register_pickup_queue(uuid),public.pos_pickup_queue(uuid),
 commercial_private.register_resale_products(uuid,text,boolean),public.pos_resale_products(uuid,text,boolean),
 commercial_private.register_checkout(uuid,uuid,jsonb),public.pos_checkout(uuid,uuid,jsonb)
 from public,anon,authenticated;
grant execute on function commercial_private.register_pickup_queue(uuid),public.pos_pickup_queue(uuid),
 commercial_private.register_resale_products(uuid,text,boolean),public.pos_resale_products(uuid,text,boolean),
 commercial_private.register_checkout(uuid,uuid,jsonb),public.pos_checkout(uuid,uuid,jsonb)
 to authenticated;
notify pgrst,'reload schema';
