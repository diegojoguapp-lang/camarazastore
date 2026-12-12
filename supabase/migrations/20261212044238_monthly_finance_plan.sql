-- Recurring amounts are effective from the selected month. Payments stay in the ledger.
create table public.finance_plan_items (
  item_key uuid not null,
  from_month date not null check (extract(day from from_month) = 1),
  revision uuid not null default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 100),
  amount bigint not null check (amount between 0 and 999999999999),
  due_from smallint check (due_from between 1 and 31),
  due_by smallint check (due_by between 1 and 31),
  primary key (item_key, from_month),
  check (due_from is null or (due_by is not null and due_from <= due_by))
);
create table public.finance_plan_links (
  kind text not null check (kind in ('expense','manual')),
  entry_id uuid not null,
  item_key uuid not null,
  item_from date not null,
  primary key (kind, entry_id),
  foreign key (item_key, item_from) references public.finance_plan_items(item_key, from_month)
);
create index finance_plan_links_item_idx on public.finance_plan_links(item_key,item_from);

alter table public.finance_plan_items enable row level security;
alter table public.finance_plan_links enable row level security;
revoke all on public.finance_plan_items, public.finance_plan_links from public, anon, authenticated;
grant select, insert, update on public.finance_plan_items to authenticated;
grant select, insert, update, delete on public.finance_plan_links to authenticated;
create policy finance_admin_items on public.finance_plan_items for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy finance_admin_links on public.finance_plan_links for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create function public.admin_save_finance_plan_item(
  p_month date, p_key uuid, p_revision uuid, p_name text, p_amount bigint, p_from smallint, p_by smallint
) returns void language plpgsql security invoker set search_path = '' as $$
declare v_revision uuid;
begin
  if not coalesce(public.is_admin(),false) then raise exception 'Se requiere acceso administrativo.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_key::text,0));
  select i.revision into v_revision from public.finance_plan_items i
    where i.item_key=p_key and i.from_month<=p_month order by i.from_month desc limit 1;
  if v_revision is distinct from p_revision then
    raise exception 'El compromiso cambió. Actualizá la página antes de volver a editar.' using errcode='40001';
  end if;
  insert into public.finance_plan_items(item_key,from_month,name,amount,due_from,due_by)
  values(p_key,p_month,btrim(p_name),p_amount,p_from,p_by)
  on conflict(item_key,from_month) do update set name=excluded.name,amount=excluded.amount,
    due_from=excluded.due_from,due_by=excluded.due_by,revision=gen_random_uuid();
end $$;

create function public.admin_monthly_finance_plan(p_month date)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_today date := (now() at time zone 'America/Asuncion')::date;
  v_next date := (p_month + interval '1 month')::date;
  v_start timestamptz := p_month::timestamp at time zone 'America/Asuncion';
  v_end timestamptz := least(v_next,v_today+1)::timestamp at time zone 'America/Asuncion';
  v_ref date := least(p_month,v_today+1);
  v_data jsonb;
begin
  if not coalesce(public.is_admin(),false) then raise exception 'Se requiere acceso administrativo.'; end if;
  if p_month is null or extract(day from p_month)<>1 then raise exception 'Seleccioná un mes válido.'; end if;
  with items as (
    select distinct on (i.item_key) i.* from public.finance_plan_items i
    where i.from_month<=p_month order by i.item_key,i.from_month desc
  ), sales_month as (
    select count(*) orders,coalesce(sum(s.total_collected),0) revenue,
      coalesce(sum(s.camaraza_net_profit),0) contribution from public.sales s
    where s.status='delivered_paid' and s.delivered_at>=v_start and s.delivered_at<v_end
  ), previous as (
    select coalesce(sum(s.total_collected),0) revenue,coalesce(sum(s.camaraza_net_profit),0) contribution
    from public.sales s where (select orders=0 from sales_month)
      and s.status='delivered_paid' and s.delivered_at>=(v_ref-30)::timestamp at time zone 'America/Asuncion'
      and s.delivered_at<v_ref::timestamp at time zone 'America/Asuncion'
  ), entries as (
    select 'expense'::text kind,e.id,e.description,e.expense_date as day,e.amount from public.expenses e
    where e.status='confirmed' and e.expense_date>=p_month and e.expense_date<least(v_next,v_today+1)
    union all
    select 'manual',m.id,m.description,(m.occurred_at at time zone 'America/Asuncion')::date,m.amount
    from public.financial_movements m where m.movement_type='manual_expense' and m.direction='expense'
      and not m.is_reversal and m.occurred_at>=v_start and m.occurred_at<v_end
      and not exists(select 1 from public.financial_movements r where r.reversed_movement_id=m.id)
  )
  select jsonb_build_object('today',v_today,'orders',s.orders,'revenue',s.revenue,'contribution',s.contribution,
    'reference_revenue',p.revenue,'reference_contribution',p.contribution,
    'items',coalesce((select jsonb_agg(to_jsonb(i) order by i.due_by nulls last,i.name,i.item_key) from items i),'[]'::jsonb),
    'entries',coalesce((select jsonb_agg(to_jsonb(e)||jsonb_build_object('item_key',l.item_key) order by e.day desc,e.kind,e.id)
      from entries e left join public.finance_plan_links l on l.kind=e.kind and l.entry_id=e.id),'[]'::jsonb))
  into v_data from sales_month s cross join previous p;
  return v_data;
end $$;

revoke all on function public.admin_monthly_finance_plan(date), public.admin_save_finance_plan_item(date,uuid,uuid,text,bigint,smallint,smallint) from public, anon, authenticated;
grant execute on function public.admin_monthly_finance_plan(date), public.admin_save_finance_plan_item(date,uuid,uuid,text,bigint,smallint,smallint) to authenticated;
notify pgrst,'reload schema';
