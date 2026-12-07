-- Staff can reprint their own tickets. Administration can also look up a single
-- archived ticket from a sale, including tickets issued by a former cashier.
create or replace function public.pos_receipts(p_number bigint default null)
returns setof jsonb
language sql stable security definer set search_path = ''
as $$
  select r.ticket || jsonb_build_object('client_code', coalesce(r.ticket->>'client_code',
    case when s.sale_type = 'reseller' then 'RE' when s.is_wholesale then 'MA' else 'MI' end))
  from commercial_private.register_receipts r
  join public.sales s on s.id = r.sale_id
  where (p_number is null or s.sale_number = p_number)
    and ((r.cashier_id = (select auth.uid()) and exists (
      select 1 from public.profiles p
      where p.id = (select auth.uid()) and p.is_active and p.role in ('admin','cashier')
    )) or (p_number is not null and (select public.is_admin())))
  order by r.created_at desc
  limit 20
$$;
revoke all on function public.pos_receipts(bigint) from public, anon;
grant execute on function public.pos_receipts(bigint) to authenticated;
