-- Opt-in ONLY after verifying the authorized Staging project identity.
-- Isolated fictional product/account/sales; existing web fixtures are untouched.
-- Uses effective authenticated role with SIMULATED admin/reseller claims.
-- This is NOT an Auth/API/browser test. Execute whole file in one connection.
-- All rows roll back; PostgreSQL sale-number sequences may still advance.
begin;
set local statement_timeout = '30s';
do $fixture$
declare
  admin_key uuid;
  product_key uuid := gen_random_uuid();
  cash_key uuid := gen_random_uuid();
begin
  select id into strict admin_key from public.profiles where role='admin' and is_active;
  if (select count(*) from public.profiles where full_name in ('Revendedor QA A','Revendedor QA B') and role='reseller' and is_active) <> 2
     or exists(select 1 from public.products where slug='qa-c02-reserved-delivery-isolated')
     or exists(select 1 from public.financial_accounts where name='QA C02 reserved delivery isolated') then
    raise exception 'QA fixture prerequisites/collision; inspect before running';
  end if;
  perform set_config('request.jwt.claim.sub',admin_key::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_key,'role','authenticated')::text,true);
  perform set_config('qa.reserved_delivery_admin',admin_key::text,true);
  perform set_config('qa.reserved_delivery_product',product_key::text,true);
  perform set_config('qa.reserved_delivery_cash',cash_key::text,true);
  insert into public.products(id,name,slug,cost_price,wholesale_price,suggested_price,stock_quantity)
  values(product_key,'QA C02 reserved delivery isolated','qa-c02-reserved-delivery-isolated',48000,100000,150000,0);
  insert into public.financial_accounts(id,name,account_type,initial_balance,is_cash_account,created_by)
  values(cash_key,'QA C02 reserved delivery isolated','cash',0,true,admin_key);
end
$fixture$;
set local role authenticated;
do $checks$
declare
  product_key uuid := current_setting('qa.reserved_delivery_product')::uuid;
  cash_key uuid := current_setting('qa.reserved_delivery_cash')::uuid;
  admin_key uuid := current_setting('qa.reserved_delivery_admin')::uuid;
  seller_a uuid; seller_b uuid; sale_a uuid; sale_b uuid; rejected boolean;
  before_retry jsonb; after_retry jsonb; results jsonb := '[]'::jsonb;
