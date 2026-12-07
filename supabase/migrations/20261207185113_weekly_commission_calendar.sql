-- Cutover is the first Monday of the new rule, in America/Asuncion.
create function public.commission_week_end(p_start date)
returns date language sql immutable strict set search_path = '' as $$
  select p_start + case when p_start >= date '2026-12-07' then 6 else 5 end;
$$;

create function public.commission_eligible_day(p_date date)
returns boolean language sql immutable strict set search_path = '' as $$
  select p_date >= date '2026-12-07' or extract(isodow from p_date) <> 7;
$$;

-- Overrides are for Monday holidays added or moved by decree. The fixed
-- national calendar is computed every year (Ley 7544/2025, arts. 1–4).
create table public.commission_calendar_exceptions (
  monday date primary key check (extract(isodow from monday) = 1),
  holiday boolean not null,
  reference text not null check (length(btrim(reference)) between 1 and 180)
);
alter table public.commission_calendar_exceptions enable row level security;
revoke all on public.commission_calendar_exceptions from public, anon, authenticated;
grant select on public.commission_calendar_exceptions to authenticated;
create policy "Read commission calendar" on public.commission_calendar_exceptions
  for select to authenticated using (true);
insert into public.commission_calendar_exceptions values
  (date '2026-12-07', true, 'Decreto N.º 7285/2026');

create function public.commission_payment_due(p_start date)
returns date language sql stable strict set search_path = '' as $$
  select monday + case when monday >= date '2026-12-07' and coalesce(
    (select e.holiday from public.commission_calendar_exceptions e where e.monday = monday_date.monday),
    to_char(monday, 'MM-DD') in ('01-01','03-01','05-01','05-14','05-15','06-12','06-20','08-15','09-29','12-08','12-25')
  ) then 1 else 0 end from (values (p_start + 7)) as monday_date(monday);
$$;

revoke all on function public.commission_payment_due(date) from public, anon;
grant execute on function public.commission_payment_due(date) to authenticated;

