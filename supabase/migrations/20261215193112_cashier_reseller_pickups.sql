-- Keep existing direct sales and team permissions independent of cashier access.
create function commercial_private.resale_team() returns text
language sql stable set search_path='' as $$
  select case when p.role='cashier' then 'ventas web'
              else (select team from commercial_private.web_sales_access()) end
  from public.profiles p
  where p.id=auth.uid() and p.is_active and p.role in ('cashier','admin','web_sales')
$$;
revoke all on function commercial_private.resale_team() from public,anon,authenticated;

create function commercial_private.web_resale_search(p_kind text,p_search text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare term text:=lower(btrim(p_search)); target text;
begin
  if commercial_private.resale_team() is null then raise exception 'Acceso no autorizado.'; end if;
  if coalesce(length(term),0) not between 2 and 100 then return '[]'; end if;
  if p_kind='seller' then
    if term ~ '^[+0-9() .-]+$' then target:=commercial_private.pickup_phone(term); end if;
    return (select coalesce(jsonb_agg(r),'[]') from (
      select p.id,p.full_name as name,p.reseller_code as code
      from public.profiles p where p.role='reseller' and p.is_active and (
        strpos(translate(lower(p.full_name),'áéíóúü','aeiouu'),translate(term,'áéíóúü','aeiouu'))>0 or strpos(lower(p.reseller_code),term)>0
        or (target is not null and commercial_private.pickup_phone(p.phone)=target))
      order by (lower(p.reseller_code)=term) desc nulls last,p.full_name,p.id limit 15
    ) r);
  elsif p_kind='product' then
    return (select coalesce(jsonb_agg(r),'[]') from (
      select p.id,p.name,d.sku,p.main_image_url,p.wholesale_price as base,
        greatest(p.wholesale_price,p.suggested_price) as price,
        case when d.track_inventory then p.available_stock_quantity end as available
      from public.products p join public.product_admin_details d on d.product_id=p.id
      where p.internal_status='active' and d.publish_to_resellers and p.wholesale_price>0
        and (not d.track_inventory or p.available_stock_quantity>0)
        and strpos(translate(lower(concat_ws(' ',p.name,p.brand,p.model,d.sku,p.barcode)),'áéíóúü','aeiouu'),
          translate(term,'áéíóúü','aeiouu'))>0
      order by (term in (lower(d.sku),lower(p.barcode))) desc nulls last,p.name,p.id limit 15
    ) r);
  end if;
  raise exception 'Búsqueda inválida.';
end $$;

-- The default sales team can coordinate the pickup. A cashier can only list their own orders.
create function commercial_private.web_cashier_pickups(p_search text,p_offset integer) returns jsonb
language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(r),'[]') from (
    select s.sale_number,s.customer_name_snapshot as customer,s.customer_phone_snapshot as phone,
      s.total_collected as total,s.status,s.created_at,rev.full_name as reseller
    from commercial_private.web_pickups w join public.sales s on s.id=w.sale_id
    join public.profiles actor on actor.id=w.actor
    join public.profiles rev on rev.id=s.reseller_id
    where w.actor=auth.uid() and actor.role='cashier' and actor.is_active and s.sale_type='reseller'
      and (strpos(lower(concat_ws(' ',rev.full_name,rev.reseller_code,s.customer_name_snapshot,
        'PED-'||lpad(s.sale_number::text,greatest(6,length(s.sale_number::text)), '0'))),lower(btrim(coalesce(p_search,''))))>0
        or commercial_private.pickup_phone(s.customer_phone_snapshot)=commercial_private.pickup_phone(p_search))
    order by s.created_at desc,s.id limit 50 offset greatest(0,p_offset)
  ) r
$$;

create function commercial_private.web_create_resale(p_request uuid,p_name text,p_phone text,p_items jsonb,p_reseller uuid)
returns bigint language plpgsql security definer set search_path='' as $$
declare
  team_name text:=commercial_private.resale_team();
  sale public.sales%rowtype;
  saved commercial_private.web_pickups%rowtype;
  body jsonb; product record; commission numeric; item_id uuid; location_id uuid; n integer:=0;
