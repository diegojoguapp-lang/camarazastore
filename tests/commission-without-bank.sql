-- Isolated commission fixture with a controllable clock. Never run on business data.
begin;
do $test$
declare
  owner_id uuid:=gen_random_uuid(); seller uuid:=gen_random_uuid(); other uuid:=gen_random_uuid();
  till uuid:=gen_random_uuid(); week date:='2026-12-07'; snapshot jsonb; batch uuid; payment uuid;
begin
  if current_setting('camaraza.test_fixture',true) is distinct from 'isolated' then raise exception 'Requires isolated fixture'; end if;
  perform set_config('test.now','2026-12-15 12:00-03',true);
  insert into auth.users(id) values(owner_id),(seller),(other);
  insert into public.profiles(id,role,full_name) values(owner_id,'admin','QA'),(seller,'reseller','Sin banco'),(other,'reseller','Otro');
  perform set_config('test.actor',owner_id::text,true);
  insert into public.financial_accounts(id,name,account_type,initial_balance) values(till,'Cuenta QA','bank',1000000);
  insert into public.sales(reseller_id,sale_type,created_by,product_name_snapshot,product_sale_price,reseller_commission,status,delivered_at)
    values(seller,'reseller',owner_id,'Producto A',100000,40000,'delivered_paid','2026-12-13 22:00-03'),
          (other,'reseller',owner_id,'Producto B',80000,20000,'delivered_paid','2026-12-12 13:00-03');
  perform public.admin_ensure_commission_batches();
  select id into strict batch from public.commission_batches where period_start=week;
  assert (select can_pay and not has_bank_account from public.admin_get_commission_batch_overview(batch) where reseller_id=seller);
  snapshot:=public.admin_commission_week(week,seller);
  assert snapshot->'recipient'='null'::jsonb;
  begin perform public.admin_pay_weekly_commission(week,seller,snapshot->>'review',40000,null,'transferencia',null);
    assert false; exception when raise_exception then null; end;
  assert not exists(select from public.financial_movements);
  payment:=public.admin_pay_weekly_commission(week,seller,snapshot->>'review',40000,till,'transferencia',null);
  assert (select status='paid' and bank_name_snapshot is null and bank_alias_snapshot is null and
    financial_account_id=till and net_paid=40000 from public.commission_payments where id=payment);
  assert (select commission_paid from public.sales where reseller_id=seller);
  begin perform public.admin_pay_weekly_commission(week,seller,snapshot->>'review',40000,till,'transferencia',null);
    assert false; exception when raise_exception then null; end;
  assert (select count(*)=1 and sum(amount)=40000 from public.financial_movements where direction='expense');
  perform public.admin_create_commission_payments_bulk(batch,array[other],date '2026-12-15','transferencia',null,null,null,till);
  assert (select count(*)=2 and sum(amount)=60000 from public.financial_movements where direction='expense');
  assert not exists(select from public.bank_accounts);
end $test$;
rollback;