create function public.admin_set_commission_calendar(p_monday date, p_holiday boolean, p_reference text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception 'Solo administración puede modificar el calendario.'; end if;
  if p_monday is null or extract(isodow from p_monday) <> 1 or p_monday < (now() at time zone 'America/Asuncion')::date then
    raise exception 'Seleccioná un lunes de hoy en adelante.';
  end if;
  -- Serialize rare calendar changes with batch creation, including manual inserts.
  lock table public.commission_batches in share row exclusive mode;
  if p_holiday is null then
    delete from public.commission_calendar_exceptions where monday = p_monday;
  else
    insert into public.commission_calendar_exceptions values (p_monday, p_holiday, btrim(p_reference))
    on conflict (monday) do update set holiday = excluded.holiday, reference = excluded.reference;
  end if;
  update public.commission_batches b set payment_day = public.commission_payment_due(b.period_start)
  where b.period_start = p_monday - 7 and b.status in ('draft','ready')
    and b.payment_day <> public.commission_payment_due(b.period_start);
end;
$$;
revoke all on function public.admin_set_commission_calendar(date,boolean,text) from public, anon;
grant execute on function public.admin_set_commission_calendar(date,boolean,text) to authenticated;

alter table public.commission_batches
  drop constraint commission_batches_period_valid_check,
  drop constraint commission_batches_payment_day_check;

-- Only the open transition week can have been pre-created with a Saturday end.
-- Never reopen or renumber a settled batch.
do $$ begin
  if exists (select 1 from public.commission_batches b where b.period_start >= date '2026-12-07'
      and b.period_end <> public.commission_week_end(b.period_start)
      and (b.status not in ('draft','ready') or exists (select 1 from public.commission_payments p where p.batch_id=b.id))) then
    raise exception 'Existe un lote del nuevo período con liquidaciones. Revisar antes de migrar.';
  end if;
end $$;
update public.commission_batches b
set period_end = public.commission_week_end(b.period_start), payment_day = public.commission_payment_due(b.period_start)
where period_start >= date '2026-11-30' and status in ('draft','ready')
  and (period_end <> public.commission_week_end(b.period_start) or payment_day <> public.commission_payment_due(b.period_start));

alter table public.commission_batches
  add constraint commission_batches_period_valid_check check (extract(isodow from period_start) = 1 and period_end = public.commission_week_end(period_start)),
  add constraint commission_batches_payment_day_check check (payment_day = period_start + 7 or (period_start >= date '2026-11-30' and payment_day = period_start + 8));

CREATE OR REPLACE FUNCTION public.admin_ensure_commission_batches()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_count integer := 0;
begin
  if not public.is_admin() then
    raise exception 'Only active admins can manage commission batches';
  end if;

  with periods as (
    select distinct
      ((s.delivered_at at time zone 'America/Asuncion')::date - ((extract(isodow from (s.delivered_at at time zone 'America/Asuncion')::date)::integer + 6) % 7))::date as period_start
    from public.sales s
    join public.profiles p on p.id = s.reseller_id
    where s.sale_type = 'reseller'
      and p.role = 'reseller'
      and s.status = 'delivered_paid'
      and coalesce(s.commission_paid, false) = false
      and s.delivered_at is not null
      and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)
  ),
  inserted as (
    insert into public.commission_batches (period_start, period_end, payment_day, status, created_by, notes)
    select
      period_start,
      public.commission_week_end(period_start),
      public.commission_payment_due(period_start),
      'draft',
      auth.uid(),
      'Creado automaticamente desde ventas elegibles'
    from periods
    on conflict (period_start, period_end) do nothing
    returning id
  )
  select count(*) into v_count from inserted;

  return v_count;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_commission_batch_overview(p_batch_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(batch_id uuid, period_start date, period_end date, payment_day date, batch_status text, reseller_id uuid, reseller_code text, reseller_name text, reseller_email text, reseller_phone text, sales_count bigint, gross_commission numeric, pending_adjustments numeric, net_commission numeric, has_bank_account boolean, can_pay boolean, reason text, is_current_period boolean, is_payable_today boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'America/Asuncion')::date;
begin
  if not public.is_admin() then
    raise exception 'Only active admins can view commission overview';
  end if;

  perform public.admin_ensure_commission_batches();

  return query
  with current_period as (
    select * from public.current_commission_period_py()
  ),
  eligible_sales as (
    select
      b.id as batch_id,
      s.reseller_id,
      count(*) as sales_count,
      coalesce(sum(s.reseller_commission), 0) as gross_commission
    from public.commission_batches b
    join public.sales s on s.sale_type = 'reseller'
      and s.status = 'delivered_paid'
      and coalesce(s.commission_paid, false) = false
      and s.delivered_at is not null
      and (s.delivered_at at time zone 'America/Asuncion')::date >= b.period_start
      and (s.delivered_at at time zone 'America/Asuncion')::date <= b.period_end
      and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)
    join public.profiles pr on pr.id = s.reseller_id and pr.role = 'reseller'
    where (p_batch_id is null or b.id = p_batch_id)
      and not exists (
        select 1
        from public.commission_payment_items item
        join public.commission_payments payment on payment.id = item.payment_id
        where item.sale_id = s.id
          and payment.status <> 'cancelled'
      )
    group by b.id, s.reseller_id
  ),
  adjustments as (
    select
      a.reseller_id,
      coalesce(sum(a.remaining_amount), 0) as pending_adjustments
    from public.commission_adjustments a
    where a.status = 'pending'
    group by a.reseller_id
  )
  select
    b.id,
    b.period_start,
    b.period_end,
    b.payment_day,
    b.status,
    e.reseller_id,
    p.reseller_code,
    p.full_name,
    p.email,
    p.phone,
    e.sales_count,
    e.gross_commission,
    coalesce(a.pending_adjustments, 0),
    greatest(e.gross_commission + coalesce(a.pending_adjustments, 0), 0),
    ba.id is not null,
    ba.id is not null
      and greatest(e.gross_commission + coalesce(a.pending_adjustments, 0), 0) > 0
      and v_today >= b.payment_day,
    case
      when ba.id is null then 'Sin cuenta bancaria'
      when v_today < b.payment_day then 'Todavia no es dia de pago'
      when greatest(e.gross_commission + coalesce(a.pending_adjustments, 0), 0) <= 0 then 'El neto queda en cero por ajustes pendientes'
      else 'Listo para pagar'
    end,
    exists (select 1 from current_period cp where cp.period_start = b.period_start),
    v_today >= b.payment_day
  from eligible_sales e
  join public.commission_batches b on b.id = e.batch_id
  join public.profiles p on p.id = e.reseller_id
  left join public.bank_accounts ba on ba.reseller_id = e.reseller_id and ba.is_primary = true
  left join adjustments a on a.reseller_id = e.reseller_id
  order by b.period_start desc, p.full_name asc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_commission_batch_sales(p_batch_id uuid, p_reseller_id uuid)
 RETURNS TABLE(id uuid, reseller_id uuid, product_name_snapshot text, reseller_commission numeric, delivered_at timestamp with time zone, commission_paid boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_batch public.commission_batches%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Only active admins can view commission sales';
  end if;

  select *
  into v_batch
  from public.commission_batches b
  where b.id = p_batch_id;

  if v_batch.id is null then
    raise exception 'Commission batch not found';
  end if;

  return query
  select
    s.id,
    s.reseller_id,
    s.product_name_snapshot,
    s.reseller_commission,
    s.delivered_at,
    coalesce(s.commission_paid, false)
  from public.sales s
  join public.profiles p on p.id = s.reseller_id and p.role = 'reseller'
  where s.reseller_id = p_reseller_id
    and s.sale_type = 'reseller'
    and s.status = 'delivered_paid'
    and coalesce(s.commission_paid, false) = false
    and s.delivered_at is not null
    and (s.delivered_at at time zone 'America/Asuncion')::date >= v_batch.period_start
    and (s.delivered_at at time zone 'America/Asuncion')::date <= v_batch.period_end
    and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)
    and not exists (
      select 1
      from public.commission_payment_items item
      join public.commission_payments payment on payment.id = item.payment_id
      where item.sale_id = s.id
        and payment.status <> 'cancelled'
    )
  order by s.delivered_at asc, s.id asc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_reseller_commission_detail(p_reseller_id uuid, p_period text DEFAULT 'this_week'::text, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date)
 RETURNS TABLE(sale_id uuid, sale_item_id uuid, delivered_at timestamp with time zone, product_name text, quantity integer, line_commission numeric, sale_commission numeric, paid boolean, payment_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_start date;
  v_end date;
begin
  if not public.is_admin() then
    raise exception 'Only active admins can view reseller commission detail';
  end if;

  if not exists (select 1 from public.profiles p where p.id = p_reseller_id and p.role = 'reseller') then
    raise exception 'Reseller not found';
  end if;

  select b.start_date, b.end_exclusive
  into v_start, v_end
  from public.admin_commission_period_bounds(p_period, p_date_from, p_date_to) b;

  return query
  select
    s.id,
    i.id,
    s.delivered_at,
    i.product_name_snapshot,
    i.quantity,
    i.line_commission_total,
    s.reseller_commission,
    coalesce(s.commission_paid, false),
    s.commission_payment_id
  from public.sales s
  join public.sale_items i on i.sale_id = s.id
  where s.reseller_id = p_reseller_id
    and s.sale_type = 'reseller'
    and s.status = 'delivered_paid'
    and s.delivered_at is not null
    and (s.delivered_at at time zone 'America/Asuncion')::date >= v_start
    and (s.delivered_at at time zone 'America/Asuncion')::date < v_end
    and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)
  order by s.delivered_at asc, i.sort_order asc, i.id asc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_reseller_commission_overview(p_period text DEFAULT 'this_week'::text, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date)
 RETURNS TABLE(reseller_id uuid, reseller_code text, reseller_name text, reseller_phone text, period_label text, period_sales_count bigint, today_commission numeric, pending_commission numeric, paid_month_commission numeric, pending_adjustments numeric, has_bank_account boolean, bank_name text, bank_alias text, bank_account_number text, bank_holder text, can_pay boolean, reason text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_start date;
  v_end date;
  v_label text;
  v_today date := (now() at time zone 'America/Asuncion')::date;
  v_month_start date := date_trunc('month', now() at time zone 'America/Asuncion')::date;
begin
  if not public.is_admin() then
    raise exception 'Only active admins can view reseller commissions';
  end if;

  select b.start_date, b.end_exclusive, b.period_label
  into v_start, v_end, v_label
  from public.admin_commission_period_bounds(p_period, p_date_from, p_date_to) b;

  return query
  with period_sales as (
    select
      s.reseller_id,
      count(*) as sales_count,
      coalesce(sum(s.reseller_commission), 0) as pending_total
    from public.sales s
    where s.sale_type = 'reseller'
      and s.status = 'delivered_paid'
      and coalesce(s.commission_paid, false) = false
      and s.delivered_at is not null
      and (s.delivered_at at time zone 'America/Asuncion')::date >= v_start
      and (s.delivered_at at time zone 'America/Asuncion')::date < v_end
      and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)
    group by s.reseller_id
  ),
  today_sales as (
    select s.reseller_id, coalesce(sum(s.reseller_commission), 0) as today_total
    from public.sales s
    where s.sale_type = 'reseller'
      and s.status = 'delivered_paid'
      and s.delivered_at is not null
      and (s.delivered_at at time zone 'America/Asuncion')::date = v_today
      and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)
    group by s.reseller_id
  ),
  paid_month as (
    select cp.reseller_id, coalesce(sum(cp.net_paid), 0) as paid_total
    from public.commission_payments cp
    where cp.status = 'paid'
      and cp.payment_date >= v_month_start
    group by cp.reseller_id
  ),
  adjustments as (
    select ca.reseller_id, coalesce(sum(ca.remaining_amount), 0) as adjustment_total
    from public.commission_adjustments ca
    where ca.status = 'pending'
    group by ca.reseller_id
  )
  select
    p.id,
    p.reseller_code,
    p.full_name,
    p.phone,
    v_label,
    coalesce(ps.sales_count, 0),
    coalesce(ts.today_total, 0),
    coalesce(ps.pending_total, 0),
    coalesce(pm.paid_total, 0),
    coalesce(ad.adjustment_total, 0),
    ba.id is not null,
    ba.bank_name,
    ba.bank_alias,
    ba.bank_document,
    ba.bank_holder,
    ba.id is not null and coalesce(ps.pending_total, 0) > 0,
    case
      when ba.id is null then 'Sin cuenta bancaria'
      when coalesce(ps.pending_total, 0) <= 0 then 'Sin comision pendiente'
      else 'Listo para pagar'
    end
  from public.profiles p
  left join period_sales ps on ps.reseller_id = p.id
  left join today_sales ts on ts.reseller_id = p.id
  left join paid_month pm on pm.reseller_id = p.id
  left join adjustments ad on ad.reseller_id = p.id
  left join public.bank_accounts ba on ba.reseller_id = p.id and ba.is_primary = true
  where p.role = 'reseller'
    and p.is_active = true
    and (
      coalesce(ps.sales_count, 0) > 0
      or coalesce(ts.today_total, 0) > 0
      or coalesce(pm.paid_total, 0) > 0
      or coalesce(ad.adjustment_total, 0) <> 0
    )
  order by coalesce(ps.pending_total, 0) desc, p.full_name asc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_commission_payment(p_batch_id uuid, p_reseller_id uuid, p_sale_ids uuid[], p_adjustments numeric DEFAULT 0, p_discounts numeric DEFAULT 0, p_notes text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_payment_id uuid;
  v_batch public.commission_batches%rowtype;
  v_expected_count integer;
  v_valid_count integer;
  v_gross numeric(14,2);
  v_bank public.bank_accounts%rowtype;
  v_adjustment record;
  v_manual_adjustments numeric(14,2) := greatest(coalesce(p_adjustments, 0), 0);
  v_discounts numeric(14,2) := greatest(coalesce(p_discounts, 0), 0);
  v_adjustments_to_apply numeric(14,2) := 0;
  v_remaining_capacity numeric(14,2);
  v_apply_amount numeric(14,2);
begin
  if not public.is_admin() then
    raise exception 'Only active admins can create commission payments';
  end if;

  if p_sale_ids is null or cardinality(p_sale_ids) = 0 then
    raise exception 'At least one sale is required';
  end if;

  select *
  into v_batch
  from public.commission_batches b
  where b.id = p_batch_id
  for update;

  if v_batch.id is null then
    raise exception 'Commission batch not found';
  end if;

  if v_batch.status in ('paid', 'cancelled') then
    raise exception 'This commission batch does not accept new payments';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = p_reseller_id
      and p.role = 'reseller'
  ) then
    raise exception 'Reseller profile is required';
  end if;

  select *
  into v_bank
  from public.bank_accounts b
  where b.reseller_id = p_reseller_id
    and b.is_primary = true
  limit 1;

  if v_bank.id is null then
    raise exception 'El revendedor no tiene cuenta bancaria cargada.';
  end if;

  select count(distinct sale_id)
  into v_expected_count
  from unnest(p_sale_ids) as sale_id;

  select count(*), coalesce(sum(s.reseller_commission), 0)
  into v_valid_count, v_gross
  from public.sales s
  join public.profiles p on p.id = s.reseller_id and p.role = 'reseller'
  where s.id = any(p_sale_ids)
    and s.reseller_id = p_reseller_id
    and s.sale_type = 'reseller'
    and s.status = 'delivered_paid'
    and coalesce(s.commission_paid, false) = false
    and (s.delivered_at at time zone 'America/Asuncion')::date >= v_batch.period_start
    and (s.delivered_at at time zone 'America/Asuncion')::date <= v_batch.period_end
    and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)
    and not exists (
      select 1
      from public.commission_payment_items item
      join public.commission_payments payment on payment.id = item.payment_id
      where item.sale_id = s.id
        and payment.status <> 'cancelled'
    );

  if v_valid_count <> v_expected_count then
    raise exception 'One or more sales are not eligible for this commission payment';
  end if;

  v_remaining_capacity := greatest(v_gross + v_manual_adjustments - v_discounts, 0);

  for v_adjustment in
    select *
    from public.commission_adjustments a
    where a.reseller_id = p_reseller_id
      and a.status = 'pending'
      and a.remaining_amount < 0
    order by a.created_at asc, a.id asc
    for update
  loop
    exit when v_remaining_capacity <= 0;
    v_apply_amount := -least(abs(v_adjustment.remaining_amount), v_remaining_capacity);
    v_adjustments_to_apply := v_adjustments_to_apply + v_apply_amount;
    v_remaining_capacity := v_remaining_capacity + v_apply_amount;
  end loop;

  insert into public.commission_payments (
    batch_id,
    reseller_id,
    bank_name_snapshot,
    bank_alias_snapshot,
    bank_holder_snapshot,
    bank_document_snapshot,
    gross_commission,
    adjustments,
    discounts,
    net_paid,
    status,
    created_by,
    notes
  )
  values (
    p_batch_id,
    p_reseller_id,
    v_bank.bank_name,
    v_bank.bank_alias,
    v_bank.bank_holder,
    v_bank.bank_document,
    v_gross,
    v_manual_adjustments,
    v_discounts + abs(v_adjustments_to_apply),
    greatest(v_gross + v_manual_adjustments + v_adjustments_to_apply - v_discounts, 0),
    'pending',
    auth.uid(),
    nullif(btrim(p_notes), '')
  )
  returning id into v_payment_id;

  insert into public.commission_payment_items (payment_id, sale_id, commission_amount_snapshot)
  select v_payment_id, s.id, s.reseller_commission
  from public.sales s
  where s.id = any(p_sale_ids)
  order by s.delivered_at, s.id;

  v_remaining_capacity := greatest(v_gross + v_manual_adjustments - v_discounts, 0);
  for v_adjustment in
    select *
    from public.commission_adjustments a
    where a.reseller_id = p_reseller_id
      and a.status = 'pending'
      and a.remaining_amount < 0
    order by a.created_at asc, a.id asc
    for update
  loop
    exit when v_remaining_capacity <= 0;
    v_apply_amount := -least(abs(v_adjustment.remaining_amount), v_remaining_capacity);

    insert into public.commission_payment_adjustments (payment_id, adjustment_id, amount_applied)
    values (v_payment_id, v_adjustment.id, v_apply_amount);

    update public.commission_adjustments a
    set remaining_amount = a.remaining_amount - v_apply_amount,
        status = case when a.remaining_amount - v_apply_amount = 0 then 'applied' else 'pending' end,
        updated_at = now()
    where a.id = v_adjustment.id;

    v_remaining_capacity := v_remaining_capacity + v_apply_amount;
  end loop;

  perform public.recalculate_commission_batch_status(p_batch_id);

  return v_payment_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_operation_home_v2()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_today date := (now() at time zone 'America/Asuncion')::date; v_monday date; v_stats jsonb;
