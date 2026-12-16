-- Create-only access from Ventas web. The existing request ledger also scopes
-- the order history. No access to the admin edit, collection or finance APIs.
create function commercial_private.web_order_options(p_action text,p_data jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $$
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
        s.total_collected as total,s.status,s.created_at,s.fulfillment_type,p.full_name as reseller,s.is_wholesale
      from commercial_private.web_pickups w join public.sales s on s.id=w.sale_id
      left join public.profiles p on p.id=s.reseller_id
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
end $$;

create function commercial_private.web_save_order(p_request uuid,p_payload jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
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
  if tender is not null and (tender<>trunc(tender) or tender not between total+fee and 999999999999)
    then raise exception 'El efectivo debe cubrir el total a cobrar.'; end if;
  perform public.recalculate_sale_from_items(v_sale.id);
  insert into commercial_private.web_pickups(request_id,sale_id,team,actor,body)
    values(p_request,v_sale.id,v_team,auth.uid(),p_payload);
  return v_sale.sale_number;
end $$;

create function public.web_order_options(p_action text,p_data jsonb)
returns jsonb language sql stable security invoker set search_path=''
return commercial_private.web_order_options(p_action,p_data);
create function public.web_save_order(p_request uuid,p_payload jsonb)
returns bigint language sql security invoker set search_path=''
return commercial_private.web_save_order(p_request,p_payload);

revoke all on function commercial_private.web_order_options(text,jsonb),commercial_private.web_save_order(uuid,jsonb),
  public.web_order_options(text,jsonb),public.web_save_order(uuid,jsonb) from public,anon,authenticated;
grant execute on function commercial_private.web_order_options(text,jsonb),commercial_private.web_save_order(uuid,jsonb),
  public.web_order_options(text,jsonb),public.web_save_order(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
