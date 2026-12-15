-- Read-only, one snapshot for the directory, the sales totals and the time series.
create function public.admin_reseller_statistics(p_period text default 'month')
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  zone_name constant text := 'America/Asuncion';
  today date := (now() at time zone zone_name)::date;
  monday date := date_trunc('week', today::timestamp)::date;
  month_start date := date_trunc('month', today::timestamp)::date;
  first_day date;
  last_day date := today;
  result jsonb;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Solo administradores activos.' using errcode = '42501';
  end if;
  case p_period
    when 'history' then
      select coalesce((min(delivered_at) at time zone zone_name)::date, today) into first_day
      from public.sales where sale_type = 'reseller' and not coalesce(is_wholesale, false)
        and status = 'delivered_paid' and delivered_at < (today + 1)::timestamp at time zone zone_name;
    when 'today' then first_day := today;
    when 'week' then first_day := monday;
    when 'month' then first_day := month_start;
    when 'lastWeek' then first_day := monday - 7; last_day := monday - 1;
    when 'lastMonth' then first_day := (month_start - interval '1 month')::date; last_day := month_start - 1;
    else raise exception 'Período desconocido.' using errcode = '22023';
  end case;

  with eligible as materialized (
    -- Match the delivery date and channel in get_admin_business_report.
    select s.id, s.reseller_id, s.delivered_at at time zone zone_name as delivered_local,
      s.quantity, s.total_collected, s.delivery_charged, s.product_cost,
      s.reseller_commission, s.camaraza_net_profit
    from public.sales s
    where s.sale_type = 'reseller' and not coalesce(s.is_wholesale, false)
      and s.status = 'delivered_paid'
      and s.delivered_at >= first_day::timestamp at time zone zone_name
      and s.delivered_at < (last_day + 1)::timestamp at time zone zone_name
  ), units as (
    -- Count pieces on all lines, without multiplying order-level amounts by the line count.
    select i.sale_id, sum(i.quantity) as qty
    from public.sale_items i join eligible e on e.id = i.sale_id group by i.sale_id
  ), performance as (
    select e.reseller_id, count(*) as orders, sum(coalesce(u.qty, e.quantity)) as units,
      sum(e.total_collected) as gross, sum(e.delivery_charged) as shipping, sum(e.product_cost) as cost,
      sum(e.reseller_commission) as earned, sum(e.camaraza_net_profit) as net
    from eligible e left join units u on u.sale_id = e.id
    group by e.reseller_id
  ), history as (
    -- Preserve the independent lifetime fields from the original directory.
    select s.reseller_id, max(s.created_at) as last_sale_at,
      sum(s.reseller_commission) filter (where s.status = 'delivered_paid' and not s.commission_paid) as pending
    from public.sales s where s.sale_type = 'reseller' and not coalesce(s.is_wholesale, false)
    group by s.reseller_id
  ), directory as (
    select coalesce(p.id, v.reseller_id) as id, p.id is not null as registered,
      p.full_name, p.reseller_code, p.phone, p.email, p.city, p.is_active,
      h.last_sale_at, coalesce(h.pending, 0) as pending,
      coalesce(v.orders, 0) as orders, coalesce(v.units, 0) as units,
      coalesce(v.gross, 0) as gross, coalesce(v.shipping, 0) as shipping, coalesce(v.cost, 0) as cost,
      coalesce(v.earned, 0) as earned, coalesce(v.net, 0) as net
    from (select id, full_name, reseller_code, phone, email, city, is_active from public.profiles where role = 'reseller') p
    full join performance v on v.reseller_id = p.id
    left join history h on h.reseller_id = p.id
  ), trend as (
    select case when p_period = 'history' then
                  (extract(year from delivered_local)::int - extract(year from first_day)::int) * 12
                    + extract(month from delivered_local)::int - extract(month from first_day)::int
                when first_day = last_day then extract(hour from delivered_local)::int
                else delivered_local::date - first_day end as bucket,
           sum(total_collected) as amount
    from eligible group by 1
  )
  select jsonb_build_object(
    'first', first_day, 'last', last_day,
    'rows', coalesce((select jsonb_agg(to_jsonb(d) order by d.gross desc, d.id) from directory d), '[]'::jsonb),
    'trend', coalesce((select jsonb_object_agg(bucket, amount) from trend), '{}'::jsonb)
  ) into result;
  return result;
end $$;

revoke all on function public.admin_reseller_statistics(text) from public, anon, authenticated;
grant execute on function public.admin_reseller_statistics(text) to authenticated;