begin
  if not exists (select 1 from public.profiles p where p.id=auth.uid() and p.role='reseller' and p.is_active) then raise exception 'Solo revendedores activos.'; end if;
  v_monday := v_today-(extract(isodow from v_today)::integer-1);
  select jsonb_agg(to_jsonb(q)) into v_stats from (
    select w.start_date, public.commission_week_end(w.start_date) as end_date, public.commission_payment_due(w.start_date) as payment_day,
      (select count(*) from public.sales o where o.reseller_id=auth.uid() and o.sale_type='reseller' and o.operation_date>=w.start_date and o.operation_date<w.start_date+7) as orders,
      (select count(*) from public.sales o where o.reseller_id=auth.uid() and o.sale_type='reseller' and o.operation_date>=w.start_date and o.operation_date<w.start_date+7 and o.status='out_for_delivery') as out_for_delivery,
      count(s.id) filter(where s.status='delivered_paid') as delivered,
      coalesce(sum(s.product_sale_price) filter(where s.status='delivered_paid'),0) as sales,
      coalesce(sum(s.reseller_commission) filter(where s.status='delivered_paid' and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)),0) as commission
    from (values(v_monday),(v_monday-7)) w(start_date)
    left join public.sales s on s.reseller_id=auth.uid() and s.sale_type='reseller'
      and s.delivered_at >= w.start_date::timestamp at time zone 'America/Asuncion'
      and s.delivered_at < (w.start_date+7)::timestamp at time zone 'America/Asuncion'
    group by w.start_date order by w.start_date desc
  ) q;
  return jsonb_build_object('today',jsonb_build_object('rows',
    (public.get_my_operation_sales_v2(v_today,v_today,'confirmed',null,0,5)->'rows') ||
    (public.get_my_operation_sales_v2(v_today,v_today,'out_for_delivery',null,0,5)->'rows') ||
    (public.get_my_operation_sales_v2(v_today,v_today,'delivered_paid',null,0,5)->'rows')),
    'weeks',v_stats,'balances',public.commission_balances_v2(auth.uid()),
    'counts',(select jsonb_build_object('confirmed',count(*) filter(where s.status='confirmed'),'out_for_delivery',count(*) filter(where s.status='out_for_delivery'),'delivered_paid',count(*) filter(where s.status='delivered_paid')) from public.sales s where s.reseller_id=auth.uid() and s.operation_date=v_today));
