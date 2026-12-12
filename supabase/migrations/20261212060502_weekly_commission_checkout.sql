-- A sale remains unique to one settlement. A reseller can receive another
-- settlement for previously unpaid sales after the first one was paid.
create unique index commission_payments_one_pending_per_reseller
  on public.commission_payments (batch_id,reseller_id) where status='pending';
drop index public.commission_payments_active_reseller_unique;

create or replace function public.recalculate_commission_batch_status(p_batch_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  b public.commission_batches%rowtype;
  next_status text;
begin
  select * into b from public.commission_batches where id=p_batch_id for update;
  if b.id is null or b.status='cancelled' then return; end if;
  select case when count(*)=0 then 'draft'
    when bool_and(status='paid') and not exists (
      select from public.sales s join public.profiles p on p.id=s.reseller_id and p.role='reseller'
      where s.sale_type='reseller' and s.status='delivered_paid' and not s.commission_paid
        and s.reseller_commission>0
        and s.delivered_at >= b.period_start::timestamp at time zone 'America/Asuncion'
        and s.delivered_at < (b.period_end+1)::timestamp at time zone 'America/Asuncion'
        and not exists (select from public.commission_payment_items i join public.commission_payments cp on cp.id=i.payment_id
          where i.sale_id=s.id and cp.status<>'cancelled')
    ) then 'paid' else 'ready' end into next_status
  from public.commission_payments where batch_id=p_batch_id and status<>'cancelled';
  if next_status<>b.status then
    update public.commission_batches set status=next_status,updated_at=now() where id=p_batch_id;
  end if;
end $$;

create function public.admin_commission_week(p_week date, p_reseller uuid default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  last_day date := public.commission_week_end(p_week);
  batch public.commission_batches%rowtype;
  result_rows jsonb;
  lines jsonb;
  recipient jsonb;
  prepared_id uuid;
  contact text;
begin
  if not coalesce(public.is_admin(),false) then raise exception 'Se requiere administración.'; end if;
  if p_week is null or extract(isodow from p_week)<>1 then raise exception 'Seleccioná un lunes.'; end if;
  select * into batch from public.commission_batches where period_start=p_week and period_end=last_day;

  with weekly_sales as (
    select s.*, cp.status as settlement
    from public.sales s
    left join public.commission_payment_items pi on pi.sale_id=s.id
    left join public.commission_payments cp on cp.id=pi.payment_id and cp.status<>'cancelled'
    where s.sale_type='reseller' and s.status='delivered_paid'
      and s.delivered_at >= p_week::timestamp at time zone 'America/Asuncion'
      and s.delivered_at < (last_day+1)::timestamp at time zone 'America/Asuncion'
      and (p_reseller is null or s.reseller_id=p_reseller)
  ), sales_totals as (
    select reseller_id,count(*) orders,sum(product_sale_price) sold,sum(reseller_commission) earned,
      sum(reseller_commission) filter(where not commission_paid and settlement is null) free_gross,
      sum(reseller_commission) filter(where commission_paid and settlement is null) legacy_paid
    from weekly_sales group by reseller_id
  ), payments as (
    select reseller_id,sum(net_paid) filter(where status='paid') paid,
      sum(net_paid) filter(where status='pending') prepared, bool_or(status='pending') has_prepared,
      sum(adjustments-discounts) as applied_changes
    from public.commission_payments where batch_id=batch.id and status<>'cancelled'
      and (p_reseller is null or reseller_id=p_reseller) group by reseller_id
  ), deductions as (
    select reseller_id, -sum(remaining_amount) deduction from public.commission_adjustments
    where status='pending' and remaining_amount<0 and (p_reseller is null or reseller_id=p_reseller)
    group by reseller_id
  ), people as (
    select p.id,coalesce(nullif(btrim(p.full_name),''),p.reseller_code,'Revendedor') as name,p.reseller_code as code,coalesce(s.orders,0) orders,
      coalesce(s.sold,0) sold,coalesce(s.earned,0) earned,coalesce(s.free_gross,0) free_gross,
      least(coalesce(d.deduction,0),coalesce(s.free_gross,0)) deduction,
      coalesce(m.paid,0)+coalesce(s.legacy_paid,0) paid,coalesce(m.prepared,0) prepared,coalesce(m.has_prepared,false) has_prepared,
      coalesce(m.applied_changes,0) applied_changes
    from public.profiles p left join sales_totals s on s.reseller_id=p.id
    left join payments m on m.reseller_id=p.id left join deductions d on d.reseller_id=p.id
    where p.role='reseller' and (p.is_active or s.orders>0 or m.reseller_id is not null or p_reseller=p.id)
      and (p_reseller is null or p.id=p_reseller)
  )
  select coalesce(jsonb_agg(to_jsonb(q) order by q.due desc,q.name,q.id),'[]') into result_rows
  from (select people.*,free_gross-deduction+prepared as due from people) q;

  if p_reseller is not null then
    select cp.id,jsonb_build_array(cp.bank_name_snapshot,cp.bank_alias_snapshot,cp.bank_holder_snapshot,cp.bank_document_snapshot)
      into prepared_id,recipient from public.commission_payments cp
      where cp.batch_id=batch.id and cp.reseller_id=p_reseller and cp.status='pending';
    if prepared_id is null then
      select jsonb_build_array(ba.bank_name,ba.bank_alias,ba.bank_holder,ba.bank_document) into recipient
      from public.bank_accounts ba where ba.reseller_id=p_reseller and ba.is_primary;
    end if;
    select p.phone into contact from public.profiles p where p.id=p_reseller;
    select coalesce(jsonb_agg(to_jsonb(l) order by l.delivered_at,l.sale_id,l.sort_order,l.item_id),'[]') into lines
    from (
      select s.id as sale_id,s.sale_number,s.delivered_at,i.id as item_id,i.sort_order,
        coalesce(i.product_name_snapshot,s.product_name_snapshot) product,
        coalesce(i.quantity,1) qty,coalesce(i.line_subtotal,s.product_sale_price) sold,
        coalesce(i.line_commission_total,s.reseller_commission) earned,
        case when s.commission_paid or cp.status='paid' then 'paid' when cp.status='pending' then 'pending' else 'available' end state
      from public.sales s left join public.sale_items i on i.sale_id=s.id
      left join public.commission_payment_items pi on pi.sale_id=s.id
      left join public.commission_payments cp on cp.id=pi.payment_id and cp.status<>'cancelled'
      where s.reseller_id=p_reseller and s.sale_type='reseller' and s.status='delivered_paid'
        and s.delivered_at >= p_week::timestamp at time zone 'America/Asuncion'
        and s.delivered_at < (last_day+1)::timestamp at time zone 'America/Asuncion'
    ) l;
  end if;
  return jsonb_build_object('start',p_week,'end',last_day,'payment_day',coalesce(batch.payment_day,public.commission_payment_due(p_week)),
    'cancelled',coalesce(batch.status='cancelled',false),'batch_id',batch.id,'people',result_rows,'lines',lines,
    'recipient',recipient,'prepared_id',prepared_id,'phone',contact,
    'review',case when p_reseller is not null then md5(jsonb_build_array(result_rows,lines,recipient,prepared_id,
      coalesce(batch.payment_day,public.commission_payment_due(p_week)))::text) end);
end $$;

-- The admin confirms a single, reviewed amount. Preparation, amount checks
-- and the existing financial posting all succeed or roll back together.
create function public.admin_pay_weekly_commission(p_week date,p_reseller uuid,p_review text,
  p_expected numeric,p_account uuid,p_method text,p_reference text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
  b public.commission_batches%rowtype;
  payment public.commission_payments%rowtype;
  today date := (now() at time zone 'America/Asuncion')::date;
  current_ids uuid[];
  new_payment uuid;
  reviewed jsonb;
begin
  if not coalesce(public.is_admin(),false) then raise exception 'Se requiere administración.'; end if;
  if p_week is null or extract(isodow from p_week)<>1 or p_reseller is null or p_expected is null or p_expected<0
     or p_account is null or p_method is null or p_method not in ('transferencia','efectivo') then
    raise exception 'Revisá la semana, el importe y la cuenta de salida.';
  end if;
  select * into b from public.commission_batches where period_start=p_week and period_end=public.commission_week_end(p_week) for update;
  if b.id is null then
    insert into public.commission_batches(period_start,period_end,payment_day,status,created_by)
      values(p_week,public.commission_week_end(p_week),public.commission_payment_due(p_week),'draft',auth.uid())
      on conflict (period_start,period_end) do nothing;
    select * into strict b from public.commission_batches where period_start=p_week and period_end=public.commission_week_end(p_week) for update;
  end if;
  if today<b.payment_day or b.status='cancelled' then raise exception 'El período todavía no admite este pago.'; end if;
  -- The batch lock serializes checkouts. The existing posting function takes
  -- the payment row lock under its own restricted privileges.
  select * into payment from public.commission_payments where batch_id=b.id and reseller_id=p_reseller and status='pending';
  reviewed := public.admin_commission_week(p_week,p_reseller);
  if reviewed->>'review' is distinct from p_review or payment.id is distinct from (reviewed->>'prepared_id')::uuid then
    raise exception 'Cambió la liquidación. Actualizá el detalle antes de confirmar.';
  end if;

  if payment.id is null then
    select array_agg(s.id order by s.id) into current_ids from public.admin_get_commission_batch_sales(b.id,p_reseller) s;
    if current_ids is null or current_ids is distinct from (select array_agg(distinct (line->>'sale_id')::uuid order by (line->>'sale_id')::uuid)
        from jsonb_array_elements(reviewed->'lines') line where line->>'state'='available') then
      raise exception 'Las ventas cambiaron. Actualizá el detalle antes de confirmar.';
    end if;
    -- Older batches can say paid even though an unreserved sale is still due.
    if b.status='paid' then update public.commission_batches set status='ready' where id=b.id; end if;
    new_payment := public.create_commission_payment(b.id,p_reseller,current_ids,0,0,null);
    select * into strict payment from public.commission_payments where id=new_payment;
  end if;
  if payment.net_paid is distinct from p_expected or reviewed->'recipient' is distinct from
     jsonb_build_array(payment.bank_name_snapshot,payment.bank_alias_snapshot,payment.bank_holder_snapshot,payment.bank_document_snapshot) then
    raise exception 'El importe o la cuenta de destino cambió. Actualizá el detalle antes de confirmar.';
  end if;
  return public.mark_commission_payment_paid(payment.id,today,p_method,null,nullif(btrim(p_reference),''),null,p_account);
end $$;
revoke all on function public.admin_commission_week(date,uuid), public.admin_pay_weekly_commission(date,uuid,text,numeric,uuid,text,text) from public,anon;
grant execute on function public.admin_commission_week(date,uuid), public.admin_pay_weekly_commission(date,uuid,text,numeric,uuid,text,text) to authenticated;
