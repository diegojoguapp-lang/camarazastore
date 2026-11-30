-- Staging QA: consume this sale's reservation before reducing physical stock.
-- CREATE OR REPLACE preserves the existing owner, signature and grants.
-- No permissions, inventory constraints or financial policies change.
CREATE OR REPLACE FUNCTION public.admin_consume_sale_stock(p_sale_id uuid)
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
  if not public.is_admin() then
    raise exception 'Only active admins can consume stock';
  end if;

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

    -- Keep the physical >= reserved invariant true at every statement.
    -- The product row remains locked until commit, so another delivery or
    -- reservation cannot observe/use the temporarily released units.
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
$function$
