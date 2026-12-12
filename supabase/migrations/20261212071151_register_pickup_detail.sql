-- Reuse the same operator, open shift and pending-payment checks as the search.
-- A legacy sale without sale_items uses the same single line as its receipt.
create function commercial_private.register_pickup_detail(p_session uuid, p_order bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  detail jsonb;
begin
  select to_jsonb(summary) || jsonb_build_object(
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
  left join public.products legacy on legacy.id=s.product_id;
  if not found then raise exception 'El pedido ya no está disponible para retiro y cobro.'; end if;
  return detail;
end $$;

-- Keep the existing endpoint and signature. Only the selected pickup is returned.
create or replace function public.pos_lookup_order(p_session uuid, p_order bigint)
returns jsonb language sql security invoker set search_path = ''
return commercial_private.register_pickup_detail(p_session,p_order);

revoke all on function commercial_private.register_pickup_detail(uuid,bigint), public.pos_lookup_order(uuid,bigint) from public,anon;
grant execute on function commercial_private.register_pickup_detail(uuid,bigint), public.pos_lookup_order(uuid,bigint) to authenticated;
notify pgrst,'reload schema';
