-- Reuse the wholesale catalog's eligibility rules. Load just one description on demand.
create or replace function storefront.trade_product_description(p_product_id uuid)
returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(btrim(p.long_description, E' \n\r\t'), ''),
                  nullif(btrim(p.short_description, E' \n\r\t'), ''))
  from public.trade_catalog() c
  join public.products p on p.id = c.id
  where c.id = p_product_id and auth.uid() is not null
$$;

create or replace function public.trade_product_description(p_product_id uuid)
returns text
language sql stable security invoker set search_path = '' as $$
  select storefront.trade_product_description(p_product_id)
$$;

revoke all on function storefront.trade_product_description(uuid) from public, anon, authenticated;
revoke all on function public.trade_product_description(uuid) from public, anon, authenticated;
grant execute on function storefront.trade_product_description(uuid) to authenticated;
grant execute on function public.trade_product_description(uuid) to authenticated;
