-- Opt-in only in independently verified Staging; all fictional rows roll back.
-- Uses effective authenticated role and SIMULATED identities, not real Auth.
-- Snapshot-only pickup customers are legitimate; never alter preexisting sales.
-- Sale-number sequences can advance despite ROLLBACK.
begin;
set local statement_timeout='30s';
do $fixtures$
declare admin_key uuid; product_key uuid:=gen_random_uuid(); cash_key uuid:=gen_random_uuid(); customer_key uuid:=gen_random_uuid();
begin
  select id into strict admin_key from public.profiles where role='admin' and is_active;
  if (select count(*) from public.profiles where full_name in ('Revendedor QA A','Revendedor QA B') and role='reseller' and is_active)<>2
    or exists(select 1 from public.products where slug='qa-c02-customer-read-product')
    or exists(select 1 from public.financial_accounts where name='QA C02 customer read cash')
    or exists(select 1 from public.customers where normalized_phone in ('0000000011','0000000022')) then
    raise exception 'Customer-read fixture prerequisites/collision';
  end if;
  perform set_config('request.jwt.claim.sub',admin_key::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_key,'role','authenticated')::text,true);
  perform set_config('qa.customer_read_admin',admin_key::text,true);
  perform set_config('qa.customer_read_product',product_key::text,true);
  perform set_config('qa.customer_read_cash',cash_key::text,true);
  perform set_config('qa.customer_read_customer',customer_key::text,true);
  insert into public.products(id,name,slug,cost_price,wholesale_price,suggested_price,stock_quantity)
    values(product_key,'QA C02 customer read product','qa-c02-customer-read-product',48000,100000,150000,0);
  insert into public.financial_accounts(id,name,account_type,initial_balance,is_cash_account,created_by)
    values(cash_key,'QA C02 customer read cash','cash',0,true,admin_key);
  insert into public.customers(id,full_name,phone,city)
    values(customer_key,'QA C02 linked customer','0000000011','Ciudad QA ficticia');
end
$fixtures$;
set local role authenticated;
do $checks$
declare product_key uuid:=current_setting('qa.customer_read_product')::uuid; cash_key uuid:=current_setting('qa.customer_read_cash')::uuid;
  customer_key uuid:=current_setting('qa.customer_read_customer')::uuid; admin_key uuid:=current_setting('qa.customer_read_admin')::uuid;
  seller_a uuid; seller_b uuid; sale_null uuid; sale_phone uuid; sale_link uuid; sale_b uuid;
  payload jsonb; rows jsonb; row_data jsonb; results jsonb:='[]'::jsonb; denied boolean;
