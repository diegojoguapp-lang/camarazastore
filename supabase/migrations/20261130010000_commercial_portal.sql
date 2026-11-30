set local lock_timeout='4s';
set local statement_timeout='60s';

alter table public.profiles drop constraint profiles_role_check,
 add constraint profiles_role_check check (role in ('admin','reseller','wholesaler','cashier')),
 add column cash_account_id uuid references public.financial_accounts(id);
alter table public.products add column trade_price numeric(14,0) check (trade_price > 0);
create schema commercial_private;
revoke all on schema commercial_private from public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_reseller_catalog()
 RETURNS TABLE(id uuid, name text, slug text, brand text, model text, category text, internal_status text, public_stock_status text, wholesale_price numeric, suggested_price numeric, main_image_url text, is_featured boolean, sort_priority integer, created_at timestamp with time zone, available_stock_quantity integer, track_inventory boolean, stock_label text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    p.id,
    p.name,
    p.slug,
    p.brand,
    p.model,
    p.category,
    p.internal_status,
    p.public_stock_status,
    p.wholesale_price,
    p.suggested_price,
    p.main_image_url,
    coalesce(p.is_featured, false) as is_featured,
    coalesce(p.sort_priority, 0) as sort_priority,
    p.created_at,
    greatest(coalesce(p.available_stock_quantity, coalesce(p.stock_quantity, 0) - coalesce(p.reserved_stock_quantity, 0)), 0)::integer as available_stock_quantity,
    coalesce(d.track_inventory, true) as track_inventory,
    case
      when coalesce(d.track_inventory, true) = false then 'Disponible'
      else greatest(coalesce(p.available_stock_quantity, coalesce(p.stock_quantity, 0) - coalesce(p.reserved_stock_quantity, 0)), 0)::text || ' disponibles'
    end as stock_label
  from public.products p
  join public.product_admin_details d on d.product_id = p.id
  where p.internal_status = 'active'
    and d.publish_to_resellers = true
    and exists (select 1 from public.profiles u where u.id=auth.uid() and u.is_active and u.role in ('admin','reseller'))
    and (
      coalesce(d.track_inventory, true) = false
      or greatest(coalesce(p.available_stock_quantity, coalesce(p.stock_quantity, 0) - coalesce(p.reserved_stock_quantity, 0)), 0) > 0
    )
  order by coalesce(p.sort_priority, 0) desc, p.created_at desc;
$function$;
revoke all on function public.get_reseller_catalog() from public, anon;
grant execute on function public.get_reseller_catalog() to authenticated;

CREATE OR REPLACE FUNCTION public.get_reseller_product(p_slug text)
 RETURNS TABLE(id uuid, name text, slug text, brand text, model text, category text, internal_status text, public_stock_status text, wholesale_price numeric, suggested_price numeric, delivery_time text, delivery_included boolean, delivery_note text, warranty text, return_policy text, long_description text, reseller_group_text text, custom_whatsapp_message text, drive_link text, video_url text, main_image_url text, images jsonb, is_featured boolean, sort_priority integer, created_at timestamp with time zone, available_stock_quantity integer, track_inventory boolean, stock_label text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    p.id,
    p.name,
    p.slug,
    p.brand,
    p.model,
    p.category,
    p.internal_status,
    p.public_stock_status,
    p.wholesale_price,
    p.suggested_price,
    p.delivery_time,
    coalesce(p.delivery_included, false) as delivery_included,
    p.delivery_note,
    p.warranty,
    p.return_policy,
    p.long_description,
    p.reseller_group_text,
    p.custom_whatsapp_message,
    p.drive_link,
    p.video_url,
    p.main_image_url,
    coalesce((
      select jsonb_agg(jsonb_build_object('id', pi.id, 'image_url', pi.image_url, 'sort_order', pi.sort_order) order by pi.sort_order asc, pi.created_at asc)
      from public.product_images pi
      where pi.product_id = p.id
    ), '[]'::jsonb) as images,
    coalesce(p.is_featured, false) as is_featured,
    coalesce(p.sort_priority, 0) as sort_priority,
    p.created_at,
    greatest(coalesce(p.available_stock_quantity, coalesce(p.stock_quantity, 0) - coalesce(p.reserved_stock_quantity, 0)), 0)::integer as available_stock_quantity,
    coalesce(d.track_inventory, true) as track_inventory,
    case
      when coalesce(d.track_inventory, true) = false then 'Disponible'
      else greatest(coalesce(p.available_stock_quantity, coalesce(p.stock_quantity, 0) - coalesce(p.reserved_stock_quantity, 0)), 0)::text || ' disponibles'
    end as stock_label
  from public.products p
  join public.product_admin_details d on d.product_id = p.id
  where p.slug = p_slug
    and p.internal_status = 'active'
    and d.publish_to_resellers = true
    and exists (select 1 from public.profiles u where u.id=auth.uid() and u.is_active and u.role in ('admin','reseller'))
    and (
      coalesce(d.track_inventory, true) = false
      or greatest(coalesce(p.available_stock_quantity, coalesce(p.stock_quantity, 0) - coalesce(p.reserved_stock_quantity, 0)), 0) > 0
    )
  limit 1;
$function$;
revoke all on function public.get_reseller_product(text) from public, anon;
grant execute on function public.get_reseller_product(text) to authenticated;

create function public.trade_catalog() returns table (id uuid,name text,main_image_url text,price numeric,available integer)
language sql stable security definer set search_path='' as $$
 select p.id,p.name,p.main_image_url,p.trade_price,p.available_stock_quantity
 from public.products p where p.internal_status='active' and p.trade_price is not null
 and exists(select 1 from public.profiles u where u.id=auth.uid() and u.role in ('wholesaler','admin') and u.is_active)
 order by p.sort_priority desc nulls last,p.name
$$;
revoke all on function public.trade_catalog() from public,anon;
grant execute on function public.trade_catalog() to authenticated;

CREATE OR REPLACE FUNCTION commercial_private.admin_consume_sale_stock(p_sale_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_item record;
  v_product public.products%rowtype;
  v_location_id uuid;
  v_reservation_id uuid;
begin

  v_location_id := public.admin_default_inventory_location();

  for v_item in
    select i.id, i.product_id, i.quantity, i.unit_cost_snapshot
    from public.sale_items i
    join public.product_admin_details d on d.product_id = i.product_id
    where i.sale_id = p_sale_id
      and coalesce(d.track_inventory, true) = true
    order by i.sort_order asc, i.id asc
  loop
    select r.id
    into v_reservation_id
    from public.sale_stock_reservations r
    where r.sale_item_id = v_item.id
      and r.status = 'active'
      and r.quantity = v_item.quantity
    for update;

    if v_reservation_id is null then
      raise exception 'La venta debe tener stock reservado antes de entregarse.';
    end if;

    select *
    into v_product
    from public.products p
    where p.id = v_item.product_id
    for update;

    if coalesce(v_product.stock_quantity, 0) < v_item.quantity then
      raise exception 'Stock fisico insuficiente para entregar la venta.';
    end if;

    insert into public.inventory_movements (
      product_id,
      location_id,
      movement_type,
      quantity_delta,
      stock_before,
      stock_after,
      unit_cost_snapshot,
      reason,
      notes,
      source_type,
      source_id,
      created_by
    )
    values (
      v_item.product_id,
      v_location_id,
      'sale_delivery',
      -v_item.quantity,
      coalesce(v_product.stock_quantity, 0),
      coalesce(v_product.stock_quantity, 0) - v_item.quantity,
      v_item.unit_cost_snapshot,
      'Entrega de venta',
      'Movimiento automatico al marcar venta como entregada y cobrada',
      'sale_item',
      v_item.id,
      auth.uid()
    )
    on conflict (source_type, source_id, movement_type)
    where source_type = 'sale_item'
      and source_id is not null
      and movement_type in ('sale_delivery', 'sale_return')
    do nothing;

    update public.sale_stock_reservations
    set status = 'consumed',
        consumed_at = now(),
        updated_at = now()
    where id = v_reservation_id;

    perform public.recalculate_product_reserved_stock(v_item.product_id);

    update public.products
    set stock_quantity = coalesce(stock_quantity, 0) - v_item.quantity,
        updated_at = now()
    where id = v_item.product_id;

  end loop;
end;
$function$;
revoke all on function commercial_private.admin_consume_sale_stock(uuid) from public, anon, authenticated;
CREATE OR REPLACE FUNCTION public.admin_consume_sale_stock(p_sale_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
as $$
begin
 if not public.is_admin() then raise exception 'Solo administradores activos.'; end if;
 perform commercial_private.admin_consume_sale_stock(p_sale_id);
end; $$;

CREATE OR REPLACE FUNCTION commercial_private.admin_create_sale_income(p_sale_id uuid, p_financial_account_id uuid, p_payment_method text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sale public.sales%rowtype;
  v_movement_id uuid;
begin
  if p_financial_account_id is null then
    raise exception 'Selecciona la cuenta financiera donde ingreso el cobro.';
  end if;
  if p_payment_method not in ('cash', 'transfer', 'qr', 'card', 'other') then
    raise exception 'Selecciona un metodo de pago valido.';
  end if;
  if not exists (select 1 from public.financial_accounts a where a.id = p_financial_account_id and a.is_active = true) then
    raise exception 'Financial account not found or inactive';
  end if;

  select * into v_sale from public.sales where id = p_sale_id for update;
  if v_sale.id is null then
    raise exception 'Sale not found';
  end if;
  if v_sale.status <> 'delivered_paid' then
    raise exception 'Sale income can be registered only after delivered_paid';
  end if;
  if coalesce(v_sale.total_collected, 0) <= 0 then
    raise exception 'Sale total_collected must be greater than zero';
  end if;

  insert into public.financial_movements (
    account_id, movement_type, direction, amount, description, source_type, source_id, occurred_at, created_by
  )
  values (
    p_financial_account_id,
    'sale_income',
    'income',
    v_sale.total_collected,
    'Cobro venta ' || p_sale_id::text,
    'sale',
    p_sale_id,
    coalesce(v_sale.delivered_at, now()),
    auth.uid()
  )
  on conflict (source_type, source_id, movement_type)
  where source_id is not null
    and movement_type in ('opening_balance', 'sale_income', 'commission_payment', 'expense', 'purchase_payment')
    and is_reversal = false
  do update set description = excluded.description
  returning id into v_movement_id;

  update public.sales
  set financial_account_id = p_financial_account_id,
      financial_income_movement_id = v_movement_id,
      payment_method = p_payment_method,
      updated_at = now()
  where id = p_sale_id;

  return v_movement_id;
end;
$function$;
revoke all on function commercial_private.admin_create_sale_income(uuid,uuid,text) from public, anon, authenticated;
CREATE OR REPLACE FUNCTION public.admin_create_sale_income(p_sale_id uuid, p_financial_account_id uuid, p_payment_method text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
as $$
begin
 if not public.is_admin() then raise exception 'Solo administradores activos.'; end if;
 return commercial_private.admin_create_sale_income(p_sale_id,p_financial_account_id,p_payment_method);
end; $$;

create function public.cashier_register(p_action text default 'view',p_session uuid default null,p_amount numeric default null,p_note text default null,p_order bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 account uuid;
 account_name text;
 turn public.cash_sessions%rowtype;
 sale public.sales%rowtype;
 expected numeric;
 paid numeric;
begin
 select a.id,a.name into account,account_name
 from public.profiles p join public.financial_accounts a on a.id=p.cash_account_id
 where p.id=actor and p.is_active and p.role='cashier' and a.is_active and a.is_cash_account
 for update of a;
 if account is null then raise exception 'Se requiere un cajero activo con caja asignada.'; end if;
 select * into turn from public.cash_sessions where financial_account_id=account and status='open' for update;
 if p_action='view' then
   if turn.id is null then return jsonb_build_object('account',account_name,'state','closed'); end if;
   if turn.opened_by is distinct from actor then return jsonb_build_object('account',account_name,'state','busy'); end if;
 elsif p_action='open' then
   if p_session is null or p_amount is null or p_amount<0 or p_amount<>trunc(p_amount) then raise exception 'Ingresá el fondo inicial.'; end if;
   if turn.id=p_session and turn.opened_by=actor then return jsonb_build_object('ok',true); end if;
   if turn.id is not null then raise exception 'Esta caja ya está abierta.'; end if;
   select a.initial_balance + coalesce(sum(case when m.direction='income' then m.amount else -m.amount end),0)
   into expected from public.financial_accounts a left join public.financial_movements m on m.account_id=a.id and m.movement_type<>'opening_balance'
   where a.id=account group by a.id;
   insert into public.cash_sessions(id,financial_account_id,opening_expected_balance,opening_counted_balance,opening_difference,status,opened_by)
   values(p_session,account,expected,p_amount,p_amount-expected,'open',actor);
   return jsonb_build_object('ok',true);
 else
   if turn.id is null or p_session is distinct from turn.id or turn.opened_by is distinct from actor then raise exception 'El turno ya no está abierto para este cajero.'; end if;
 end if;
 select coalesce(sum(case when direction='income' then amount else -amount end),0) into paid
 from public.financial_movements where account_id=account and created_at>=turn.opened_at and movement_type<>'opening_balance';
 expected:=turn.opening_counted_balance+paid;
 if p_action='view' then return jsonb_build_object('account',account_name,'state','open','id',turn.id,'opening',turn.opening_counted_balance,'net',paid,'expected',expected); end if;
 if p_action='close' then
   if p_amount is null or p_amount<0 or p_amount<>trunc(p_amount) then raise exception 'Ingresá el efectivo contado.'; end if;
   if expected<>p_amount and nullif(btrim(p_note),'') is null then raise exception 'Indicá el motivo de la diferencia.'; end if;
   update public.cash_sessions set closed_at=now(),closed_by=actor,status='closed',closing_expected_balance=expected,
     closing_counted_balance=p_amount,closing_difference=p_amount-expected,notes=nullif(btrim(p_note),'') where id=turn.id;
   return jsonb_build_object('ok',true);
 end if;
 if p_action not in ('lookup','collect') or p_action is null then raise exception 'Acción inválida.'; end if;
 select * into sale from public.sales s where s.sale_number=p_order and s.fulfillment_type='pickup' for update;
 if sale.id is null or sale.status not in ('confirmed','preparing') or sale.financial_income_movement_id is not null then
   raise exception 'Pedido no disponible para cobro y retiro.'; end if;
 if p_action='lookup' then return jsonb_build_object('number',sale.sale_number,'amount',sale.total_collected,'product',sale.product_name_snapshot); end if;
 if sale.total_collected is distinct from p_amount or p_amount<=0 then raise exception 'Verificá el importe actualizado.'; end if;
 perform commercial_private.admin_consume_sale_stock(sale.id);
 update public.sales set status='delivered_paid',updated_at=now() where id=sale.id;
 perform commercial_private.admin_create_sale_income(sale.id,account,'cash');
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.cashier_register(text,uuid,numeric,text,bigint) from public,anon;
grant execute on function public.cashier_register(text,uuid,numeric,text,bigint) to authenticated;
notify pgrst,'reload schema';