end; $function$;

CREATE OR REPLACE FUNCTION public.commission_sale_states_v2(p_reseller_id uuid)
 RETURNS TABLE(sale_id uuid, amount numeric, bucket text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select s.id,s.reseller_commission,case
    when s.commission_paid then 'paid'
    when s.status in ('pending_contact','confirmed','preparing','out_for_delivery') then 'estimated'
    when s.status='delivered_paid' and public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date) then
      case when exists (select 1 from public.commission_payment_items i join public.commission_payments p on p.id=i.payment_id where i.sale_id=s.id and p.status='pending') then 'liquidating' else 'available' end
    else null end
  from public.sales s where s.reseller_id=p_reseller_id and s.sale_type='reseller';
$function$;

CREATE OR REPLACE FUNCTION public.prepare_commission_batch_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  active_count integer;
  paid_count integer;
begin
  if tg_op = 'INSERT' then
    new.period_end := public.commission_week_end(new.period_start);
    new.payment_day := public.commission_payment_due(new.period_start);
  elsif new.period_start is distinct from old.period_start then
    raise exception 'El período de un lote existente no se puede reasignar.';
  elsif new.payment_day is distinct from old.payment_day and
        new.payment_day <> public.commission_payment_due(new.period_start) then
    raise exception 'La fecha programada debe coincidir con el calendario de comisiones.';
  end if;

  if new.status = 'paid' then
    select
      count(*) filter (where p.status <> 'cancelled'),
      count(*) filter (where p.status = 'paid')
    into active_count, paid_count
    from public.commission_payments p
    where p.batch_id = new.id;

    if active_count = 0 or paid_count <> active_count then
      raise exception 'A commission batch can be paid only when all active payments are paid';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.prepare_commission_payment_item_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  payment_status text;
  payment_reseller_id uuid;
  sale_ok boolean;