begin
  select id into strict seller_a from public.profiles where role='reseller' and is_active and full_name='Revendedor QA A';
  select id into strict seller_b from public.profiles where role='reseller' and is_active and full_name='Revendedor QA B';
  perform public.admin_create_inventory_movement(product_key,'opening_balance',3,'QA C02 reserved delivery isolated',null,null,null,'manual',null);
  sale_a := public.admin_save_sale_v2(null,jsonb_build_object(
    'sale_type','reseller','reseller_id',seller_a,'status','confirmed',
    'customer_name','QA C02 reserved delivery A','payment_method','cash','financial_account_id',cash_key,
    'fulfillment_type','pickup','payment_timing','on_delivery','admin_notes','QA_C02_RESERVED_DELIVERY_ISOLATED_A',
    'items',jsonb_build_array(jsonb_build_object('product_id',product_key,'quantity',1,'unit_sale_price',150000))));
  sale_b := public.admin_save_sale_v2(null,jsonb_build_object(
    'sale_type','reseller','reseller_id',seller_b,'status','confirmed',
    'customer_name','QA C02 reserved delivery B','payment_method','cash','financial_account_id',cash_key,
    'fulfillment_type','pickup','payment_timing','on_delivery','admin_notes','QA_C02_RESERVED_DELIVERY_ISOLATED_B',
    'items',jsonb_build_array(jsonb_build_object('product_id',product_key,'quantity',2,'unit_sale_price',170000))));
  if not exists(select 1 from public.products where id=product_key and stock_quantity=3 and reserved_stock_quantity=3 and available_stock_quantity=0)
     or (select count(*) from public.sale_stock_reservations where sale_id in (sale_a,sale_b) and status='active')<>2 then
    raise exception 'FAIL initial fully reserved baseline';
  end if;
  results := results || jsonb_build_array(jsonb_build_object('test','fully_reserved','expected','3 physical / 3 reserved / 0 available','status','PASS SQL'));
  rejected := false;
  begin
    perform public.admin_create_inventory_movement(product_key,'manual_exit',1,'QA C02 forbidden reserved exit',null,null,null,'manual',null);
  exception when raise_exception then
    if sqlerrm='Inventory movement would leave stock below reserved quantity' then rejected:=true; else raise; end if;
  end;
  if not rejected then raise exception 'FAIL reserved manual exit must remain denied'; end if;
  results := results || jsonb_build_array(jsonb_build_object('test','reserved_exit_guard','expected','reject without changing stock','status','PASS SQL'));
  rejected := false;
  begin
    perform public.admin_save_sale_v2(null,jsonb_build_object(
      'sale_type','reseller','reseller_id',seller_a,'status','confirmed',
      'customer_name','QA C02 forbidden overreservation','payment_method','cash','financial_account_id',cash_key,
      'fulfillment_type','pickup','payment_timing','on_delivery','admin_notes','QA_C02_RESERVED_DELIVERY_ISOLATED_OVER',
      'items',jsonb_build_array(jsonb_build_object('product_id',product_key,'quantity',1,'unit_sale_price',150000))));
  exception when raise_exception then
    if sqlerrm like 'Stock insuficiente para reservar la venta.%' then rejected:=true; else raise; end if;
  end;
  if not rejected or exists(select 1 from public.sales where admin_notes='QA_C02_RESERVED_DELIVERY_ISOLATED_OVER') then
    raise exception 'FAIL last-unit overreservation guard';
  end if;
  results := results || jsonb_build_array(jsonb_build_object('test','last_unit_guard','expected','third reservation rejected atomically','status','PASS SQL'));
  perform public.admin_operate_sale_v2(sale_a,'confirmed','out_for_delivery',null);
  perform public.admin_operate_sale_v2(sale_b,'confirmed','out_for_delivery',null);
  perform public.admin_operate_sale_v2(sale_a,'out_for_delivery','delivered_paid',null);
  if not exists(select 1 from public.products where id=product_key and stock_quantity=2 and reserved_stock_quantity=2 and available_stock_quantity=0)
     or not exists(select 1 from public.sale_stock_reservations where sale_id=sale_a and status='consumed')
     or not exists(select 1 from public.sale_stock_reservations where sale_id=sale_b and status='active')
     or (select count(*) from public.inventory_movements where product_id=product_key and movement_type='sale_delivery')<>1
     or (select count(*) from public.financial_movements where account_id=cash_key and movement_type='sale_income')<>1
     or (select coalesce(sum(amount),0) from public.financial_movements where account_id=cash_key and movement_type='sale_income')<>150000 then
    raise exception 'FAIL delivery A with all units reserved';
  end if;
  results := results || jsonb_build_array(jsonb_build_object('test','deliver_first_reserved','expected','2/2/0; A consumed, B active; income150000; one stock exit','status','PASS SQL'));
  perform public.admin_operate_sale_v2(sale_b,'out_for_delivery','delivered_paid',null);
  if not exists(select 1 from public.products where id=product_key and stock_quantity=0 and reserved_stock_quantity=0 and available_stock_quantity=0)
     or (select count(*) from public.sale_stock_reservations where sale_id in (sale_a,sale_b) and status='consumed')<>2
     or (select count(*) from public.inventory_movements where product_id=product_key and movement_type='sale_delivery')<>2
     or (select coalesce(sum(quantity_delta),0) from public.inventory_movements where product_id=product_key and movement_type='sale_delivery')<>-3
     or (select count(*) from public.financial_movements where account_id=cash_key and movement_type='sale_income')<>2
     or (select coalesce(sum(amount),0) from public.financial_movements where account_id=cash_key and movement_type='sale_income')<>490000 then
    raise exception 'FAIL delivery B exhausts exactly reserved units';
  end if;
  results := results || jsonb_build_array(jsonb_build_object('test','deliver_last_reserved','expected','0/0/0; both consumed; income490000; two exits totaling-3','status','PASS SQL'));
  select jsonb_build_object(
    'stock',(select jsonb_build_array(stock_quantity,reserved_stock_quantity,available_stock_quantity) from public.products where id=product_key),
    'income',(select jsonb_agg(jsonb_build_array(id,amount) order by id) from public.financial_movements where account_id=cash_key),
    'movements',(select jsonb_agg(jsonb_build_array(id,quantity_delta) order by id) from public.inventory_movements where product_id=product_key),
    'events',(select jsonb_agg(id order by id) from public.sale_events where sale_id in (sale_a,sale_b)))
    into before_retry;
  perform public.admin_operate_sale_v2(sale_a,'out_for_delivery','delivered_paid',null);
  perform public.admin_operate_sale_v2(sale_b,'out_for_delivery','delivered_paid',null);
  select jsonb_build_object(
    'stock',(select jsonb_build_array(stock_quantity,reserved_stock_quantity,available_stock_quantity) from public.products where id=product_key),
    'income',(select jsonb_agg(jsonb_build_array(id,amount) order by id) from public.financial_movements where account_id=cash_key),
    'movements',(select jsonb_agg(jsonb_build_array(id,quantity_delta) order by id) from public.inventory_movements where product_id=product_key),
    'events',(select jsonb_agg(id order by id) from public.sale_events where sale_id in (sale_a,sale_b)))
    into after_retry;
  if before_retry is distinct from after_retry then raise exception 'FAIL delivery retries changed stock/money/events'; end if;
  results := results || jsonb_build_array(jsonb_build_object('test','delivery_retries','expected','identical stock, movement IDs/amounts and event IDs','status','PASS SQL'));
  perform set_config('request.jwt.claim.sub',seller_a::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',seller_a,'role','authenticated')::text,true);
  rejected := false;
  begin
    perform public.admin_operate_sale_v2(sale_b,'out_for_delivery','delivered_paid',null);
  exception when raise_exception then
    if sqlerrm='Solo administradores activos.' then rejected:=true; else raise; end if;
  end;
  if not rejected then raise exception 'FAIL reseller delivery permission'; end if;
  results := results || jsonb_build_array(jsonb_build_object('test','reseller_denied','expected','wrapper still admin-only','status','PASS SQL'));
  perform set_config('request.jwt.claim.sub',admin_key::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_key,'role','authenticated')::text,true);
  perform set_config('qa.reserved_delivery_results',results::text,true);
end
$checks$;
select current_setting('qa.reserved_delivery_results')::jsonb as results;
rollback;
