-- Compare complete phone numbers, accepting local and international PY notation.
create function commercial_private.pickup_phone(value text) returns text
language sql immutable strict set search_path = '' as $$
  select case when digits ~ '^09[0-9]{8}$' then '595' || substr(digits,2)
              when digits ~ '^9[0-9]{8}$' then '595' || digits
              when digits ~ '^[1-9][0-9]{7,14}$' then digits end
  from (select regexp_replace(regexp_replace(value,'[^0-9]','','g'),'^00','') as digits) d
$$;
revoke all on function commercial_private.pickup_phone(text) from public,anon,authenticated;

create function public.pos_find_pickups(p_session uuid, p_term text, p_mode text)
returns table(number bigint, amount numeric, product text, customer text, ordered timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  term text := btrim(p_term);
  target_phone text;
  order_number bigint;
begin
  if (select t.shift_status from commercial_private.pos_operator_turn(p_session) t) is distinct from 'open' then
    raise exception 'Abrí tu turno de caja.';
  end if;
  if p_mode = 'phone' and length(term) <= 32 and term ~ '^[+0-9() .-]+$' then
    target_phone := commercial_private.pickup_phone(term);
    if target_phone is null then raise exception 'Ingresá el número de celular completo.'; end if;
  elsif p_mode = 'order' and term ~* '^(PED-?)?[0-9]{1,16}$' then
    order_number := regexp_replace(term,'^PED-?','','i')::bigint;
  else
    raise exception 'Revisá el número de pedido o celular.';
  end if;
  return query
    select s.sale_number::bigint,s.total_collected::numeric,s.product_name_snapshot::text,
           coalesce(nullif(s.customer_name_snapshot,''),c.full_name)::text,s.created_at
    from public.sales s left join public.customers c on c.id=s.customer_id
    where s.fulfillment_type='pickup' and s.status in ('confirmed','preparing')
      and s.financial_income_movement_id is null and coalesce(s.amount_received,0)=0
      and s.payment_timing is distinct from 'prepaid'
      and (s.sale_number=order_number or (target_phone is not null and
        commercial_private.pickup_phone(coalesce(nullif(s.customer_phone_snapshot,''),c.phone))=target_phone))
    order by s.created_at desc,s.sale_number desc;
end $$;
revoke all on function public.pos_find_pickups(uuid,text,text) from public,anon,authenticated;
grant execute on function public.pos_find_pickups(uuid,text,text) to authenticated;

create view public.admin_movement_details with (security_invoker=true) as
select m.*, jsonb_build_object('id',a.id,'name',a.name,'account_type',a.account_type) as account,
  s.sale_number,s.created_at as order_created_at,creator.full_name as order_creator,
  operator.full_name as movement_operator
from public.financial_movements m
left join public.financial_accounts a on a.id=m.account_id
left join public.sales s on s.id=m.source_id and m.source_type in ('sale','pos_split')
left join public.profiles creator on creator.id=s.created_by
left join public.profiles operator on operator.id=m.created_by
where public.is_admin();
revoke all on public.admin_movement_details from public,anon,authenticated;
grant select on public.admin_movement_details to authenticated;
alter table public.profiles drop constraint profiles_role_check,
  add constraint profiles_role_check check (role in ('admin','cashier','web_sales','wholesaler','reseller'));

-- Store the team with the order. Moving an employee doesn't move historical orders.
create table commercial_private.web_pickups (
  request_id uuid primary key, sale_id uuid unique not null references public.sales(id),
  team text not null, actor uuid not null references public.profiles(id), body jsonb not null
);
revoke all on commercial_private.web_pickups from public, anon, authenticated;

create function commercial_private.web_sales_access() returns table(team text, administrator boolean)
language sql stable set search_path='' as $$
  select case when p.role='admin' then 'ventas web' else nullif(lower(btrim(u.raw_app_meta_data->>'sales_team')),'') end,
    p.role='admin'
  from public.profiles p join auth.users u on u.id=p.id
  where p.id=auth.uid() and p.is_active and p.role in ('admin','web_sales')
$$;
revoke all on function commercial_private.web_sales_access() from public,anon,authenticated;

create function public.web_pickup_orders(p_search text default '',p_offset integer default 0)
returns table(sale_number bigint,customer text,phone text,total numeric,status text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
  select s.sale_number::bigint,s.customer_name_snapshot,s.customer_phone_snapshot,s.total_collected,
    s.status,s.created_at from commercial_private.web_sales_access() a
  join commercial_private.web_pickups w on (a.administrator or w.team=a.team)
  join public.sales s on s.id=w.sale_id
  where length(btrim(coalesce(p_search,'')))=0 or
    strpos(lower(concat_ws(' ',s.customer_name_snapshot,'PED-'||lpad(s.sale_number::text,greatest(6,length(s.sale_number::text)), '0'))),lower(btrim(p_search)))>0 or
    commercial_private.pickup_phone(s.customer_phone_snapshot)=commercial_private.pickup_phone(p_search)
  order by s.created_at desc,s.id limit 50 offset greatest(0,p_offset)
$$;

create function public.web_create_pickup(p_request uuid,p_name text,p_phone text,p_items jsonb)
returns bigint language plpgsql security definer set search_path='' as $$
declare
  team_name text; sale public.sales%rowtype; product record; saved commercial_private.web_pickups%rowtype;
  body jsonb; item_id uuid; location_id uuid; n integer:=0;
begin
  select a.team into team_name from commercial_private.web_sales_access() a;
  if team_name is null then raise exception 'Se requiere acceso activo a Ventas web.'; end if;
  if p_request is null or nullif(btrim(p_name),'') is null or length(p_name)>180
    or nullif(btrim(p_phone),'') is null or length(p_phone)>32 or p_phone !~ '^[+0-9() .-]+$'
    or commercial_private.pickup_phone(p_phone) is null then raise exception 'Revisá el nombre y celular del cliente.'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or length(p_items::text)>30000 then raise exception 'Revisá los productos.'; end if;
  if jsonb_array_length(p_items) not between 1 and 100 or exists(select 1 from jsonb_array_elements(p_items) i group by i->>'id' having count(*)>1)
    then raise exception 'Revisá las líneas del pedido.'; end if;
  body:=jsonb_build_array(btrim(p_name),btrim(p_phone),p_items);
  perform pg_advisory_xact_lock(hashtextextended(p_request::text,0));
  select * into saved from commercial_private.web_pickups where request_id=p_request;
  if found then
    if saved.actor<>auth.uid() or saved.team<>team_name or saved.body<>body then raise exception 'La solicitud ya fue utilizada.'; end if;
    return (select s.sale_number from public.sales s where s.id=saved.sale_id);
  end if;
  insert into public.sales(sale_type,register_origin,customer_name_snapshot,customer_phone_snapshot,product_name_snapshot,
    status,created_by,fulfillment_type,payment_timing,operation_date)
  values('direct','web',btrim(p_name),btrim(p_phone),'Retiro web','confirmed',auth.uid(),'pickup','on_delivery',
    (now() at time zone 'America/Asuncion')::date) returning * into sale;
  for product in
    select p.id,p.name,p.model,p.cost_price,d.sku,d.retail_price,d.track_inventory,
      p.available_stock_quantity,i.qty,i.price from jsonb_to_recordset(p_items) i(id uuid,qty integer,price numeric)
    join public.products p on p.id=i.id join public.product_admin_details d on d.product_id=p.id
    where p.internal_status='active' and d.publish_to_retail order by p.id for update of p,d
  loop
    if product.qty is null or product.qty not between 1 and 9999 or product.retail_price is null or
      product.retail_price<=0 or product.price is distinct from product.retail_price or
      (product.track_inventory and coalesce(product.available_stock_quantity,0)<product.qty)
      then raise exception 'Cambió el precio o el stock de %. Revisá el pedido.',product.name; end if;
    n:=n+1;
    insert into public.sale_items(sale_id,product_id,product_name_snapshot,product_model_snapshot,product_sku_snapshot,
      quantity,unit_sale_price,unit_cost_snapshot,unit_commission_snapshot,line_subtotal,line_cost_total,line_commission_total,sort_order,source_type)
    values(sale.id,product.id,product.name,product.model,product.sku,product.qty,product.price,coalesce(product.cost_price,0),0,
      product.price*product.qty,coalesce(product.cost_price,0)*product.qty,0,n,'manual') returning id into item_id;
    if product.track_inventory then
      location_id:=coalesce(location_id,public.admin_default_inventory_location());
      insert into public.sale_stock_reservations(sale_id,sale_item_id,product_id,location_id,quantity,status)
      values(sale.id,item_id,product.id,location_id,product.qty,'active');
      perform public.recalculate_product_reserved_stock(product.id);
    end if;
  end loop;
  if n<>jsonb_array_length(p_items) then raise exception 'Hay productos que ya no están disponibles.'; end if;
  perform public.recalculate_sale_from_items(sale.id);
  insert into commercial_private.web_pickups values(p_request,sale.id,team_name,auth.uid(),body);
  return sale.sale_number;
end $$;
revoke all on function public.web_pickup_orders(text,integer),public.web_create_pickup(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.web_pickup_orders(text,integer),public.web_create_pickup(uuid,text,text,jsonb) to authenticated;
notify pgrst,'reload schema';