begin
  if tg_op = 'UPDATE' then
    raise exception 'Commission payment items cannot be modified';
  end if;

  select p.status, p.reseller_id
  into payment_status, payment_reseller_id
  from public.commission_payments p
  where p.id = new.payment_id;

  if payment_status is null then
    raise exception 'Commission payment not found';
  end if;

  if payment_status <> 'pending' then
    raise exception 'Cannot add items to a non-pending commission payment';
  end if;

  select exists (
    select 1
    from public.sales s
    where s.id = new.sale_id
      and s.reseller_id = payment_reseller_id
      and s.status = 'delivered_paid'
      and s.commission_paid = false
      and s.sale_type = 'reseller'
      and exists (select 1 from public.commission_payments cp
        join public.commission_batches cb on cb.id = cp.batch_id where cp.id = new.payment_id
        and (s.delivered_at at time zone 'America/Asuncion')::date between cb.period_start and cb.period_end)
  )
  into sale_ok;

  if not sale_ok then
    raise exception 'Sale is not eligible for commission payment';
  end if;

  new.commission_amount_snapshot := greatest(coalesce(new.commission_amount_snapshot, 0), 0);
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_commission_period_bounds(p_period text DEFAULT 'this_week'::text, p_date_from date DEFAULT NULL::date, p_date_to date DEFAULT NULL::date)
 RETURNS TABLE(start_date date, end_exclusive date, period_label text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'America/Asuncion')::date;
  v_monday date;
