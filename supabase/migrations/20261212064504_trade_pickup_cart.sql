-- A null quantity means that the item is sold without an inventory limit.
create or replace function public.trade_catalog()
returns table(id uuid,name text,main_image_url text,price numeric,available integer)
language sql stable security definer set search_path='' as $$
  select p.id,p.name,p.main_image_url,p.trade_price,
    case when d.track_inventory then greatest(p.available_stock_quantity,0) end
  from public.products p join public.product_admin_details d on d.product_id=p.id
  where p.internal_status='active' and p.trade_price>0
    and exists(select 1 from public.profiles u where u.id=auth.uid() and u.role in ('wholesaler','reseller','admin') and u.is_active)
  order by p.sort_priority desc nulls last,p.name,p.id
$$;
revoke all on function public.trade_catalog() from public,anon;
grant execute on function public.trade_catalog() to authenticated;

-- A customer can only create a wholesale pickup for their own active account.
-- The same request can be retried after a lost response without reserving twice.
create function commercial_private.trade_pickup(p_request uuid, p_phone text, p_items jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  buyer public.profiles%rowtype;
  existing commercial_private.web_pickups%rowtype;
  request_body jsonb;
  sale public.sales%rowtype;
  product record;
  item_id uuid;
  location_id uuid;
  total numeric := 0;
  matches integer := 0;
begin
  select * into buyer from public.profiles
    where id=auth.uid() and is_active and role in ('wholesaler','reseller') for share;
  if not found then raise exception 'Ingresá con una cuenta mayorista o de reventa activa.'; end if;
  if nullif(btrim(buyer.full_name),'') is null then raise exception 'Consultá con Camaraza para completar tu nombre.'; end if;
  if p_request is null or length(p_phone)>32 or p_phone !~ '^[+0-9() .-]+$'
    or commercial_private.pickup_phone(p_phone) is null then raise exception 'Ingresá un celular válido para el retiro.'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or length(p_items::text)>30000 then raise exception 'Revisá el carrito.'; end if;
  if jsonb_array_length(p_items) not between 1 and 100 or exists (
    select 1 from jsonb_array_elements(p_items) i
    where coalesce(i->>'qty','') !~ '^[1-9][0-9]{0,3}$' or jsonb_typeof(i->'price') is distinct from 'number'
  ) or exists (select 1 from jsonb_array_elements(p_items) i group by (i->>'id')::uuid having count(*)>1)
    then raise exception 'Revisá los productos y las cantidades.'; end if;
  request_body := jsonb_build_array('mayorista',btrim(p_phone),p_items);
  perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));
  select * into existing from commercial_private.web_pickups where request_id=p_request;
  if found then
    if existing.actor<>buyer.id or existing.body<>request_body then raise exception 'Este pedido ya se utilizó.'; end if;
    return (select sale_number from public.sales where id=existing.sale_id);
  end if;

  -- Lock in product order and validate the full quote before assigning a sale number.
  for product in
    select p.name,p.trade_price,p.available_stock_quantity,d.track_inventory,i.qty,i.price
    from jsonb_to_recordset(p_items) i(id uuid,qty integer,price numeric)
    join public.products p on p.id=i.id join public.product_admin_details d on d.product_id=p.id
    where p.internal_status='active' and p.trade_price>0 order by p.id for update of p,d
  loop
    if product.price is distinct from product.trade_price or
      (product.track_inventory and coalesce(product.available_stock_quantity,0)<product.qty)
      then raise exception 'Cambió el precio o el stock de %. Revisá el carrito.',product.name; end if;
    total := total + product.trade_price * product.qty;
    matches := matches+1;
  end loop;
  if matches<>jsonb_array_length(p_items) then raise exception 'Hay productos que ya no están disponibles.'; end if;
  if total<1000000 then raise exception 'La compra mínima mayorista es de 1.000.000 Gs.'; end if;

  insert into public.sales(sale_type,is_wholesale,register_origin,customer_name_snapshot,customer_phone_snapshot,
    product_name_snapshot,status,created_by,fulfillment_type,payment_timing,operation_date)
    values('direct',true,'web',left(btrim(buyer.full_name),180),btrim(p_phone),'Retiro mayorista','confirmed',
      buyer.id,'pickup','on_delivery',(now() at time zone 'America/Asuncion')::date) returning * into sale;
  for product in
    select p.id,p.name,p.model,p.trade_price as price,coalesce(p.cost_price,0) as cost,d.sku,d.track_inventory,
      (i.line->>'qty')::integer as qty,i.ord
    from jsonb_array_elements(p_items) with ordinality i(line,ord)
    join public.products p on p.id=(i.line->>'id')::uuid join public.product_admin_details d on d.product_id=p.id
    order by p.id
  loop
    insert into public.sale_items(sale_id,product_id,product_name_snapshot,product_model_snapshot,product_sku_snapshot,
      quantity,unit_sale_price,unit_cost_snapshot,unit_commission_snapshot,line_subtotal,line_cost_total,line_commission_total,sort_order,source_type)
      values(sale.id,product.id,product.name,product.model,product.sku,product.qty,product.price,product.cost,0,
        product.qty*product.price,product.qty*product.cost,0,product.ord,'manual') returning id into item_id;
    if product.track_inventory then
      location_id:=coalesce(location_id,public.admin_default_inventory_location());
      insert into public.sale_stock_reservations(sale_id,sale_item_id,product_id,location_id,quantity,status)
        values(sale.id,item_id,product.id,location_id,product.qty,'active');
      perform public.recalculate_product_reserved_stock(product.id);
    end if;
  end loop;
  perform public.recalculate_sale_from_items(sale.id);
  if (select total_collected from public.sales where id=sale.id) is distinct from total then
    raise exception 'El total cambió. Revisá el carrito.';
  end if;
  insert into commercial_private.web_pickups(request_id,sale_id,team,actor,body)
    values(p_request,sale.id,'ventas web',buyer.id,request_body);
  return sale.sale_number;
end $$;

-- Bind the private implementation at creation, without granting schema access.
create function public.trade_create_pickup(p_request uuid, p_phone text, p_items jsonb)
returns bigint language sql security invoker set search_path = ''
return commercial_private.trade_pickup(p_request,p_phone,p_items);
revoke all on function commercial_private.trade_pickup(uuid,text,jsonb), public.trade_create_pickup(uuid,text,jsonb) from public,anon;
grant execute on function commercial_private.trade_pickup(uuid,text,jsonb), public.trade_create_pickup(uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
