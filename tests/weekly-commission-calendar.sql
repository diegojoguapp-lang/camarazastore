-- Isolated PostgreSQL regression. The harness supplies a controllable clock and empty fixture.
begin;
do $test$
declare
  owner_id uuid := gen_random_uuid(); reseller uuid := gen_random_uuid(); bank uuid := gen_random_uuid();
  historical uuid := gen_random_uuid(); saturday uuid := gen_random_uuid(); sunday uuid := gen_random_uuid(); following uuid := gen_random_uuid();
  batch uuid; settlement uuid; denied boolean; balances jsonb;
begin
  if current_setting('camaraza.test_fixture',true) is distinct from 'isolated' then raise exception 'Requires isolated fixture'; end if;
  perform set_config('test.now','2026-12-13 23:59:59-03',true);
  assert (now() at time zone 'America/Asuncion')::date = date '2026-12-13', 'fixture clock required';

  assert public.commission_week_end('2026-11-30') = date '2026-12-05';
  assert public.commission_week_end('2026-12-07') = date '2026-12-13';
  assert public.commission_week_end('2026-12-28') = date '2027-01-03';
  assert public.commission_payment_due('2026-11-30') = date '2026-12-08'; -- Decree 7285
  assert public.commission_payment_due('2026-12-07') = date '2026-12-14';
  assert public.commission_payment_due('2027-02-22') = date '2027-03-02'; -- March 1 falls on Monday
  assert not public.commission_eligible_day('2026-12-06');

  insert into auth.users (id) values(owner_id),(reseller);
  insert into public.profiles(id,role,full_name) values(owner_id,'admin','Admin QA'),(reseller,'reseller','Revendedor QA');
  perform set_config('test.actor',owner_id::text,true);
  insert into public.bank_accounts(reseller_id,bank_name,bank_alias,bank_holder,bank_document,created_by)
    values(reseller,'Banco QA','QA','QA','QA',owner_id);
  insert into public.financial_accounts(id,name,account_type,is_cash_account,initial_balance) values(bank,'Banco QA','bank',false,1000000);
  insert into public.sales(id,reseller_id,sale_type,created_by,product_name_snapshot,product_sale_price,reseller_commission,status,delivered_at)
    values (historical,reseller,'reseller',owner_id,'QA histórico',100000,40000,'delivered_paid','2026-12-06 16:00-03'),
           (saturday,reseller,'reseller',owner_id,'QA sábado',80000,20000,'delivered_paid','2026-12-12 12:00-03'),
           (sunday,reseller,'reseller',owner_id,'QA domingo',100000,40000,'delivered_paid','2026-12-13 23:59:59.999999-03'),
           (following,reseller,'reseller',owner_id,'QA lunes',100000,35000,'delivered_paid','2026-12-14 00:00-03');

  assert public.admin_ensure_commission_batches() = 2;
  assert public.admin_ensure_commission_batches() = 0;
  select id into strict batch from public.commission_batches where period_start='2026-12-07';
  assert (select count(*) from public.admin_get_sunday_commission_warnings() where sale_id=historical)=1;
  assert (select count(*) from public.admin_get_sunday_commission_warnings())=1;
  assert (select count(*) from public.admin_get_commission_batch_overview(batch) where gross_commission=60000 and not can_pay)=1;
  assert (select sum(reseller_commission) from public.admin_get_commission_batch_sales(batch,reseller))=60000;
  assert (select period_sales_count from public.admin_get_reseller_commission_overview('this_week') where reseller_id=reseller)=2;
  assert (select end_exclusive from public.admin_commission_period_bounds('last_week'))=date '2026-12-06';

  perform set_config('test.actor',reseller::text,true);
  assert (select current_period_commission from public.get_my_reseller_dashboard())=60000;
  assert (public.get_my_performance()->>'pending_commission')::numeric=95000;
  assert (public.get_my_operation_home_v2()->'weeks'->0->>'commission')::numeric=60000;
  balances := public.get_my_commission_balances_v2();
  assert (balances->>'available')::numeric=95000;
  denied := false;
  begin perform public.admin_set_commission_calendar('2026-12-14',true,'QA');
  exception when raise_exception then denied := true; end;
  assert denied;
  assert not has_function_privilege('anon','public.admin_set_commission_calendar(date,boolean,text)','execute');

  perform set_config('test.actor',owner_id::text,true);
  perform public.admin_set_commission_calendar('2026-12-14',true,'Decreto de prueba');
  assert (select payment_day from public.commission_batches where id=batch)=date '2026-12-15';
  perform public.admin_set_commission_calendar('2026-12-14',null,null);
  assert (select payment_day from public.commission_batches where id=batch)=date '2026-12-14';
  perform public.admin_set_commission_calendar('2026-12-14',true,'Decreto de prueba');

  denied := false;
  begin perform public.create_commission_payment(batch,reseller,array[historical],0,0,null);
  exception when raise_exception then denied := true; end;
  assert denied;
  settlement := public.create_commission_payment(batch,reseller,array[saturday,sunday],0,0,null);
  assert (select net_paid from public.commission_payments where id=settlement)=60000;
  perform set_config('test.now','2026-12-14 12:00-03',true);
  perform set_config('test.actor',reseller::text,true);
  assert (select next_payment_date from public.get_my_reseller_dashboard())=date '2026-12-15';
  perform set_config('test.actor',owner_id::text,true);
  denied := false;
  begin perform public.mark_commission_payment_paid(settlement,'2026-12-15','transferencia',null,null,null,bank);
  exception when raise_exception then denied := true; end;
  assert denied and (select count(*) from public.financial_movements)=0;
  perform set_config('test.now','2026-12-15 12:00-03',true);
  denied := false;
  begin perform public.mark_commission_payment_paid(settlement,'2026-12-14','transferencia',null,null,null,bank);
  exception when raise_exception then denied := true; end;
  assert denied;
  assert public.mark_commission_payment_paid(settlement,'2026-12-15','transferencia',null,null,null,bank)=settlement;
  assert public.mark_commission_payment_paid(settlement,'2026-12-15','transferencia',null,null,null,bank)=settlement;
  assert (select count(*) from public.financial_movements where amount=60000 and source_id=settlement)=1;
  assert (select count(*) from public.sales where commission_paid)=2;
  assert not (select commission_paid from public.sales where id=historical);
  -- The following week pays on the regular Monday through the bulk entry point.
  perform set_config('test.now','2026-12-21 10:00-03',true);
  select id into strict batch from public.commission_batches where period_start='2026-12-14';
  assert (select count(*) from public.admin_create_commission_payments_bulk(batch,array[reseller],'2026-12-21','transferencia',null,null,null,bank))=1;
  assert (select count(*) from public.financial_movements where amount=35000)=1;
end $test$;
rollback;