begin
  if not public.is_admin() then
    raise exception 'Only active admins can view commission periods';
  end if;

  v_monday := v_today - (extract(isodow from v_today)::integer - 1);

  if coalesce(p_period, 'this_week') = 'today' then
    start_date := v_today;
    end_exclusive := v_today + 1;
  elsif coalesce(p_period, 'this_week') = 'last_week' then
    start_date := v_monday - 7;
    end_exclusive := public.commission_week_end(start_date) + 1;
  elsif coalesce(p_period, 'this_week') = 'custom' then
    start_date := coalesce(p_date_from, v_monday);
    end_exclusive := coalesce(p_date_to, start_date) + 1;
  else
    start_date := v_monday;
    end_exclusive := public.commission_week_end(start_date) + 1;
  end if;

  period_label := to_char(start_date, 'DD/MM/YYYY') || ' al ' || to_char(end_exclusive - 1, 'DD/MM/YYYY');
  return next;
end;
$function$;

CREATE OR REPLACE FUNCTION public.current_commission_period_py()
 RETURNS TABLE(period_start date, period_end date, payment_day date)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'America/Asuncion')::date;
  v_start date;
begin
  v_start := v_today - ((extract(isodow from v_today)::integer + 6) % 7);
  period_start := v_start;
  period_end := public.commission_week_end(v_start);
  payment_day := public.commission_payment_due(v_start);
  return next;
end;
$function$;

CREATE OR REPLACE FUNCTION public.my_current_period()
 RETURNS TABLE(period_start date, period_end date, next_payment_date date)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select
    current_day - ((extract(isodow from current_day)::integer + 6) % 7) as period_start,
    public.commission_week_end(current_day - ((extract(isodow from current_day)::integer + 6) % 7)) as period_end,
    public.commission_payment_due(current_day - ((extract(isodow from current_day)::integer + 6) % 7)) as next_payment_date
  from (
    select (now() at time zone 'America/Asuncion')::date as current_day
  ) d;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_reseller_dashboard()
 RETURNS TABLE(estimated_commission numeric, unpaid_confirmed_commission numeric, current_period_commission numeric, current_period_delivered_sales bigint, total_delivered_sales bigint, total_historical_commission numeric, total_paid_commission numeric, total_pending_payments numeric, next_payment_date date, current_period_start date, current_period_end date, pending_contact_sales bigint, confirmed_sales bigint, preparing_sales bigint, out_for_delivery_sales bigint, cancelled_or_failed_sales bigint)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'America/Asuncion')::date;
  v_period_start date;
  v_period_end date;
begin
  if v_uid is null then
    raise exception 'Authenticated reseller session is required';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_uid and p.role = 'reseller' and p.is_active = true
  ) then
    raise exception 'Active reseller profile is required';
  end if;

  v_period_start := v_today - ((extract(isodow from v_today)::integer + 6) % 7);
  v_period_end := public.commission_week_end(v_period_start);

  return query
  with own_sales as (
    select
      s.status,
      s.reseller_commission,
      coalesce(s.commission_paid, false) as commission_paid,
      (s.delivered_at at time zone 'America/Asuncion')::date as delivered_date
    from public.sales s
    where s.reseller_id = v_uid
      and s.sale_type = 'reseller'
  ),
  payment_totals as (
    select
      coalesce(sum(p.net_paid) filter (where p.status = 'paid'), 0) as paid_total,
      coalesce(sum(p.net_paid) filter (where p.status = 'pending'), 0) as pending_total
    from public.commission_payments p
    where p.reseller_id = v_uid
  ),
  sales_totals as (
    select
      coalesce(sum(os.reseller_commission) filter (where os.status in ('confirmed', 'preparing', 'out_for_delivery')), 0) as estimated_commission,
      coalesce(sum(os.reseller_commission) filter (where os.status = 'delivered_paid' and os.commission_paid = false and public.commission_eligible_day(os.delivered_date)), 0) as unpaid_confirmed_commission,
      coalesce(sum(os.reseller_commission) filter (
        where os.status = 'delivered_paid'
          and os.delivered_date >= v_period_start
          and os.delivered_date <= v_period_end
      ), 0) as current_period_commission,
      count(*) filter (
        where os.status = 'delivered_paid'
          and os.delivered_date >= v_period_start
          and os.delivered_date <= v_period_end
      ) as current_period_delivered_sales,
      count(*) filter (where os.status = 'delivered_paid') as total_delivered_sales,
      coalesce(sum(os.reseller_commission) filter (where os.status = 'delivered_paid'), 0) as total_historical_commission,
      count(*) filter (where os.status = 'pending_contact') as pending_contact_sales,
      count(*) filter (where os.status = 'confirmed') as confirmed_sales,
      count(*) filter (where os.status = 'preparing') as preparing_sales,
      count(*) filter (where os.status = 'out_for_delivery') as out_for_delivery_sales,
      count(*) filter (where os.status in ('cancelled', 'failed_delivery', 'returned')) as cancelled_or_failed_sales
    from own_sales os
  )
  select
    st.estimated_commission,
    st.unpaid_confirmed_commission,
    st.current_period_commission,
    st.current_period_delivered_sales,
    st.total_delivered_sales,
    st.total_historical_commission,
    pt.paid_total,
    pt.pending_total,
    case when public.commission_payment_due(v_period_start - 7) >= v_today then public.commission_payment_due(v_period_start - 7) else public.commission_payment_due(v_period_start) end,
    v_period_start,
    v_period_end,
    st.pending_contact_sales,
    st.confirmed_sales,
    st.preparing_sales,
    st.out_for_delivery_sales,
    st.cancelled_or_failed_sales
  from sales_totals st
  cross join payment_totals pt;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_my_performance()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_uid uuid := auth.uid();
  result jsonb;
