-- Run only against the isolated commission fixture with its controllable clock.
begin;
do $test$
declare
  owner_id uuid:=gen_random_uuid(); a uuid:=gen_random_uuid(); z uuid:=gen_random_uuid(); bank uuid:=gen_random_uuid();
  first_sale uuid:=gen_random_uuid(); last_sale uuid:=gen_random_uuid(); other_sale uuid:=gen_random_uuid();
  week date:='2026-12-07'; snapshot jsonb; old_review text; batch uuid; draft uuid; payment uuid; denied boolean;
begin
  if current_setting('camaraza.test_fixture',true) is distinct from 'isolated' then raise exception 'Requires isolated fixture'; end if;
  perform set_config('test.now','2026-12-14 12:00-03',true);
  insert into auth.users(id) values(owner_id),(a),(z);
  insert into public.profiles(id,role,full_name) values(owner_id,'admin','QA'),(a,'reseller','Alba'),(z,'reseller','Zulma');
  perform set_config('test.actor',owner_id::text,true);
  insert into public.bank_accounts(reseller_id,bank_name,bank_alias,bank_holder,created_by)
    values(a,'Banco QA','QA-A','Alba',owner_id),(z,'Banco QA','QA-Z','Zulma',owner_id);
  insert into public.financial_accounts(id,name,account_type,initial_balance) values(bank,'Cuenta QA','bank',1000000);
  insert into public.sales(id,reseller_id,sale_type,created_by,product_name_snapshot,product_sale_price,reseller_commission,status,delivered_at)
    values(first_sale,z,'reseller',owner_id,'Venta de dos productos',100000,40000,'delivered_paid','2026-12-07 12:00-03'),
          (last_sale,z,'reseller',owner_id,'Histórico sin líneas',80000,20000,'delivered_paid','2026-12-13 23:59-03'),
          (other_sale,a,'reseller',owner_id,'Producto',50000,10000,'delivered_paid','2026-12-11 18:00-03');
  insert into public.sale_items(sale_id,product_name_snapshot,quantity,unit_sale_price,unit_cost_snapshot,unit_commission_snapshot,line_subtotal,line_cost_total,line_commission_total,sort_order)
    values(first_sale,'Producto A',2,30000,0,10000,60000,0,20000,0),(first_sale,'Producto B',1,40000,0,20000,40000,0,20000,1);
  snapshot:=public.admin_commission_week(week,null);
  assert snapshot#>>'{people,0,name}'='Zulma' and (snapshot#>>'{people,0,due}')::numeric=60000;
  snapshot:=public.admin_commission_week(week,z);
  assert (snapshot#>>'{people,0,orders}')::int=2 and jsonb_array_length(snapshot->'lines')=3;
  assert (snapshot#>>'{people,0,sold}')::numeric=180000 and snapshot#>>'{lines,0,product}'='Producto A';
  assert snapshot->>'batch_id' is null and (select count(*) from public.financial_movements)=0;
  old_review:=snapshot->>'review';
  perform set_config('test.actor',z::text,true);
  denied:=false;begin perform public.admin_commission_week(week,null); exception when raise_exception then denied:=true;end; assert denied;
  denied:=false;begin perform public.admin_pay_weekly_commission(week,z,old_review,60000,bank,'transferencia',null); exception when raise_exception then denied:=true;end; assert denied;
  perform set_config('test.actor',owner_id::text,true);
  perform public.admin_set_commission_calendar('2026-12-14',true,'QA');
  denied:=false;begin perform public.admin_pay_weekly_commission(week,z,old_review,60000,bank,'transferencia',null);exception when raise_exception then denied:=true;end;assert denied;
  perform set_config('test.now','2026-12-15 12:00-03',true);
  perform public.admin_ensure_commission_batches();
  select id into strict batch from public.commission_batches where period_start=week;
  draft:=public.create_commission_payment(batch,z,array[first_sale],0,5000,null);
  snapshot:=public.admin_commission_week(week,z);
  assert (snapshot#>>'{people,0,due}')::numeric=55000 and (snapshot#>>'{people,0,prepared}')::numeric=35000;
  denied:=false;begin perform public.admin_pay_weekly_commission(week,z,old_review,55000,bank,'transferencia',null);exception when raise_exception then denied:=true;end; assert denied;
  payment:=public.admin_pay_weekly_commission(week,z,snapshot->>'review',35000,bank,'transferencia','QA');
  assert payment=draft and (select status from public.commission_batches where id=batch)='ready';
  assert (select count(*) from public.financial_movements where amount=35000)=1;
  denied:=false;begin perform public.admin_pay_weekly_commission(week,z,snapshot->>'review',35000,bank,'transferencia','QA');exception when raise_exception then denied:=true;end; assert denied;
  snapshot:=public.admin_commission_week(week,z);
  assert (snapshot#>>'{people,0,paid}')::numeric=35000 and (snapshot#>>'{people,0,due}')::numeric=20000;
  denied:=false;begin perform public.admin_pay_weekly_commission(week,z,snapshot->>'review',1,bank,'transferencia','QA');exception when raise_exception then denied:=true;end;assert denied;
  assert (select count(*) from public.commission_payments)=1;
  perform public.admin_pay_weekly_commission(week,z,snapshot->>'review',20000,bank,'transferencia',null);
  assert (select count(*) from public.commission_payments where status='paid')=2;
  snapshot:=public.admin_commission_week(week,null);
  assert snapshot#>>'{people,0,name}'='Alba' and (snapshot#>>'{people,1,due}')::numeric=0;
  assert (select sum(amount) from public.financial_movements)=55000;
end $test$;
rollback;