begin
  select id into strict seller_a from public.profiles where role='reseller' and is_active and full_name='Revendedor QA A';
  select id into strict seller_b from public.profiles where role='reseller' and is_active and full_name='Revendedor QA B';
  perform public.admin_create_inventory_movement(product_key,'opening_balance',4,'QA C02 customer read opening',null,null,null,'manual',null);
  payload:=jsonb_build_object('sale_type','reseller','reseller_id',seller_a,'status','confirmed','payment_method','cash','financial_account_id',cash_key,
    'fulfillment_type','pickup','payment_timing','on_delivery',
    'items',jsonb_build_array(jsonb_build_object('product_id',product_key,'quantity',1,'unit_sale_price',150000)));
  sale_null:=public.admin_save_sale_v2(null,payload||jsonb_build_object('customer_name','QA C02 snapshot only','admin_notes','QA_C02_CUSTOMER_READ_NULL'));
  sale_phone:=public.admin_save_sale_v2(null,payload||jsonb_build_object('customer_name','QA C02 snapshot phone','customer_phone','0000000022','admin_notes','QA_C02_CUSTOMER_READ_PHONE'));
  sale_link:=public.admin_save_sale_v2(null,payload||jsonb_build_object('customer_id',customer_key,'customer_name','QA snapshot must not replace linked','customer_phone','0000000022','admin_notes','QA_C02_CUSTOMER_READ_LINK'));
  sale_b:=public.admin_save_sale_v2(null,payload||jsonb_build_object('reseller_id',seller_b,'customer_name','QA C02 other owner','admin_notes','QA_C02_CUSTOMER_READ_B'));
  if exists(select 1 from public.sales where id in(sale_null,sale_phone,sale_b) and customer_id is not null)
    or not exists(select 1 from public.sales where id=sale_link and customer_id=customer_key) then
    raise exception 'Fixture customer associations differ from intended contract';
  end if;
  perform set_config('request.jwt.claim.sub',seller_a::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',seller_a,'role','authenticated')::text,true);
  select coalesce(jsonb_agg(to_jsonb(s)),'[]'::jsonb) into rows
    from public.get_my_sales(null,'QA C02 customer read product',100,0,null,null) s;
  select value into row_data from jsonb_array_elements(rows) where value->>'sale_id'=sale_null::text;
  if row_data is null or row_data->>'customer_name' is distinct from 'QA C02 snapshot only' or row_data->>'customer_phone_masked' is not null then
    raise exception 'FAIL snapshot-only pickup customer';
  end if;
  results:=results||jsonb_build_array(jsonb_build_object('test','snapshot_without_phone','expected','own sale visible with snapshot name and null masked phone','status','PASS SQL'));
  select value into row_data from jsonb_array_elements(rows) where value->>'sale_id'=sale_phone::text;
  if row_data is null or row_data->>'customer_name' is distinct from 'QA C02 snapshot phone' or row_data->>'customer_phone_masked' is distinct from '000*****22'
    or row_data::text like '%0000000022%' then raise exception 'FAIL snapshot phone masking'; end if;
  results:=results||jsonb_build_array(jsonb_build_object('test','snapshot_phone_mask','expected','snapshot phone masked; raw phone absent','status','PASS SQL'));
  select value into row_data from jsonb_array_elements(rows) where value->>'sale_id'=sale_link::text;
  if row_data is null or row_data->>'customer_name' is distinct from 'QA C02 linked customer' or row_data->>'customer_phone_masked' is distinct from '000*****11'
    or row_data->>'customer_city' is distinct from 'Ciudad QA ficticia' or row_data::text like '%0000000011%' then
    raise exception 'FAIL linked-customer compatibility/masking';
  end if;
  results:=results||jsonb_build_array(jsonb_build_object('test','linked_customer_unchanged','expected','linked name, city and masked phone preserve existing precedence','status','PASS SQL'));
  if jsonb_array_length(rows)<>3 or exists(select 1 from jsonb_array_elements(rows) where value->>'sale_id'=sale_b::text)
    or exists(select 1 from jsonb_array_elements(rows) e where jsonb_array_length(e.value->'items') is distinct from 1)
    or has_function_privilege(current_user,'public.get_my_sale_items(uuid)','EXECUTE') then
    raise exception 'FAIL owner A scope and item isolation';
  end if;
  results:=results||jsonb_build_array(jsonb_build_object('test','owner_a_scope','expected','three own rows and embedded items; foreign sale absent; helper stays private','status','PASS SQL'));
  perform set_config('request.jwt.claim.sub',seller_b::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',seller_b,'role','authenticated')::text,true);
  select coalesce(jsonb_agg(to_jsonb(s)),'[]'::jsonb) into rows
    from public.get_my_sales(null,'QA C02 customer read product',100,0,null,null) s;
  if jsonb_array_length(rows)<>1 or rows->0->>'sale_id' is distinct from sale_b::text
    or exists(select 1 from jsonb_array_elements(rows) e where jsonb_array_length(e.value->'items') is distinct from 1) then raise exception 'FAIL owner B scope'; end if;
  results:=results||jsonb_build_array(jsonb_build_object('test','owner_b_scope','expected','only B own row and embedded items','status','PASS SQL'));
  perform set_config('request.jwt.claim.sub',admin_key::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',admin_key,'role','authenticated')::text,true);
  denied:=false;
  begin
    perform public.get_my_sales(null,null,1,0,null,null);
  exception when raise_exception then
    if sqlerrm='Active reseller profile is required' then denied:=true; else raise; end if;
  end;
  if not denied then raise exception 'FAIL non-reseller profile rejection'; end if;
  results:=results||jsonb_build_array(jsonb_build_object('test','profile_gate','expected','admin identity rejected by reseller endpoint','status','PASS SQL'));
  perform set_config('request.jwt.claim.sub','',true);
  perform set_config('request.jwt.claims','{}',true);
  denied:=false;
  begin
    perform public.get_my_sales(null,null,1,0,null,null);
  exception when raise_exception then
    if sqlerrm='Authenticated reseller session is required' then denied:=true; else raise; end if;
  end;
  if not denied then raise exception 'FAIL missing identity rejection'; end if;
  results:=results||jsonb_build_array(jsonb_build_object('test','identity_gate','expected','missing identity rejected','status','PASS SQL'));
  perform set_config('qa.customer_read_results',results::text,true);
end
$checks$;
select current_setting('qa.customer_read_results')::jsonb as results;
rollback;
