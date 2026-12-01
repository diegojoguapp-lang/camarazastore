create function public.pos_find_with_photo(p_session uuid, p_channel text, p_term text, p_scan boolean default true)
returns table(product_id uuid, name text, code text, price numeric, available integer, main_image_url text)
language sql security definer set search_path = '' as $$
  select item.*, p.main_image_url
  from public.pos_find(p_session, p_channel, p_term, p_scan) item
  join public.products p on p.id = item.product_id
  order by item.name, item.product_id
$$;
revoke all on function public.pos_find_with_photo(uuid,text,text,boolean) from public, anon;
grant execute on function public.pos_find_with_photo(uuid,text,text,boolean) to authenticated;
alter table public.products add column draft_trade_price numeric(14,0) check (draft_trade_price > 0);
