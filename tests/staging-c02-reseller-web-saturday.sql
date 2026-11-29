-- Optional synthetic fixture for an actual Sunday run. First check the two
-- Sunday deliveries through the normal application and record their zero
-- available commission. Then seed Saturday eligibility for the web read tests.
-- Changes delivered_at only; it does not simulate a historical delivery E2E.
begin;
do $$
declare
  today date := (now() at time zone 'America/Asuncion')::date;
  saturday timestamptz := (today-1+time '12:00') at time zone 'America/Asuncion';
  affected int;
begin
  perform pg_advisory_xact_lock(hashtextextended('C02-WEB-AB',0));
  if extract(isodow from today)<>7 then raise exception 'This synthetic step is Sunday-only'; end if;
  update public.sales s set delivered_at=saturday
   from public.profiles p
   where p.id=s.reseller_id and p.role='reseller' and p.is_active
     and s.admin_notes in ('C02-WEB-AB-A','C02-WEB-AB-B')
     and p.full_name='Revendedor QA '||right(s.admin_notes,1)
     and s.financial_account_id='f02c0000-0000-4000-8000-000000000002'
     and exists(select 1 from public.sale_items i where i.sale_id=s.id and i.product_id='f02c0000-0000-4000-8000-000000000001')
     and s.status='delivered_paid' and (s.delivered_at at time zone 'America/Asuncion')::date=today
     and not s.commission_paid and s.commission_payment_id is null;
  get diagnostics affected=row_count;
  if affected<>2 then raise exception 'Expected exactly two delivered Sunday QA fixtures'; end if;
  if (select count(*) from public.sales s cross join lateral public.commission_sale_states_v2(s.reseller_id) c
      where c.sale_id=s.id and c.bucket='available' and s.delivered_at=saturday and
      s.financial_account_id='f02c0000-0000-4000-8000-000000000002'
      and ((s.admin_notes='C02-WEB-AB-A' and c.amount=50000) or (s.admin_notes='C02-WEB-AB-B' and c.amount=140000)))<>2 then
    raise exception 'Saturday fixture classification failed'; end if;
end $$;
commit;
