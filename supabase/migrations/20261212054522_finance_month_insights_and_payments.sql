-- Only expenses created by the monthly checklist may be reversed by that checklist.
alter table public.finance_plan_links add column created_for_plan boolean not null default false;

create function public.guard_monthly_payment_link()
returns trigger language plpgsql security invoker set search_path='' as $$
declare k uuid;
begin
  for k in select distinct id from unnest(array[
    case when tg_op <> 'INSERT' then old.item_key end,
    case when tg_op <> 'DELETE' then new.item_key end
  ]) id where id is not null order by id loop
    perform pg_advisory_xact_lock(hashtextextended(k::text,0));
  end loop;
  if tg_op <> 'INSERT' and old.created_for_plan and exists
     (select 1 from public.expenses where id=old.entry_id and status='confirmed') then
    raise exception 'Corregí este pago desde el compromiso del mes.';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
create trigger guard_monthly_payment_link before insert or update or delete on public.finance_plan_links
for each row execute function public.guard_monthly_payment_link();
revoke all on function public.guard_monthly_payment_link() from public,anon,authenticated;

create function public.admin_set_monthly_payment(
  p_month date,p_key uuid,p_revision uuid,p_paid boolean,p_expected numeric,p_entries text[],
  p_account uuid,p_category uuid,p_day date
) returns void language plpgsql security invoker set search_path='' as $$
declare
  plan jsonb;
  item jsonb;
  ids text[];
  pending numeric;
  expense_id uuid;
  has_managed boolean;
  entry record;
begin
  if not coalesce(public.is_admin(),false) then raise exception 'Se requiere acceso administrativo.'; end if;
  if p_paid is null or p_key is null then raise exception 'Seleccioná un compromiso.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_key::text,0));
  plan:=public.admin_monthly_finance_plan(p_month);
  if p_month>(plan->>'today')::date then raise exception 'Este mes todavía no comenzó.'; end if;
  select j into item from jsonb_array_elements(plan->'items') j where (j->>'item_key')::uuid=p_key;
  if item is null or (item->>'revision')::uuid is distinct from p_revision then
    raise exception 'El compromiso cambió. Actualizá los datos.' using errcode='40001';
  end if;
  select greatest(0,(item->>'amount')::numeric-coalesce(sum((j->>'amount')::numeric),0)),
    coalesce(array_agg((j->>'kind')||':'||(j->>'id') order by j->>'kind',j->>'id'),'{}')
    into pending,ids from jsonb_array_elements(plan->'entries') j where (j->>'item_key')::uuid=p_key;
  if (p_paid and pending=0) or (not p_paid and cardinality(ids)=0) then return; end if;
  if pending is distinct from p_expected or ids is distinct from p_entries then
    raise exception 'Los pagos cambiaron. Actualizá los datos.' using errcode='40001';
  end if;
  if p_paid then
    if p_day is null or p_day<p_month or p_day >= (p_month+interval '1 month')::date or p_day>(plan->>'today')::date then
      raise exception 'La fecha de pago debe estar en el mes elegido y no superar hoy.';
    end if;
    expense_id:=public.admin_create_expense(p_category,p_account,item->>'name',pending,p_day,'Pago del plan mensual');
    insert into public.finance_plan_links(kind,entry_id,item_key,item_from,created_for_plan)
      values('expense',expense_id,p_key,(item->>'from_month')::date,true);
  else
    select exists(select 1 from public.finance_plan_links l where l.item_key=p_key and l.created_for_plan
      and (l.kind||':'||l.entry_id::text)=any(ids)) into has_managed;
    for entry in select l.* from public.finance_plan_links l where l.item_key=p_key
      and l.created_for_plan=has_managed and (l.kind||':'||l.entry_id::text)=any(ids) order by l.entry_id for update loop
      if entry.created_for_plan then
        perform public.admin_cancel_expense(entry.entry_id,'Corrección desde el plan mensual');
      end if;
      delete from public.finance_plan_links where kind=entry.kind and entry_id=entry.entry_id;
    end loop;
  end if;
end $$;

create function public.admin_finance_month_insights(p_month date)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  today_py date := (now() at time zone 'America/Asuncion')::date;
  period_start timestamptz := p_month::timestamp at time zone 'America/Asuncion';
  period_end timestamptz := least((p_month+interval '1 month')::date,today_py+1)::timestamp at time zone 'America/Asuncion';
  stock_start timestamptz := (today_py-29)::timestamp at time zone 'America/Asuncion';
  stock_end timestamptz := (today_py+1)::timestamp at time zone 'America/Asuncion';
  result jsonb;