begin
  if v_uid is null then
    raise exception 'Authenticated session is required';
  end if;

  if not exists (
    select 1 from public.profiles p
    where p.id = v_uid and p.role = 'reseller' and p.is_active = true
  ) then
    raise exception 'Active reseller profile is required';
  end if;

  with own_sales as (
    select *
    from public.sales s
    where s.reseller_id = v_uid
      and s.sale_type = 'reseller'
  ),
  delivered as (
    select * from own_sales where status = 'delivered_paid' and delivered_at is not null
  ),
  weekly as (
    select
      date_trunc('week', delivered_at at time zone 'America/Asuncion')::date as week_start,
      count(*) as sales_count,
      coalesce(sum(reseller_commission) filter (where public.commission_eligible_day((delivered_at at time zone 'America/Asuncion')::date)), 0) as commission
    from delivered
    group by 1
    order by 1 desc
    limit 8
  ),
  product_stats as (
    select i.product_name_snapshot, sum(i.quantity) as qty
    from delivered d
    join public.sale_items i on i.sale_id = d.id
    group by i.product_name_snapshot
    order by qty desc, i.product_name_snapshot asc
    limit 1
  ),
  current_week as (
    select (now() at time zone 'America/Asuncion')::date - ((extract(isodow from (now() at time zone 'America/Asuncion')::date)::integer + 6) % 7) as week_start
  ),
  streak_weeks as (
    select gs.n, cw.week_start - (gs.n * 7) as week_start, public.commission_week_end(cw.week_start - gs.n * 7) + 1 as week_end_exclusive
    from current_week cw
    cross join generate_series(0, 52) as gs(n)
  ),
  streak_hits as (
    select
      sw.n,
      exists (
        select 1 from delivered d
        where (d.delivered_at at time zone 'America/Asuncion')::date >= sw.week_start
          and (d.delivered_at at time zone 'America/Asuncion')::date < sw.week_end_exclusive
      ) as has_sale
    from streak_weeks sw
  ),
  streak_result as (
    select coalesce(min(n) filter (where has_sale = false), 53) as current_sales_week_streak
    from streak_hits
  )
  select jsonb_build_object(
    'total_sales', (select count(*) from own_sales),
    'delivered_sales', (select count(*) from delivered),
    'sales_last_7_days', (select count(*) from delivered where delivered_at >= (((now() at time zone 'America/Asuncion') - interval '7 days') at time zone 'America/Asuncion')),
    'sales_last_30_days', (select count(*) from delivered where delivered_at >= (((now() at time zone 'America/Asuncion') - interval '30 days') at time zone 'America/Asuncion')),
    'generated_commission', (select coalesce(sum(reseller_commission), 0) from delivered),
    'paid_commission', (select coalesce(sum(net_paid), 0) from public.commission_payments where reseller_id = v_uid and status = 'paid'),
    'pending_commission', (select coalesce(sum(reseller_commission), 0) from delivered where commission_paid = false and public.commission_eligible_day((delivered_at at time zone 'America/Asuncion')::date)),
    'average_commission', (select coalesce(avg(reseller_commission), 0) from delivered),
    'first_sale_at', (select min(delivered_at) from delivered),
    'last_sale_at', (select max(delivered_at) from delivered),
    'top_product', (select product_name_snapshot from product_stats),
    'best_week_sales', (select coalesce(max(sales_count), 0) from weekly),
    'current_sales_week_streak', (select current_sales_week_streak from streak_result),
    'cancelled_or_failed', (select count(*) from own_sales where status in ('cancelled', 'failed_delivery', 'returned')),
    'success_rate', (
      select case when count(*) = 0 then 0 else round(100 * count(*) filter (where status = 'delivered_paid')::numeric / count(*), 1) end
      from own_sales where status in ('delivered_paid', 'cancelled', 'failed_delivery', 'returned')
    ),
    'weeks', (select coalesce(jsonb_agg(jsonb_build_object('week_start', week_start, 'sales', sales_count, 'commission', commission) order by week_start), '[]'::jsonb) from weekly)
  )
  into result;

  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_sunday_commission_warnings()
 RETURNS TABLE(sale_id uuid, reseller_id uuid, reseller_name text, product_name text, delivered_at timestamp with time zone, reseller_commission numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.is_admin() then
    raise exception 'Only active admins can view commission warnings';
  end if;

  return query
  select
    s.id,
    s.reseller_id,
    p.full_name,
    s.product_name_snapshot,
    s.delivered_at,
    s.reseller_commission
  from public.sales s
  join public.profiles p on p.id = s.reseller_id
  where s.sale_type = 'reseller'
    and s.status = 'delivered_paid'
    and coalesce(s.commission_paid, false) = false
    and s.delivered_at is not null
    and not public.commission_eligible_day((s.delivered_at at time zone 'America/Asuncion')::date)
  order by s.delivered_at desc;
end;
$function$;

CREATE OR REPLACE FUNCTION public.mark_commission_payment_paid(p_payment_id uuid, p_payment_date date, p_payment_method text DEFAULT NULL::text, p_voucher_url text DEFAULT NULL::text, p_voucher_number text DEFAULT NULL::text, p_notes text DEFAULT NULL::text, p_financial_account_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_payment public.commission_payments%rowtype;
  v_item_count integer;
  v_due date;
  v_today date := (now() at time zone 'America/Asuncion')::date;
  v_updated_count integer;
  v_movement_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Only active admins can confirm commission payments';
  end if;
  if p_payment_date is null then
    raise exception 'payment_date is required';
  end if;

  select * into v_payment from public.commission_payments p where p.id = p_payment_id for update;
  if v_payment.id is null then
    raise exception 'Commission payment not found';
  end if;
  if v_payment.status = 'paid' then
    return p_payment_id;
  end if;
  if v_payment.status <> 'pending' then
    raise exception 'Only pending commission payments can be marked as paid';
  end if;
  select b.payment_day into v_due from public.commission_batches b where b.id = v_payment.batch_id for share;
  if v_due >= date '2026-12-07' and (v_today < v_due or p_payment_date < v_due or p_payment_date > v_today) then
    raise exception 'El pago se habilita el %. Registrá la fecha efectiva del pago.', to_char(v_due, 'DD/MM/YYYY');
  end if;
  if p_financial_account_id is null then
    raise exception 'Selecciona la cuenta desde la que se pago la comision.';
  end if;
  if not exists (select 1 from public.financial_accounts a where a.id = p_financial_account_id and a.is_active = true) then
    raise exception 'Financial account not found or inactive';
  end if;

  select count(*) into v_item_count from public.commission_payment_items item where item.payment_id = p_payment_id;
  if v_item_count = 0 then
    raise exception 'Cannot pay a commission payment without items';
  end if;

  -- Compensacion total por ajustes: no registrar un egreso ficticio de cero.
  if v_payment.net_paid > 0 then
  insert into public.financial_movements (
    account_id, movement_type, direction, amount, description, source_type, source_id, occurred_at, created_by
  )
  values (
    p_financial_account_id, 'commission_payment', 'expense', v_payment.net_paid,
    'Pago comision ' || p_payment_id::text, 'commission_payment', p_payment_id,
    p_payment_date::timestamp at time zone 'America/Asuncion', auth.uid()
  )
  on conflict (source_type, source_id, movement_type)
  where source_id is not null
    and movement_type in ('opening_balance', 'sale_income', 'commission_payment', 'expense', 'purchase_payment')
    and is_reversal = false
  do nothing
  returning id into v_movement_id;
  if v_movement_id is null then
    raise exception 'Ya existe un movimiento para esta liquidacion. Revisar consistencia antes de confirmar.';
  end if;
  end if;

  update public.commission_payments p
  set status = 'paid',
      payment_date = p_payment_date,
      payment_method = nullif(btrim(p_payment_method), ''),
      voucher_url = nullif(btrim(p_voucher_url), ''),
      voucher_number = nullif(btrim(p_voucher_number), ''),
      notes = coalesce(nullif(btrim(p_notes), ''), p.notes),
      financial_account_id = p_financial_account_id,
      financial_movement_id = v_movement_id,
      updated_at = now()
  where p.id = p_payment_id;

  update public.sales s
  set commission_paid = true,
      commission_paid_at = p_payment_date::timestamp at time zone 'America/Asuncion',
      commission_payment_id = p_payment_id,
      updated_at = now()
  where s.id in (select item.sale_id from public.commission_payment_items item where item.payment_id = p_payment_id)
    and s.sale_type = 'reseller'
    and s.status = 'delivered_paid'
    and s.commission_paid = false;

  get diagnostics v_updated_count = row_count;
  if v_updated_count <> v_item_count then
    raise exception 'All payment sales must be eligible when marking commission payment as paid';
  end if;

  insert into public.commission_events (batch_id, payment_id, actor_id, event_type, notes)
  values (v_payment.batch_id, p_payment_id, auth.uid(), 'payment_paid', p_notes);

  perform public.recalculate_commission_batch_status(v_payment.batch_id);
  return p_payment_id;
end;
$function$;