begin
  if team_name is null then raise exception 'Acceso no autorizado.'; end if;
  if p_request is null or p_reseller is null or nullif(btrim(p_name),'') is null or length(p_name)>180
    or length(p_phone)>32 or p_phone !~ '^[+0-9() .-]+$' or commercial_private.pickup_phone(p_phone) is null
    then raise exception 'Revisá el revendedor, el nombre y el celular del cliente.'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or length(p_items::text)>30000 then raise exception 'Revisá los productos.'; end if;
  if jsonb_array_length(p_items) not between 1 and 100 then raise exception 'Revisá las cantidades del pedido.'; end if;
  body:=jsonb_build_array(btrim(p_name),btrim(p_phone),p_items,p_reseller);
  perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));
  select * into saved from commercial_private.web_pickups where request_id=p_request;
  if found then
    if saved.actor<>auth.uid() or saved.team<>team_name or saved.body<>body then raise exception 'La solicitud ya fue utilizada.'; end if;
    return (select s.sale_number from public.sales s where s.id=saved.sale_id);
  end if;
  perform 1 from public.profiles where id=p_reseller and role='reseller' and is_active for share;
  if not found then raise exception 'Elegí un revendedor activo.'; end if;
  if exists(select from jsonb_to_recordset(p_items) i(id uuid) group by i.id having count(*)>1)
    then raise exception 'Hay productos repetidos.'; end if;
  insert into public.sales(reseller_id,sale_type,register_origin,customer_name_snapshot,customer_phone_snapshot,
    product_name_snapshot,status,created_by,fulfillment_type,payment_timing,operation_date)
  values(p_reseller,'reseller','web',btrim(p_name),btrim(p_phone),'Retiro web','confirmed',auth.uid(),
    'pickup','on_delivery',(now() at time zone 'America/Asuncion')::date) returning * into sale;

  -- Validate quotes under row locks. Never accept cost or commission from the client.
  for product in
    select p.id,p.name,p.model,p.cost_price,p.wholesale_price,d.sku,d.track_inventory,
      p.available_stock_quantity,i.qty,i.price,i.base
    from jsonb_to_recordset(p_items) i(id uuid,qty integer,price numeric,base numeric)
    join public.products p on p.id=i.id join public.product_admin_details d on d.product_id=p.id
    where p.internal_status='active' and d.publish_to_resellers and p.wholesale_price>0
    order by p.id for update of p,d
  loop
    if product.qty is null or product.qty not between 1 and 9999 or product.base is distinct from product.wholesale_price
      or product.price is null or product.price<>trunc(product.price) or product.price<product.wholesale_price
      or product.price*product.qty>999999999999 or (product.track_inventory and coalesce(product.available_stock_quantity,0)<product.qty)
      then raise exception 'Revisá la base, el precio y el stock de %. Quitá el producto y volvé a agregarlo.',product.name; end if;
    n:=n+1;
    commission:=product.price-product.wholesale_price;
    insert into public.sale_items(sale_id,product_id,product_name_snapshot,product_model_snapshot,product_sku_snapshot,
      quantity,unit_sale_price,unit_cost_snapshot,unit_commission_snapshot,line_subtotal,line_cost_total,line_commission_total,sort_order,source_type)
    values(sale.id,product.id,product.name,product.model,product.sku,product.qty,product.price,coalesce(product.cost_price,0),commission,
      product.price*product.qty,coalesce(product.cost_price,0)*product.qty,commission*product.qty,n,'manual') returning id into item_id;
    if product.track_inventory then
      location_id:=coalesce(location_id,public.admin_default_inventory_location());
      insert into public.sale_stock_reservations(sale_id,sale_item_id,product_id,location_id,quantity,status)
      values(sale.id,item_id,product.id,location_id,product.qty,'active');
      perform public.recalculate_product_reserved_stock(product.id);
    end if;
  end loop;
  if n<>jsonb_array_length(p_items) then raise exception 'Un producto ya no está disponible para reventa.'; end if;
  perform public.recalculate_sale_from_items(sale.id);
  insert into commercial_private.web_pickups(request_id,sale_id,team,actor,body)
    values(p_request,sale.id,team_name,auth.uid(),body);
  return sale.sale_number;
end $$;

create function public.web_resale_search(p_kind text,p_search text) returns jsonb
language sql stable security invoker set search_path='' return commercial_private.web_resale_search(p_kind,p_search);
create function public.web_cashier_pickups(p_search text,p_offset integer) returns jsonb
language sql stable security invoker set search_path='' return commercial_private.web_cashier_pickups(p_search,p_offset);
create function public.web_create_resale(p_request uuid,p_name text,p_phone text,p_items jsonb,p_reseller uuid) returns bigint
language sql security invoker set search_path='' return commercial_private.web_create_resale(p_request,p_name,p_phone,p_items,p_reseller);

revoke all on function commercial_private.web_resale_search(text,text),commercial_private.web_cashier_pickups(text,integer),
  commercial_private.web_create_resale(uuid,text,text,jsonb,uuid),public.web_resale_search(text,text),
  public.web_cashier_pickups(text,integer),public.web_create_resale(uuid,text,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function commercial_private.web_resale_search(text,text),commercial_private.web_cashier_pickups(text,integer),
  commercial_private.web_create_resale(uuid,text,text,jsonb,uuid),public.web_resale_search(text,text),
  public.web_cashier_pickups(text,integer),public.web_create_resale(uuid,text,text,jsonb,uuid) to authenticated;
notify pgrst,'reload schema';