begin
  if not coalesce(public.is_admin(),false) then raise exception 'Se requiere acceso administrativo.'; end if;
  if p_month is null or extract(day from p_month)<>1 then raise exception 'Seleccioná un mes válido.'; end if;
  with delivered as materialized (
    select s.id,s.product_id,s.product_name_snapshot,s.quantity,s.product_sale_price,s.camaraza_net_profit,
      s.delivered_at>=period_start and s.delivered_at<period_end as in_month,
      s.delivered_at>=stock_start and s.delivered_at<stock_end as recent
    from public.sales s where s.status='delivered_paid' and
      ((s.delivered_at>=period_start and s.delivered_at<period_end) or (s.delivered_at>=stock_start and s.delivered_at<stock_end))
  ), lines as (
    select i.product_id, i.product_name_snapshot as name,i.quantity,i.line_subtotal as gross,
      i.line_subtotal-i.line_cost_total-i.line_commission_total as profit,s.in_month,s.recent
    from delivered s join public.sale_items i on i.sale_id=s.id
    union all
    select s.product_id,s.product_name_snapshot,s.quantity,s.product_sale_price,s.camaraza_net_profit,s.in_month,s.recent
    from delivered s where not exists(select 1 from public.sale_items i where i.sale_id=s.id)
  ), totals as (
    select product_id,case when product_id is null then name end as historical_name,max(name) as name,
      coalesce(sum(quantity) filter(where in_month),0) units,coalesce(sum(profit) filter(where in_month),0) profit,
      coalesce(sum(gross) filter(where in_month),0) gross,coalesce(sum(quantity) filter(where recent),0) units30
    from lines group by product_id,case when product_id is null then name end
  ), product_rows as (
    select coalesce(p.id,t.product_id) id,coalesce(p.name,t.name,'Producto histórico') name,coalesce(t.units,0) units,
      coalesce(t.gross,0) gross,coalesce(t.profit,0) profit,coalesce(t.units30,0) units30,
      case when p.id is not null and coalesce(d.track_inventory,true) then p.available_stock_quantity end as stock,
      coalesce(p.internal_status='active' and not coalesce(d.inventory_hidden,false),false) as active
    from public.products p full join totals t on t.product_id=p.id left join public.product_admin_details d on d.product_id=p.id
    where t.units>0 or t.units30>0 or (p.internal_status='active' and not coalesce(d.inventory_hidden,false))
  ), activity as (
    select case when s.is_wholesale then 'Mayorista' when s.sale_type='reseller' then 'Reventa'
      when s.web_request_id is not null or s.register_origin='web' then 'Tienda web'
      when s.register_origin='counter' then 'Caja' else 'Venta directa' end channel,
      s.status,s.product_sale_price,s.camaraza_net_profit
    from public.sales s where (s.status='delivered_paid' and s.delivered_at>=period_start and s.delivered_at<period_end)
      or (s.status='returned' and s.returned_at>=period_start and s.returned_at<period_end)
  ), channels as (
    select channel,count(*) filter(where status='delivered_paid') orders,count(*) filter(where status='returned') returns,
      coalesce(sum(product_sale_price) filter(where status='delivered_paid'),0) gross,
      coalesce(sum(camaraza_net_profit) filter(where status='delivered_paid'),0) profit from activity group by channel
  ), drawers as (
    select account_id,max(account_total) total,sum(in_drawer) held,bool_or(not uses_float) legacy
    from public.admin_drawer_funds() group by account_id
  ), treasury as (
    select greatest(0,coalesce(sum(case when d.legacy then least(0,coalesce(d.total,a.current_balance))
      else coalesce(d.total,a.current_balance)-coalesce(d.held,0) end),0)) available
    from public.get_financial_account_balances() a left join drawers d on d.account_id=a.id where a.is_active
  )
  select jsonb_build_object('today',today_py,'products',coalesce((select jsonb_agg(to_jsonb(p) order by p.name,p.id) from product_rows p),'[]'),
    'channels',coalesce((select jsonb_agg(to_jsonb(c) order by c.profit desc,c.channel) from channels c),'[]'),
    'treasury',(select available from treasury),
    'managed',coalesce((select jsonb_agg(l.entry_id) from public.finance_plan_links l join public.expenses e on e.id=l.entry_id
      where l.created_for_plan and e.status='confirmed' and e.expense_date>=p_month and e.expense_date<(p_month+interval '1 month')::date),'[]'))
  into result;
  return result;
end $$;
revoke all on function public.admin_finance_month_insights(date),public.admin_set_monthly_payment(date,uuid,uuid,boolean,numeric,text[],uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.admin_finance_month_insights(date),public.admin_set_monthly_payment(date,uuid,uuid,boolean,numeric,text[],uuid,uuid,date) to authenticated;
notify pgrst,'reload schema';
