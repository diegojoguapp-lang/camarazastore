-- Preserve legitimate pickup sales whose customer exists only as a snapshot.
-- Existing linked-customer projection, ownership, active-profile checks,
-- filters, signature and grants remain unchanged. Never return a raw phone.
CREATE OR REPLACE FUNCTION public.get_my_sales(p_status text DEFAULT NULL::text, p_search text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date)
 RETURNS TABLE(sale_id uuid, product_name text, product_model text, quantity integer, status text, reseller_visible_notes text, product_sale_price numeric, delivery_charged numeric, total_collected numeric, reseller_commission numeric, ordered_at timestamp with time zone, delivered_at timestamp with time zone, created_at timestamp with time zone, delivery_city text, customer_name text, customer_phone_masked text, customer_city text, commission_paid boolean, commission_paid_at timestamp with time zone, items jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
begin
  if v_uid is null then
    raise exception 'Authenticated reseller session is required';
  end if;

  if not exists (
    select 1
    from public.profiles p
    where p.id = v_uid
      and p.role = 'reseller'
      and p.is_active = true
  ) then
    raise exception 'Active reseller profile is required';
  end if;

  return query
  select
    s.id as sale_id,
    s.product_name_snapshot as product_name,
    s.product_model_snapshot as product_model,
    s.quantity,
    s.status,
    s.reseller_visible_notes,
    s.product_sale_price,
    s.delivery_charged,
    s.total_collected,
    s.reseller_commission,
    s.ordered_at,
    s.delivered_at,
    s.created_at,
    s.delivery_city,
    coalesce(c.full_name, s.customer_name_snapshot) as customer_name,
    case
      when nullif(btrim(coalesce(c.phone, s.customer_phone_snapshot, '')), '') is null then null
      when length(public.normalize_customer_phone(coalesce(c.phone, s.customer_phone_snapshot))) <= 5 then '***'
      else left(public.normalize_customer_phone(coalesce(c.phone, s.customer_phone_snapshot)), 3) || '*****' || right(public.normalize_customer_phone(coalesce(c.phone, s.customer_phone_snapshot)), 2)
    end as customer_phone_masked,
    c.city as customer_city,
    coalesce(s.commission_paid, false) as commission_paid,
    s.commission_paid_at,
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'product_name', i.product_name_snapshot,
        'product_model', i.product_model_snapshot,
        'quantity', i.quantity,
        'unit_sale_price', i.unit_sale_price,
        'line_subtotal', i.line_subtotal,
        'line_commission_total', i.line_commission_total,
        'sort_order', i.sort_order
      ) order by i.sort_order asc, i.created_at asc, i.id asc)
      from public.sale_items i
      where i.sale_id = s.id
    ), '[]'::jsonb) as items
  from public.sales s
  left join public.customers c on c.id = s.customer_id
  where s.reseller_id = v_uid
    and s.sale_type = 'reseller'
    and (p_status is null or s.status = p_status)
    and (
      nullif(btrim(coalesce(p_search, '')), '') is null
      or s.product_name_snapshot ilike '%' || btrim(p_search) || '%'
      or exists (
        select 1 from public.sale_items i
        where i.sale_id = s.id
          and i.product_name_snapshot ilike '%' || btrim(p_search) || '%'
      )
    )
    and (p_date_from is null or (s.delivered_at at time zone 'America/Asuncion')::date >= p_date_from)
    and (p_date_to is null or (s.delivered_at at time zone 'America/Asuncion')::date <= p_date_to)
  order by s.created_at desc
  limit v_limit
  offset v_offset;
end;
$function$
